import math
import struct
import tempfile
import unittest
import wave
from pathlib import Path

from workers.audio_analysis.song_transcriber import (
    BassNote,
    Chord,
    MelodyNote,
    Section,
    SongIR,
    TranscriptionConfig,
    _needs_ffmpeg_normalize,
    cleanup_song_ir,
    export_midi,
    export_song_ir,
    transcribe_song,
)


class SongTranscriberTest(unittest.TestCase):
    def test_cleanup_removes_short_duplicates_and_merges_fragments(self):
        song = SongIR(
            title="cleanup",
            tempo=120,
            key="C major",
            time_signature="4/4",
            duration=4,
            melody=[
                MelodyNote(60, 0.0, 0.03, 0.3),
                MelodyNote(64, 0.02, 0.48, 0.5),
                MelodyNote(64, 0.021, 0.5, 0.8),
                MelodyNote(67, 1.0, 1.24, 0.6),
                MelodyNote(68, 1.25, 1.30, 0.4),
            ],
            bass=[
                BassNote(28, 0.0, 0.45, 0.7),
                BassNote(40, 0.46, 0.95, 0.7),
            ],
            chords=[
                Chord("C", 0.0, 1.0, 0.5),
                Chord("C", 1.0, 2.0, 0.6),
            ],
            sections=[Section("intro", 0.0, 4.0)],
        )

        cleaned = cleanup_song_ir(
            song,
            TranscriptionConfig(
                run_demucs=False,
                min_note_seconds=0.08,
                merge_gap_seconds=0.06,
                quantize_grid=0.25,
            ),
        )

        self.assertEqual([note.pitch for note in cleaned.melody], [64, 67])
        self.assertEqual(cleaned.melody[0].confidence, 0.8)
        self.assertGreaterEqual(cleaned.bass[0].pitch, 36)
        self.assertEqual(len(cleaned.chords), 1)
        self.assertEqual(cleaned.chords[0].name, "C")

    def test_wav_the_reader_cannot_decode_is_normalized(self):
        """A 24-bit recording has the right rate and channels and still needs ffmpeg."""
        for sample_width, needed in ((2, False), (3, True), (4, False)):
            with self.subTest(sample_width=sample_width), tempfile.TemporaryDirectory() as tmp:
                path = Path(tmp) / "take.wav"
                with wave.open(str(path), "wb") as wav:
                    wav.setnchannels(1)
                    wav.setsampwidth(sample_width)
                    wav.setframerate(44100)
                    wav.writeframes(b"\x00" * sample_width * 100)
                self.assertIs(_needs_ffmpeg_normalize(path), needed)

    def test_exports_song_ir_and_multitrack_midi(self):
        with tempfile.TemporaryDirectory() as tmp:
            song = _demo_song_ir()
            midi_path = Path(tmp) / "demo.mid"
            ir_path = Path(tmp) / "demo.song-ir.json"

            export_midi(song, midi_path)
            export_song_ir(song, ir_path)

            data = midi_path.read_bytes()
            self.assertTrue(data.startswith(b"MThd"))
            self.assertEqual(data.count(b"MTrk"), 4)
            self.assertIn(b"Chord Guide", data)
            self.assertIn('"melody"', ir_path.read_text())

    def test_transcribe_song_returns_public_result(self):
        with tempfile.TemporaryDirectory() as tmp:
            audio = Path(tmp) / "tone.wav"
            _write_sine_wav(audio, 440.0, 1.2, sample_rate=44100)

            result = transcribe_song(
                audio,
                TranscriptionConfig(
                    work_dir=Path(tmp) / "work",
                    output_dir=Path(tmp) / "out",
                    run_demucs=False,
                    backend="autocorr",
                    bpm_hint=120,
                ),
            )

            self.assertEqual(result.tempo, 120)
            self.assertTrue(result.key.endswith(("major", "minor")))
            self.assertTrue(Path(result.midi_file).exists())
            self.assertTrue(Path(result.song_ir_file).exists())
            self.assertEqual(result.song_ir.tempo, 120)
            self.assertGreaterEqual(len(result.song_ir.beat_grid), 2)
            self.assertIsInstance(result.chords, list)


def _demo_song_ir() -> SongIR:
    return SongIR(
        title="demo",
        tempo=96,
        key="A minor",
        time_signature="4/4",
        duration=4,
        melody=[
            MelodyNote(69, 0.0, 0.5, 0.9, 88),
            MelodyNote(72, 0.5, 1.0, 0.85, 84),
        ],
        bass=[BassNote(45, 0.0, 1.0, 0.8, 76)],
        chords=[Chord("Am", 0.0, 2.0, 0.7), Chord("E7", 2.0, 4.0, 0.6)],
        sections=[Section("intro", 0.0, 4.0)],
    )


def _write_sine_wav(path: Path, frequency: float, duration_sec: float, sample_rate: int) -> None:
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
