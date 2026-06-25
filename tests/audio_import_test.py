import tempfile
import unittest
import wave
from io import BytesIO
from pathlib import Path

from fastapi import BackgroundTasks
from starlette.datastructures import UploadFile

from workers.api import routes_audio_import
from workers.audio_analysis.audio_import import (
    PRIMARY_AUDIO_IMPORT_BACKEND,
    AudioImportError,
    AudioToMidiService,
    TimelineMidiNote,
    UploadedAudioService,
    build_timeline_track,
    dedupe_timeline_notes,
    preserve_transcribed_piano_notes,
    select_piano_practice_notes,
    validate_youtube_url,
)
from workers.audio_analysis.song_transcriber import (
    BassNote,
    Chord,
    MelodyNote,
    Section,
    SongIR,
    TranscriptionResult,
)


class AudioImportTest(unittest.TestCase):
    def setUp(self):
        routes_audio_import.jobs.clear()
        self._original_service = routes_audio_import.audio_to_midi_service

    def tearDown(self):
        routes_audio_import.audio_to_midi_service = self._original_service
        routes_audio_import.jobs.clear()

    def test_youtube_url_validation_rejects_non_youtube(self):
        self.assertEqual(
            validate_youtube_url("https://www.youtube.com/watch?v=abc123"),
            "https://www.youtube.com/watch?v=abc123",
        )
        self.assertEqual(validate_youtube_url("https://youtu.be/abc123"), "https://youtu.be/abc123")
        with self.assertRaises(AudioImportError):
            validate_youtube_url("https://example.com/watch?v=abc123")
        with self.assertRaises(AudioImportError):
            validate_youtube_url("file:///etc/passwd")

    def test_upload_validation_rejects_unsupported_files(self):
        service = UploadedAudioService()
        with self.assertRaises(AudioImportError):
            service.validate_filename("movie.mp4")
        with self.assertRaises(AudioImportError):
            service.save_temporary_file("song.mp3", b"", Path(tempfile.gettempdir()))

    def test_timeline_track_creation_splits_hands(self):
        track = build_timeline_track(_demo_song_ir(), "job_test")

        self.assertEqual(track.type, "midi")
        self.assertEqual(track.source, "audio_import")
        self.assertEqual([note.hand for note in track.notes], ["left", "right", "right"])
        self.assertEqual(track.notes[0].start, 0)
        self.assertEqual(track.analysis["tempo"], 120)
        self.assertEqual(track.analysis["durationBeats"], 4)

    def test_timeline_dedupes_full_range_and_bass_pass_duplicates(self):
        notes = dedupe_timeline_notes(
            [
                TimelineMidiNote("melody-low", 48, 0.0, 1.0, 82, "left"),
                TimelineMidiNote("bass-low", 48, 0.0, 0.75, 76, "left"),
                TimelineMidiNote("melody-high", 64, 0.5, 0.5, 80, "right"),
            ]
        )

        self.assertEqual([(note.pitch, note.start) for note in notes], [(48, 0.0), (64, 0.5)])
        self.assertEqual(notes[0].duration, 1.0)
        self.assertEqual(notes[0].velocity, 82)

    def test_piano_practice_note_selection_limits_dense_clusters(self):
        selected = select_piano_practice_notes(
            [
                MelodyNote(36, 0.0, 0.5, 0.8, 80),
                MelodyNote(40, 0.01, 0.5, 0.7, 78),
                MelodyNote(60, 0.0, 0.5, 0.72, 78),
                MelodyNote(64, 0.0, 0.5, 0.75, 80),
                MelodyNote(67, 0.0, 0.5, 0.82, 82),
                MelodyNote(71, 0.0, 0.5, 0.84, 84),
                MelodyNote(72, 1.0, 1.5, 0.9, 88),
            ]
        )

        self.assertEqual([note.pitch for note in selected[:3]], [36, 67, 71])
        self.assertEqual(len([note for note in selected if note.start < 0.1]), 3)

    def test_faithful_cleanup_preserves_polyphony_dynamics_and_lengths(self):
        preserved = preserve_transcribed_piano_notes(
            [
                MelodyNote(36, 0.0, 0.5, 0.8, 50),
                MelodyNote(40, 0.01, 0.7, 0.7, 62),
                MelodyNote(60, 0.0, 0.25, 0.72, 91),
                MelodyNote(64, 0.0, 1.4, 0.75, 84),
                MelodyNote(67, 0.0, 0.08, 0.82, 100),
            ]
        )

        self.assertEqual([note.pitch for note in preserved], [36, 60, 64, 67, 40])
        self.assertEqual([note.velocity for note in preserved[:4]], [50, 91, 84, 100])
        self.assertGreater(preserved[2].end - preserved[2].start, 1.0)

    def test_audio_to_midi_service_builds_public_result(self):
        with tempfile.TemporaryDirectory() as tmp:
            wav = Path(tmp) / "input.wav"
            _write_silent_wav(wav)
            service = AudioToMidiService(transcriber=_fake_transcriber)

            result = service.transcribe_to_midi(str(wav), "job_unit", Path(tmp) / "out")

            self.assertTrue(Path(result.midi_path).exists())
            self.assertEqual(Path(result.midi_path).name, "output.mid")
            self.assertEqual(result.analysis["key"], "A minor")
            self.assertEqual(result.analysis["backend"], PRIMARY_AUDIO_IMPORT_BACKEND)
            self.assertEqual(result.timeline_track.source, "audio_import")
            self.assertGreater(len(result.timeline_track.notes), 0)

    def test_create_youtube_job_endpoint_queues_background_task(self):
        request = _FakeJsonRequest({"sourceType": "youtube", "url": "https://www.youtube.com/watch?v=abc123"})
        background = BackgroundTasks()

        response = _run_async(routes_audio_import.create_audio_import_job(request, background))

        self.assertEqual(response["status"], "queued")
        self.assertIn(response["jobId"], routes_audio_import.jobs)
        self.assertEqual(len(background.tasks), 1)

    def test_create_file_job_endpoint_queues_background_task(self):
        upload = UploadFile(filename="song.wav", file=BytesIO(_wav_bytes()))
        request = _FakeFormRequest({"sourceType": "file", "file": upload})
        background = BackgroundTasks()

        response = _run_async(routes_audio_import.create_audio_import_job(request, background))

        self.assertEqual(response["status"], "queued")
        self.assertIn(response["jobId"], routes_audio_import.jobs)
        self.assertEqual(len(background.tasks), 1)

    def test_process_upload_job_and_fetch_result(self):
        routes_audio_import.audio_to_midi_service = AudioToMidiService(transcriber=_fake_transcriber)
        with tempfile.TemporaryDirectory() as tmp:
            job_id = "job_route_success"
            job = routes_audio_import.AudioImportJob(
                job_id=job_id,
                source_type="file",
                job_dir=Path(tmp) / job_id,
            )
            routes_audio_import.jobs[job_id] = job

            routes_audio_import._process_upload_job(job_id, "song.wav", _wav_bytes())

            self.assertEqual(job.status, "completed")
            self.assertEqual(job.stage, "completed")
            self.assertIsNotNone(job.result)
            self.assertEqual(job.result["jobId"], job_id)
            self.assertEqual(job.result["timelineTrack"]["source"], "audio_import")
            self.assertTrue(job.result["midiUrl"].endswith("/output.mid"))
            self.assertTrue((job.job_dir / "output.mid").read_bytes().startswith(b"MThd"))

    def test_failed_transcription_reports_clear_status(self):
        routes_audio_import.audio_to_midi_service = AudioToMidiService(transcriber=_failing_transcriber)
        with tempfile.TemporaryDirectory() as tmp:
            job_id = "job_route_failed"
            job = routes_audio_import.AudioImportJob(
                job_id=job_id,
                source_type="file",
                job_dir=Path(tmp) / job_id,
            )
            routes_audio_import.jobs[job_id] = job

            routes_audio_import._process_upload_job(job_id, "song.wav", _wav_bytes())

            self.assertEqual(job.status, "failed")
            self.assertEqual(job.stage, "failed")
            self.assertIn("No usable notes", job.message)


def _fake_transcriber(input_file, config):
    output_dir = Path(config.output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    midi = output_dir / "fake.mid"
    midi.write_bytes(b"MThd\x00\x00\x00\x06\x00\x01\x00\x01\x01\xe0MTrk\x00\x00\x00\x04\x00\xff/\x00")
    song_ir = _demo_song_ir()
    song_ir.metadata["backend"] = config.backend
    return TranscriptionResult(
        song_ir=song_ir,
        midi_file=str(midi),
        song_ir_file=str(output_dir / "fake.song-ir.json"),
        json_file=str(output_dir / "fake.json"),
        chords=song_ir.chords,
        tempo=song_ir.tempo,
        key=song_ir.key,
    )


def _failing_transcriber(input_file, config):
    raise AudioImportError("No usable notes were detected.")


def _demo_song_ir():
    return SongIR(
        title="demo",
        tempo=120,
        key="A minor",
        time_signature="4/4",
        duration=2.0,
        melody=[
            MelodyNote(60, 0.0, 0.5, 0.8, 80),
            MelodyNote(64, 0.5, 1.0, 0.8, 82),
        ],
        bass=[BassNote(48, 0.0, 1.0, 0.7, 76)],
        chords=[Chord("Am", 0.0, 2.0, 0.7)],
        sections=[Section("intro", 0.0, 2.0)],
    )


def _wav_bytes():
    with tempfile.NamedTemporaryFile(suffix=".wav") as handle:
        path = Path(handle.name)
        _write_silent_wav(path)
        return path.read_bytes()


def _write_silent_wav(path: Path):
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(44100)
        wav.writeframes(b"\x00\x00" * 44100)


def _run_async(coro):
    import asyncio

    return asyncio.run(coro)


class _FakeJsonRequest:
    headers = {"content-type": "application/json"}

    def __init__(self, payload):
        self.payload = payload

    async def json(self):
        return self.payload


class _FakeFormRequest:
    headers = {"content-type": "multipart/form-data; boundary=test"}

    def __init__(self, form):
        self._form = form

    async def form(self):
        return self._form


if __name__ == "__main__":
    unittest.main()
