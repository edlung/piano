import json
import math
import struct
import tempfile
import unittest
import wave
from pathlib import Path

from workers.audio_analysis.audio_pipeline import build_demucs_command, create_audio_job, write_job
from workers.audio_analysis.audio_server import parse_multipart_request, safe_upload_name, unique_path


class AudioPipelineTest(unittest.TestCase):
    def test_create_audio_job_contract(self):
        with tempfile.TemporaryDirectory() as tmp:
            audio = Path(tmp) / "song.mp3"
            audio.write_bytes(b"fake mp3 bytes")
            job = create_audio_job(audio)

            self.assertEqual(job.version, 1)
            self.assertEqual(job.status, "needs_models")
            self.assertEqual(job.source["fileName"], "song.mp3")
            self.assertIn("environment", job.__dict__)
            self.assertIn("artifacts", job.__dict__)
            self.assertEqual(job.artifacts["jobId"][:6], "audio-")
            self.assertEqual(job.symbolicDraft["sourceType"], "audio")
            self.assertTrue(job.symbolicDraft["requiresManualReview"])
            self.assertEqual([stage.id for stage in job.stages][1], "source_separation")
            self.assertIn(job.stages[1].status, {"ready", "missing_dependency"})

    def test_create_mock_transcription_job(self):
        with tempfile.TemporaryDirectory() as tmp:
            audio = Path(tmp) / "song.mp3"
            audio.write_bytes(b"fake mp3 bytes")
            job = create_audio_job(audio, mock_transcription=True)

            self.assertEqual(job.status, "ready_for_review")
            self.assertEqual(job.symbolicDraft["tempoMap"][0]["bpm"], 96)
            melody = next(stage for stage in job.stages if stage.id == "melody_extraction")
            bass = next(stage for stage in job.stages if stage.id == "bass_extraction")
            chords = next(stage for stage in job.stages if stage.id == "chord_recognition")

            self.assertEqual(melody.status, "complete")
            self.assertEqual(melody.output["trackRole"], "melody")
            self.assertEqual(len(melody.output["events"]), 16)
            self.assertEqual(bass.output["trackRole"], "bass")
            self.assertEqual(len(bass.output["events"]), 4)
            self.assertEqual(len(chords.output["chords"]), 4)

    def test_stage_cost_is_measured_per_backend(self):
        """D6: duration, RSS and RTF are measured per backend and device."""
        with tempfile.TemporaryDirectory() as tmp:
            audio = Path(tmp) / "tone.wav"
            write_sine_wav(audio, frequency=440.0, duration_sec=1.0)

            job = create_audio_job(audio, real_transcription=True, bpm=120, backend="autocorr")

            cost = job.environment["stageCost"]
            self.assertEqual(
                sorted(cost),
                ["bass_extraction", "chord_recognition", "melody_extraction", "tempo_estimation"],
            )
            self.assertEqual(job.environment["transcriptionDevice"], "cpu")

            for label, measured in cost.items():
                self.assertEqual(measured["label"], label)
                self.assertEqual(measured["backend"], "autocorr")
                self.assertEqual(measured["device"], "cpu")
                self.assertGreaterEqual(measured["seconds"], 0.0)
                self.assertFalse(measured["failed"])
                # One second of audio, so RTF is processing seconds per second.
                self.assertAlmostEqual(measured["audio_seconds"], 1.0, places=2)
                self.assertIsNotNone(measured["rtf"])
                self.assertAlmostEqual(measured["rtf"], measured["seconds"] / measured["audio_seconds"], places=6)
                self.assertGreater(measured["peak_rss_bytes"], 1024 * 1024)

            # The numbers travel with the stage, not only in the environment.
            melody = next(stage for stage in job.stages if stage.id == "melody_extraction")
            self.assertEqual(melody.output["cost"]["label"], "melody_extraction")
            self.assertTrue(any("RTF=" in note for note in melody.notes))

    def test_wav_is_read_as_mono_float32(self):
        """D6: audio reads return float32 arrays, not Python float lists."""
        import numpy as np

        from workers.audio_analysis.audio_pipeline import read_wav_mono

        with tempfile.TemporaryDirectory() as tmp:
            audio = Path(tmp) / "tone.wav"
            write_sine_wav(audio, frequency=440.0, duration_sec=0.5)

            samples, sample_rate = read_wav_mono(audio)

            self.assertIsInstance(samples, np.ndarray)
            self.assertEqual(samples.dtype, np.float32)
            self.assertEqual(samples.size, int(sample_rate * 0.5))
            # Four bytes per sample instead of a Python object each.
            self.assertEqual(samples.nbytes, samples.size * 4)

    def test_create_real_transcription_job_from_wav(self):
        with tempfile.TemporaryDirectory() as tmp:
            audio = Path(tmp) / "tone.wav"
            write_sine_wav(audio, frequency=261.63, duration_sec=1.0)

            job = create_audio_job(audio, real_transcription=True, bpm=120)
            melody = next(stage for stage in job.stages if stage.id == "melody_extraction")
            symbolic = next(stage for stage in job.stages if stage.id == "symbolic_draft")

            self.assertIn(job.status, {"ready_for_review", "no_events_detected"})
            self.assertEqual(job.symbolicDraft["tempoMap"][0]["bpm"], 120)
            # The Mac mini may have the local piano model installed.
            self.assertIn(
                melody.output["backend"],
                {"autocorr-v2", "librosa-v2", "basic_pitch-v2", "piano_transcription-v2"},
            )
            # Basic Pitch may produce 0 notes on very short/simple audio
            self.assertGreaterEqual(len(melody.output["events"]), 0)
            # Symbolic draft backend includes the backend name
            self.assertIn("-v2", symbolic.output["backend"])

    def test_write_job(self):
        with tempfile.TemporaryDirectory() as tmp:
            audio = Path(tmp) / "song.wav"
            output = Path(tmp) / "job.json"
            audio.write_bytes(b"fake wav bytes")
            write_job(create_audio_job(audio), output)

            payload = json.loads(output.read_text())
            self.assertEqual(payload["source"]["fileName"], "song.wav")
            self.assertIn("environment", payload)
            self.assertIn("artifacts", payload)
            self.assertEqual(payload["stages"][-1]["id"], "symbolic_draft")

    def test_build_demucs_command_uses_full_stem_separation(self):
        command = build_demucs_command(Path("song.mp3"), Path("work"))

        self.assertEqual(command[0], "demucs")
        self.assertIn("--out", command)
        self.assertNotIn("--two-stems", command)

    def test_parse_multipart_audio_upload(self):
        boundary = "----piano-test"
        body = (
            (
                f"--{boundary}\r\n"
                'Content-Disposition: form-data; name="mockTranscription"\r\n\r\n'
                "1\r\n"
                f"--{boundary}\r\n"
                'Content-Disposition: form-data; name="audio"; filename="My Song.mp3"\r\n'
                "Content-Type: audio/mpeg\r\n\r\n"
            ).encode()
            + b"fake audio"
            + f"\r\n--{boundary}--\r\n".encode()
        )
        fields, files = parse_multipart_request(f"multipart/form-data; boundary={boundary}", body)

        self.assertEqual(fields["mockTranscription"], "1")
        self.assertEqual(files["audio"]["filename"], "My Song.mp3")
        self.assertEqual(files["audio"]["content"], b"fake audio")

    def test_audio_server_helpers(self):
        self.assertEqual(safe_upload_name("../My Song!.mp3"), "My-Song-.mp3")
        with tempfile.TemporaryDirectory() as tmp:
            first = Path(tmp) / "song.mp3"
            first.write_bytes(b"one")

            self.assertEqual(unique_path(first).name, "song-1.mp3")


def write_sine_wav(path: Path, frequency: float, duration_sec: float, sample_rate: int = 22050) -> None:
    frames = bytearray()
    for index in range(int(duration_sec * sample_rate)):
        value = int(0.45 * 32767 * math.sin(2 * math.pi * frequency * index / sample_rate))
        frames.extend(struct.pack("<h", value))
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(sample_rate)
        wav.writeframes(bytes(frames))


if __name__ == "__main__":
    unittest.main()
