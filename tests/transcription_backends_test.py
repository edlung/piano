"""Tests for pluggable transcription backends."""

import math
import tempfile
import unittest
from importlib.util import find_spec
from pathlib import Path
from unittest import mock

import numpy as np
import pretty_midi

from workers.audio_analysis.transcription_backends import (
    AutocorrelationBackend,
    DemucsStemsBackend,
    LibrosaBackend,
    PianoTranscriptionBackend,
    _basic_pitch_events_to_notes,
    _piano_note_events_to_notes,
    list_available_backends,
    resolve_backend,
)

# Skip decorator for tests that need optional ML packages
_piano_transcription_available = find_spec("piano_transcription_inference") is not None
skipWithoutPianoTranscription = unittest.skipUnless(
    _piano_transcription_available,
    "piano-transcription-inference is not installed",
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


class BasicPitchBackendTest(unittest.TestCase):
    def test_basic_pitch_events_keep_notes_after_first_two_seconds(self):
        events = _basic_pitch_events_to_notes(
            [
                (0.0, 0.45, 60, 0.8, None),
                (2.8, 3.25, 64, 0.82, None),
                (5.4, 5.9, 67, 0.78, None),
            ],
            bpm=120,
            role="melody",
            min_pitch=36,
            max_pitch=96,
        )

        self.assertEqual([event["pitch"] for event in events], [60, 64, 67])
        self.assertGreater(events[-1]["startBeat"], 10)

    def test_basic_pitch_event_cleanup_dedupes_same_pitch_onsets(self):
        events = _basic_pitch_events_to_notes(
            [
                (1.0, 1.4, 64, 0.5, None),
                (1.03, 1.55, 64, 0.85, None),
                (1.5, 1.9, 65, 0.7, None),
            ],
            bpm=120,
            role="melody",
            min_pitch=36,
            max_pitch=96,
        )

        self.assertEqual([event["pitch"] for event in events], [64, 65])
        self.assertEqual(events[0]["confidence"], 0.85)

    def test_basic_pitch_events_keep_full_piano_range(self):
        events = _basic_pitch_events_to_notes(
            [
                (0.0, 0.5, 21, 0.8, None),
                (0.5, 1.0, 108, 0.75, None),
                (1.0, 1.5, 20, 0.9, None),
                (1.5, 2.0, 109, 0.9, None),
            ],
            bpm=120,
            role="melody",
            min_pitch=21,
            max_pitch=108,
        )

        self.assertEqual([event["pitch"] for event in events], [21, 108])

    def test_basic_pitch_events_keep_long_song_tail(self):
        raw = [(index * 0.2, index * 0.2 + 0.12, 60 + index % 12, 0.7, None) for index in range(1500)]

        events = _basic_pitch_events_to_notes(raw, bpm=120, role="melody", min_pitch=21, max_pitch=108)

        self.assertEqual(len(events), 1500)
        self.assertGreater(events[-1]["startBeat"], 500)


class PianoTranscriptionBackendTest(unittest.TestCase):
    def test_piano_events_convert_full_range_polyphony(self):
        events = _piano_note_events_to_notes(
            [
                {"midi_note": 21, "onset_time": 0.0, "offset_time": 0.4, "velocity": 60},
                {"midi_note": 64, "onset_time": 0.0, "offset_time": 0.5, "velocity": 92},
                {"midi_note": 108, "onset_time": 0.5, "offset_time": 0.9, "velocity": 88},
                {"midi_note": 109, "onset_time": 1.0, "offset_time": 1.4, "velocity": 100},
            ],
            bpm=120,
        )

        self.assertEqual([event["pitch"] for event in events], [21, 64, 108])
        self.assertEqual(events[0]["velocity"], 60)
        self.assertEqual(events[0]["role"], "melody")
        self.assertEqual(events[1]["durationBeats"], 1.0)

    def test_piano_events_keep_long_song_tail(self):
        raw = [
            {
                "midi_note": 48 + index % 36,
                "onset_time": index * 0.18,
                "offset_time": index * 0.18 + 0.1,
                "velocity": 72,
            }
            for index in range(1500)
        ]

        events = _piano_note_events_to_notes(raw, bpm=120)

        self.assertEqual(len(events), 1500)
        self.assertGreater(events[-1]["startBeat"], 500)

    @skipWithoutPianoTranscription
    def test_piano_backend_bass_does_not_duplicate_full_transcription(self):
        backend = PianoTranscriptionBackend()

        self.assertEqual(backend.transcribe_bass([], 44100, 120), [])


class TranskunAdapterTest(unittest.TestCase):
    def test_numpy_audio_runs_selected_model_and_preserves_both_hands(self):
        def infer(command, **kwargs):
            self.assertEqual(command[-3], "transkun")
            self.assertTrue(Path(command[-2]).is_file())
            midi = pretty_midi.PrettyMIDI()
            instrument = pretty_midi.Instrument(0)
            instrument.notes = [pretty_midi.Note(80, 36, 0, 0.5), pretty_midi.Note(92, 72, 0, 0.5)]
            midi.instruments.append(instrument)
            midi.write(command[-1])

        with (
            mock.patch("workers.audio_analysis.transcription_backends._TRANSKUN_AVAILABLE", True),
            mock.patch("workers.audio_analysis.managed_process.run_managed", side_effect=infer),
        ):
            backend = resolve_backend("transkun")
            events = backend.transcribe_melody(np.zeros(1600), 16000, 120)
            self.assertEqual([e["pitch"] for e in events], [36, 72])
            self.assertEqual([e["velocity"] for e in events], [80, 92])
            self.assertEqual(backend.transcribe_bass([], 16000, 120), [])


class ResolveBackendTest(unittest.TestCase):
    def test_auto_resolves(self):
        b = resolve_backend("auto")
        self.assertIn(b.name, {"autocorr", "librosa", "basic_pitch", "piano_transcription"})

    def test_autocorr_resolves(self):
        b = resolve_backend("autocorr")
        self.assertEqual(b.name, "autocorr")

    def test_librosa_resolves(self):
        b = resolve_backend("librosa")
        self.assertEqual(b.name, "librosa")

    @skipWithoutPianoTranscription
    def test_piano_transcription_resolves(self):
        b = resolve_backend("piano_transcription")
        self.assertEqual(b.name, "piano_transcription")

    def test_list_available(self):
        backends = list_available_backends()
        self.assertEqual(len(backends), 5)
        self.assertTrue(backends[0]["available"])  # autocorr always available

    def test_unknown_backend_raises(self):
        with self.assertRaises(ValueError):
            resolve_backend("nonexistent")


if __name__ == "__main__":
    unittest.main()
