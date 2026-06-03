"""Tests for pluggable transcription backends."""

import math
import random
import unittest
import tempfile
from pathlib import Path

from workers.audio_analysis.transcription_backends import (
    AutocorrelationBackend,
    DemucsStemsBackend,
    LibrosaBackend,
    list_available_backends,
    resolve_backend,
)


def _sine(sample_rate: int, duration_sec: float, freq: float = 440.0) -> list[float]:
    """Generate a pure sine wave."""
    n = int(sample_rate * duration_sec)
    return [0.5 * math.sin(2 * math.pi * freq * i / sample_rate) for i in range(n)]


def _count_notes(events: list[dict]) -> int:
    return len(events)


class AutocorrelationBackendTest(unittest.TestCase):
    def setUp(self):
        self.backend = AutocorrelationBackend()

    def test_tempo_sine(self):
        samples = _sine(22050, 3.0, 440)
        bpm, meta = self.backend.estimate_tempo(samples, 22050)
        self.assertGreater(bpm, 40)
        self.assertLess(bpm, 200)
        self.assertIn("source", meta)

    def test_melody_detects_a4(self):
        samples = _sine(22050, 2.0, 440)
        bpm, _ = self.backend.estimate_tempo(samples, 22050)
        melody = self.backend.transcribe_melody(samples, 22050, bpm)
        self.assertGreater(_count_notes(melody), 0)
        # Should detect A4 (MIDI 69) or nearby
        pitches = [n["pitch"] for n in melody]
        self.assertTrue(any(67 <= p <= 72 for p in pitches), f"Expected A4 nearby, got: {pitches}")

    def test_bass_detects_low_pitch(self):
        samples = _sine(22050, 2.0, 110)  # A2 ~ bass range
        bpm, _ = self.backend.estimate_tempo(samples, 22050)
        bass = self.backend.transcribe_bass(samples, 22050, bpm)
        self.assertGreater(_count_notes(bass), 0)

    def test_chords_from_notes(self):
        melody = [
            {"pitch": 64, "startBeat": 0, "durationBeats": 2, "confidence": 0.7, "source": "audio"},
            {"pitch": 68, "startBeat": 2, "durationBeats": 2, "confidence": 0.7, "source": "audio"},
        ]
        bass = [
            {"pitch": 40, "startBeat": 0, "durationBeats": 4, "confidence": 0.8, "source": "audio"},
        ]
        chords = self.backend.recognize_chords(melody, bass, [], 22050, 120)
        self.assertGreater(_count_notes(chords), 0)

    def test_empty_returns_empty(self):
        self.assertEqual(_count_notes(self.backend.transcribe_melody([], 22050, 120)), 0)
        self.assertEqual(_count_notes(self.backend.transcribe_bass([], 22050, 120)), 0)
        self.assertEqual(_count_notes(self.backend.recognize_chords([], [], [], 22050, 120)), 0)


class LibrosaBackendTest(unittest.TestCase):
    def setUp(self):
        self.backend = LibrosaBackend()

    def test_tempo_sine(self):
        samples = _sine(22050, 3.0, 440)
        bpm, meta = self.backend.estimate_tempo(samples, 22050)
        self.assertGreater(bpm, 40)
        self.assertLess(bpm, 200)

    def test_melody_detects_a4(self):
        samples = _sine(22050, 2.0, 440)
        melody = self.backend.transcribe_melody(samples, 22050, 120)
        self.assertGreater(_count_notes(melody), 0)

    def test_bass_detects_low_pitch(self):
        samples = _sine(22050, 2.0, 110)
        bass = self.backend.transcribe_bass(samples, 22050, 120)
        self.assertGreater(_count_notes(bass), 0)

    def test_chords_from_audio(self):
        samples = _sine(22050, 3.0, 440)
        chords = self.backend.recognize_chords([], [], samples, 22050, 120)
        self.assertGreater(_count_notes(chords), 0)

    def test_all_events_have_required_fields(self):
        samples = _sine(22050, 1.5, 440)
        melody = self.backend.transcribe_melody(samples, 22050, 120)
        for note in melody:
            self.assertIn("pitch", note)
            self.assertIn("startBeat", note)
            self.assertIn("durationBeats", note)
            self.assertIn("confidence", note)
            self.assertIn("id", note)

        bass = self.backend.transcribe_bass(samples, 22050, 120)
        for note in bass:
            self.assertIn("pitch", note)
            self.assertIn("id", note)

        chords = self.backend.recognize_chords(melody, bass, samples, 22050, 120)
        for chord in chords:
            self.assertIn("root", chord)
            self.assertIn("quality", chord)
            self.assertIn("confidence", chord)


class DemucsStemsBackendTest(unittest.TestCase):
    def test_falls_back_when_no_stems(self):
        inner = AutocorrelationBackend()
        backend = DemucsStemsBackend(inner)
        self.assertEqual(backend.name, "demucs_stems")

        samples = _sine(22050, 1.0, 440)
        bpm, _ = backend.estimate_tempo(samples, 22050)
        melody = backend.transcribe_melody(samples, 22050, bpm)
        self.assertGreater(_count_notes(melody), 0)
        # Without actual stems, it should fall back to inner
        bass = backend.transcribe_bass(samples, 22050, bpm, stems_dir=None)
        self.assertGreater(_count_notes(bass), 0)

    def test_stems_dir_with_no_files(self):
        inner = AutocorrelationBackend()
        backend = DemucsStemsBackend(inner)
        with tempfile.TemporaryDirectory() as tmp:
            # Empty directory – should still fall back
            samples = _sine(22050, 1.0, 440)
            melody = backend.transcribe_melody(samples, 22050, 120, stems_dir=tmp)
            self.assertGreater(_count_notes(melody), 0)


class ResolveBackendTest(unittest.TestCase):
    def test_auto_resolves(self):
        b = resolve_backend("auto")
        self.assertIn(b.name, {"autocorr", "librosa", "basic_pitch"})

    def test_autocorr_resolves(self):
        b = resolve_backend("autocorr")
        self.assertEqual(b.name, "autocorr")

    def test_librosa_resolves(self):
        b = resolve_backend("librosa")
        self.assertEqual(b.name, "librosa")

    def test_list_available(self):
        backends = list_available_backends()
        self.assertEqual(len(backends), 3)
        self.assertTrue(backends[0]["available"])  # autocorr always available

    def test_unknown_backend_raises(self):
        with self.assertRaises(ValueError):
            resolve_backend("nonexistent")


if __name__ == "__main__":
    unittest.main()
