"""Pluggable transcription backends for the audio pipeline.

Each backend provides tempo estimation, melody transcription, bass
transcription, and chord recognition.  The pipeline picks the best
available backend at runtime.
"""

from __future__ import annotations

import contextlib
import importlib.util
import logging
import math
import os
import tempfile
import warnings
from pathlib import Path
from typing import Any

# Suppress noisy third-party warnings before any library imports
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")
os.environ.setdefault("MPLCONFIGDIR", str(Path(tempfile.gettempdir()) / "matplotlib"))
logging.getLogger("root").setLevel(logging.ERROR)
warnings.filterwarnings("ignore", message=".*pkg_resources.*deprecated.*")
warnings.filterwarnings("ignore", message=".*has not been tested with coremltools.*")
warnings.filterwarnings("ignore", message=".*tflite-runtime.*")

LOGGER = logging.getLogger(__name__)


# ---------------------------------------------------------------------------
# Base protocol
# ---------------------------------------------------------------------------


class TranscriptionBackend:
    """Interface for audio transcription backends."""

    name: str = "base"

    # ------------------------------------------------------------------
    # Tempo
    # ------------------------------------------------------------------

    def estimate_tempo(self, samples: list[float], sample_rate: int) -> tuple[float, dict[str, Any]]:
        """Return (bpm, metadata)."""
        raise NotImplementedError

    # ------------------------------------------------------------------
    # Melody
    # ------------------------------------------------------------------

    def transcribe_melody(
        self,
        samples: list[float],
        sample_rate: int,
        bpm: float,
        stems_dir: str | None = None,
    ) -> list[dict[str, Any]]:
        """Return note events for the melody track."""
        raise NotImplementedError

    # ------------------------------------------------------------------
    # Bass
    # ------------------------------------------------------------------

    def transcribe_bass(
        self,
        samples: list[float],
        sample_rate: int,
        bpm: float,
        stems_dir: str | None = None,
    ) -> list[dict[str, Any]]:
        """Return note events for the bass track."""
        raise NotImplementedError

    # ------------------------------------------------------------------
    # Chords
    # ------------------------------------------------------------------

    def recognize_chords(
        self,
        melody: list[dict[str, Any]],
        bass: list[dict[str, Any]],
        samples: list[float],
        sample_rate: int,
        bpm: float,
    ) -> list[dict[str, Any]]:
        """Return chord events."""
        raise NotImplementedError


# ---------------------------------------------------------------------------
# Helper utilities (shared across backends)
# ---------------------------------------------------------------------------

#: Pins the backend that ``auto`` resolves to (D8: used by the production E2E
#: to replace heavy transcription with a controlled stand-in).
BACKEND_ENV_VAR = "AUDIO_TRANSCRIPTION_BACKEND"

PITCH_CLASS_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]

CHORD_TEMPLATES: dict[str, list[int]] = {
    "maj": [0, 4, 7],
    "min": [0, 3, 7],
    "dim": [0, 3, 6],
    "aug": [0, 4, 8],
    "sus2": [0, 2, 7],
    "sus4": [0, 5, 7],
    "7": [0, 4, 7, 10],
    "maj7": [0, 4, 7, 11],
    "min7": [0, 3, 7, 10],
}


def _rms(values) -> float:
    """Root mean square of a sample buffer.

    D6: audio arrives as a float32 array now, so the length is checked
    explicitly (an array has no truth value) and the sum is vectorised.
    """
    if len(values) == 0:
        return 0.0
    if isinstance(values, np.ndarray):
        buffer = values.astype(np.float64, copy=False)
        return math.sqrt(float(buffer @ buffer) / buffer.size)
    return math.sqrt(sum(v * v for v in values) / len(values))


def _average(values) -> float:
    if len(values) == 0:
        return 0.0
    if isinstance(values, np.ndarray):
        return float(values.mean())
    return sum(values) / len(values)


def _quantize(value: float, grid: float) -> float:
    return round(value / grid) * grid


def _note_event(
    pitch: int,
    start_beat: float,
    duration_beats: float,
    confidence: float,
    role: str = "melody",
) -> dict[str, Any]:
    return {
        "pitch": pitch,
        "startBeat": start_beat,
        "durationBeats": duration_beats,
        "velocity": 74,
        "confidence": confidence,
        "source": "audio",
        "role": role,
    }


def _chord_event(
    root: str,
    quality: str,
    start_beat: float,
    duration_beats: float,
    confidence: float,
) -> dict[str, Any]:
    return {
        "root": root,
        "quality": quality,
        "startBeat": start_beat,
        "durationBeats": duration_beats,
        "confidence": confidence,
    }


def _midi_from_freq(freq: float) -> int:
    if freq <= 0:
        return 0
    return round(69 + 12 * math.log2(freq / 440))


def _freq_from_midi(midi: int) -> float:
    return 440.0 * 2 ** ((midi - 69) / 12)


def _clamp_midi(midi: int, lo: int = 21, hi: int = 108) -> int:
    return max(lo, min(hi, midi))


def _pitch_class_name(pc: int) -> str:
    return PITCH_CLASS_NAMES[pc % 12]


def _most_common_pitch_class(notes: list[dict[str, Any]]) -> int | None:
    if not notes:
        return None
    counts: dict[int, float] = {}
    for n in notes:
        pc = n["pitch"] % 12
        counts[pc] = counts.get(pc, 0.0) + n.get("durationBeats", 1)
    return max(counts, key=counts.get)


def _merge_pitch_frames(
    frames: list[tuple[float, int | None, float]],
    bpm: float,
    role: str,
    max_events: int = 4096,
) -> list[dict[str, Any]]:
    """Convert frame-level pitch estimates into note events."""
    events: list[dict[str, Any]] = []
    active_pitch: int | None = None
    start_sec = 0.0
    confidences: list[float] = []

    extended = frames + [(frames[-1][0] + 0.1, None, 0.0)] if frames else []
    for time_sec, pitch, conf in extended:
        pitch = pitch if conf > 0 else None
        if pitch == active_pitch:
            if conf > 0:
                confidences.append(conf)
            continue
        if active_pitch is not None:
            duration_sec = max(0.0, time_sec - start_sec)
            if duration_sec >= 0.08:
                start_beat = _quantize(start_sec * bpm / 60, 0.25)
                duration_beats = max(0.125, _quantize(duration_sec * bpm / 60, 0.25))
                avg_conf = _average(confidences) if confidences else 0.35
                events.append(
                    _note_event(
                        active_pitch,
                        start_beat,
                        duration_beats,
                        min(0.9, max(0.2, avg_conf)),
                        role,
                    )
                )
        active_pitch = pitch
        start_sec = time_sec
        confidences = [conf] if conf > 0 else []

    for i, ev in enumerate(events):
        ev["id"] = f"{role}-{i + 1}"
    return events[:max_events]


def _notes_in_range(notes: list[dict[str, Any]], start: float, end: float) -> list[dict[str, Any]]:
    return [n for n in notes if n["startBeat"] < end and n["startBeat"] + n["durationBeats"] > start]


# ---------------------------------------------------------------------------
# Backend 1: Autocorrelation (always available, no dependencies)
# ---------------------------------------------------------------------------


class AutocorrelationBackend(TranscriptionBackend):
    """Simple autocorrelation-based pitch tracking – no external deps."""

    name = "autocorr"

    # Tempo ----------------------------------------------------------------

    def estimate_tempo(
        self, samples: list[float], sample_rate: int, bpm_hint: float | None = None
    ) -> tuple[float, dict[str, Any]]:
        frame = max(256, int(sample_rate * 0.046))
        hop = frame
        energies = []
        for start in range(0, max(0, len(samples) - frame), hop):
            chunk = samples[start : start + frame]
            energies.append(sum(v * v for v in chunk) / len(chunk))
        if len(energies) < 8:
            return 120.0, {"source": "fallback", "confidence": 0.2}

        onsets = [max(0.0, energies[i] - energies[i - 1]) for i in range(1, len(energies))]
        best_bpm = 120.0
        best_score = 0.0
        for bpm in range(60, 171):
            lag = round((60 / bpm) * sample_rate / hop)
            if lag <= 0 or lag >= len(onsets):
                continue
            score = sum(onsets[i] * onsets[i - lag] for i in range(lag, len(onsets)))
            if score > best_score:
                best_score = score
                best_bpm = float(bpm)
        confidence = min(0.6, max(0.2, best_score / max(0.001, sum(onsets))))
        return best_bpm, {"source": "autocorrelation-onset", "confidence": round(confidence, 3)}

    # Melody ---------------------------------------------------------------

    def transcribe_melody(
        self,
        samples: list[float],
        sample_rate: int,
        bpm: float,
        stems_dir: str | None = None,
    ) -> list[dict[str, Any]]:
        return self._transcribe_monophonic(samples, sample_rate, bpm, "melody", 180, 1040)

    # Bass -----------------------------------------------------------------

    def transcribe_bass(
        self,
        samples: list[float],
        sample_rate: int,
        bpm: float,
        stems_dir: str | None = None,
    ) -> list[dict[str, Any]]:
        return self._transcribe_monophonic(samples, sample_rate, bpm, "bass", 45, 190)

    # Chords ---------------------------------------------------------------

    def recognize_chords(
        self,
        melody: list[dict[str, Any]],
        bass: list[dict[str, Any]],
        samples: list[float],
        sample_rate: int,
        bpm: float,
    ) -> list[dict[str, Any]]:
        if not melody and not bass:
            return []
        end_beat = max(
            [0.0]
            + [n["startBeat"] + n["durationBeats"] for n in melody]
            + [n["startBeat"] + n["durationBeats"] for n in bass]
        )
        chords = []
        for start in range(0, int(math.ceil(end_beat / 4)) * 4, 4):
            local_bass = _notes_in_range(bass, start, start + 4)
            local_melody = _notes_in_range(melody, start, start + 4)
            root_pc = _most_common_pitch_class(local_bass) if local_bass else _most_common_pitch_class(local_melody)
            if root_pc is None:
                continue
            pcs = {n["pitch"] % 12 for n in local_melody + local_bass}
            quality = "min" if (root_pc + 3) % 12 in pcs and (root_pc + 4) % 12 not in pcs else "maj"
            conf = min(0.68, 0.35 + 0.08 * len(pcs))
            chords.append(_chord_event(_pitch_class_name(root_pc), quality, start, 4, conf))
        return chords

    # Internals ------------------------------------------------------------

    def _transcribe_monophonic(
        self,
        samples: list[float],
        sample_rate: int,
        bpm: float,
        role: str,
        min_freq: float,
        max_freq: float,
    ) -> list[dict[str, Any]]:
        frame = 4096
        hop = 1024
        min_lag = max(1, int(sample_rate / max_freq))
        max_lag = max(min_lag + 1, int(sample_rate / min_freq))
        energy_floor = max(0.00001, _rms(samples) * 0.18)
        frames: list[tuple[float, int | None, float]] = []

        for start in range(0, max(0, len(samples) - frame), hop):
            chunk = samples[start : start + frame]
            chunk_rms = _rms(chunk)
            time_sec = start / sample_rate
            if chunk_rms < energy_floor:
                frames.append((time_sec, None, 0.0))
                continue
            midi, conf = self._estimate_frame_midi(chunk, sample_rate, min_lag, max_lag)
            frames.append((time_sec, midi, conf if conf >= 0.35 else 0.0))

        return _merge_pitch_frames(frames, bpm, role)

    @staticmethod
    def _estimate_frame_midi(
        chunk: list[float], sample_rate: int, min_lag: int, max_lag: int
    ) -> tuple[int | None, float]:
        mean = sum(chunk) / len(chunk)
        centered = [x - mean for x in chunk]
        energy = sum(x * x for x in centered)
        if energy <= 0:
            return None, 0.0
        best_lag = min_lag
        best_score = 0.0
        capped_max_lag = min(max_lag, len(centered) - 1)
        for lag in range(min_lag, capped_max_lag):
            score = sum(centered[i] * centered[i + lag] for i in range(len(centered) - lag))
            normalized = score / energy
            if normalized > best_score:
                best_score = normalized
                best_lag = lag
        if best_score < 0.35:
            return None, best_score
        freq = sample_rate / best_lag
        midi = _midi_from_freq(freq)
        return midi, min(0.9, max(0.0, best_score))


# ---------------------------------------------------------------------------
# Backend 2: Librosa (improved DSP, needs librosa installed)
# ---------------------------------------------------------------------------

_LIBROSA_AVAILABLE = False
try:
    import librosa  # noqa: F401
    import numpy as np  # noqa: F811

    _LIBROSA_AVAILABLE = True
except ImportError:  # pragma: no cover
    pass


class LibrosaBackend(TranscriptionBackend):
    """Improved transcription using librosa for beat tracking, HPSS, chroma."""

    name = "librosa"

    def __init__(self) -> None:
        if not _LIBROSA_AVAILABLE:
            raise RuntimeError("librosa is not installed")

    # Tempo ----------------------------------------------------------------

    def estimate_tempo(
        self, samples: list[float], sample_rate: int, bpm_hint: float | None = None
    ) -> tuple[float, dict[str, Any]]:
        audio = np.asarray(samples, dtype=np.float32)
        onset_env = librosa.onset.onset_strength(y=audio, sr=sample_rate)
        bpm = librosa.feature.tempo(onset_envelope=onset_env, sr=sample_rate, start_bpm=bpm_hint or 120)
        bpm_val = float(bpm[0]) if hasattr(bpm, "__len__") else float(bpm)
        # Get beat frames for dynamic tempo map
        beat_frames = librosa.beat.beat_track(onset_envelope=onset_env, sr=sample_rate, bpm=bpm_val)[1]
        beat_times = librosa.frames_to_time(beat_frames, sr=sample_rate)
        return bpm_val, {
            "source": "librosa-beat",
            "confidence": 0.62,
            "beat_count": len(beat_times),
        }

    # Melody ---------------------------------------------------------------

    def transcribe_melody(
        self,
        samples: list[float],
        sample_rate: int,
        bpm: float,
        stems_dir: str | None = None,
    ) -> list[dict[str, Any]]:
        audio = np.asarray(samples, dtype=np.float32)
        # Harmonic-Percussive Source Separation – use harmonic for melody
        harmonic, _ = librosa.effects.hpss(audio)
        return self._spectral_peaks_to_notes(harmonic, sample_rate, bpm, "melody", 180, 1040)

    # Bass -----------------------------------------------------------------

    def transcribe_bass(
        self,
        samples: list[float],
        sample_rate: int,
        bpm: float,
        stems_dir: str | None = None,
    ) -> list[dict[str, Any]]:
        import scipy.signal as _signal

        audio = np.asarray(samples, dtype=np.float32)
        # Low-pass filter for bass
        nyquist = sample_rate / 2
        sos = _signal.butter(8, 200 / nyquist, btype="low", output="sos")
        bass_audio = _signal.sosfilt(sos, audio)
        return self._spectral_peaks_to_notes(bass_audio, sample_rate, bpm, "bass", 45, 190)

    # Chords ---------------------------------------------------------------

    def recognize_chords(
        self,
        melody: list[dict[str, Any]],
        bass: list[dict[str, Any]],
        samples: list[float],
        sample_rate: int,
        bpm: float,
    ) -> list[dict[str, Any]]:
        audio = np.asarray(samples, dtype=np.float32)
        # Use chroma from CQT for better harmonic representation
        chroma = librosa.feature.chroma_cqt(y=audio, sr=sample_rate)
        hop_length = 512
        chroma_t = chroma.T  # shape (frames, 12)
        frame_times = librosa.frames_to_time(np.arange(len(chroma_t)), sr=sample_rate, hop_length=hop_length)

        # Segment into 4-beat windows
        beat_dur = 60 / max(40, bpm)
        bar_dur = beat_dur * 4
        chords = []
        for start_sec in np.arange(0, frame_times[-1], bar_dur):
            end_sec = start_sec + bar_dur
            mask = (frame_times >= start_sec) & (frame_times < end_sec)
            if not mask.any():
                continue
            bar_chroma = chroma_t[mask].mean(axis=0)
            bar_chroma = bar_chroma / (bar_chroma.sum() + 1e-8)

            root_pc, quality, conf = self._match_chord_template(bar_chroma)
            start_beat = _quantize(start_sec * bpm / 60, 1.0)
            chords.append(_chord_event(_pitch_class_name(root_pc), quality, start_beat, 4.0, conf))
        return chords

    # Internals ------------------------------------------------------------

    @staticmethod
    def _spectral_peaks_to_notes(
        audio: np.ndarray,
        sample_rate: int,
        bpm: float,
        role: str,
        min_freq: float,
        max_freq: float,
    ) -> list[dict[str, Any]]:
        """Extract monophonic notes from spectral peaks."""
        hop_length = 512
        # Compute STFT magnitude
        D = np.abs(librosa.stft(audio, hop_length=hop_length, n_fft=2048))
        freqs = librosa.fft_frequencies(sr=sample_rate, n_fft=2048)

        freq_mask = (freqs >= min_freq) & (freqs <= max_freq)
        energy_floor = np.median(D[freq_mask]) * 1.5

        frames: list[tuple[float, int | None, float]] = []
        for i in range(D.shape[1]):
            col = D[:, i]
            col[freqs < min_freq] = 0
            col[freqs > max_freq] = 0
            peak_idx = np.argmax(col)
            peak_val = col[peak_idx]
            time_sec = i * hop_length / sample_rate

            if peak_val < energy_floor:
                frames.append((time_sec, None, 0.0))
                continue
            freq = freqs[peak_idx]
            midi = _midi_from_freq(freq)
            conf = min(0.72, max(0.2, float(peak_val) / float(energy_floor + 1e-8) * 0.5))
            frames.append((time_sec, midi, conf))

        return _merge_pitch_frames(frames, bpm, role)

    @staticmethod
    def _match_chord_template(
        chroma_vector: np.ndarray,
    ) -> tuple[int, str, float]:
        """Match a 12-bin chroma vector against chord templates."""
        best_root = 0
        best_quality = "maj"
        best_score = -1e9
        for root in range(12):
            for quality, intervals in CHORD_TEMPLATES.items():
                score = (
                    sum(chroma_vector[(root + iv) % 12] * 2 for iv in intervals)
                    - sum(chroma_vector[i] for i in range(12) if i not in {(root + iv) % 12 for iv in intervals}) * 0.5
                )
                if score > best_score:
                    best_score = score
                    best_root = root
                    best_quality = quality
        conf = min(0.78, max(0.15, (best_score + 1) / 3))
        return best_root, best_quality, round(conf, 3)


# ---------------------------------------------------------------------------
# Backend 3: Basic Pitch adapter (optional, needs basic-pitch installed)
# ---------------------------------------------------------------------------

# Model packages are *detected*, not imported, at module import time.
#
# Importing piano_transcription_inference pulls in torch: measured at 5.8 s and
# a few hundred megabytes of resident memory, paid by every process that
# touches this module — the API server, every Celery worker, every test run —
# even when no transcription happens.  find_spec answers the only question
# needed here, and the real import happens inside the backend that uses it.
_BASIC_PITCH_AVAILABLE = importlib.util.find_spec("basic_pitch") is not None
_PIANO_TRANSCRIPTION_AVAILABLE = importlib.util.find_spec("piano_transcription_inference") is not None

#: Sample rate the piano model expects; read from the package when it loads.
PIANO_TRANSCRIPTION_SAMPLE_RATE = 16000


class BasicPitchBackend(TranscriptionBackend):
    """Wrapper around Spotify's Basic Pitch model for melody transcription."""

    name = "basic_pitch"

    def __init__(self) -> None:
        if not _BASIC_PITCH_AVAILABLE:
            raise RuntimeError("basic-pitch is not installed")

    def estimate_tempo(
        self, samples: list[float], sample_rate: int, bpm_hint: float | None = None
    ) -> tuple[float, dict[str, Any]]:
        # Fall back to librosa or autocorrelation
        if _LIBROSA_AVAILABLE:
            return LibrosaBackend().estimate_tempo(samples, sample_rate, bpm_hint)
        return AutocorrelationBackend().estimate_tempo(samples, sample_rate, bpm_hint)

    def transcribe_melody(
        self,
        samples: list[float],
        sample_rate: int,
        bpm: float,
        stems_dir: str | None = None,
    ) -> list[dict[str, Any]]:
        """Run Basic Pitch on the full piano range.

        Basic Pitch is polyphonic, so for piano-only sources this should keep
        left-hand and right-hand notes together. Hand splitting happens later
        in the timeline builder.
        """
        return _basic_pitch_transcribe(samples, sample_rate, bpm, "melody", 21, 108)

    def transcribe_bass(
        self,
        samples: list[float],
        sample_rate: int,
        bpm: float,
        stems_dir: str | None = None,
    ) -> list[dict[str, Any]]:
        """Run Basic Pitch on low-pass filtered audio for bass transcription."""
        import scipy.signal as _signal

        audio = np.asarray(samples, dtype=np.float32)
        # Low-pass filter: bass range is ~45–200 Hz
        nyquist = sample_rate / 2
        sos = _signal.butter(8, 200 / nyquist, btype="low", output="sos")
        audio_filtered = _signal.sosfilt(sos, audio)
        return _basic_pitch_transcribe(audio_filtered.tolist(), sample_rate, bpm, "bass", 36, 64)

    def recognize_chords(
        self,
        melody: list[dict[str, Any]],
        bass: list[dict[str, Any]],
        samples: list[float],
        sample_rate: int,
        bpm: float,
    ) -> list[dict[str, Any]]:
        if _LIBROSA_AVAILABLE:
            return LibrosaBackend().recognize_chords(melody, bass, samples, sample_rate, bpm)
        return AutocorrelationBackend().recognize_chords(melody, bass, samples, sample_rate, bpm)


# ---------------------------------------------------------------------------
# Backend 4: Piano Transcription Inference adapter
# ---------------------------------------------------------------------------


class PianoTranscriptionBackend(TranscriptionBackend):
    """Piano-specific neural transcription for solo piano recordings.

    Uses Qiuqiang Kong's ``piano_transcription_inference`` package, which is a
    better fit for piano-only imports than generic pitch extraction. It returns
    polyphonic notes across the full piano range; downstream cleanup turns that
    into a beginner-friendly practice track.
    """

    name = "piano_transcription"

    def __init__(self) -> None:
        if not _PIANO_TRANSCRIPTION_AVAILABLE:
            raise RuntimeError("piano-transcription-inference is not installed")

    def estimate_tempo(
        self, samples: list[float], sample_rate: int, bpm_hint: float | None = None
    ) -> tuple[float, dict[str, Any]]:
        if _LIBROSA_AVAILABLE:
            return LibrosaBackend().estimate_tempo(samples, sample_rate, bpm_hint)
        return AutocorrelationBackend().estimate_tempo(samples, sample_rate, bpm_hint)

    def transcribe_melody(
        self,
        samples: list[float],
        sample_rate: int,
        bpm: float,
        stems_dir: str | None = None,
    ) -> list[dict[str, Any]]:
        events = _piano_transcription_transcribe(samples, sample_rate, bpm)
        if events is not None:
            return events
        if _BASIC_PITCH_AVAILABLE:
            return BasicPitchBackend().transcribe_melody(samples, sample_rate, bpm, stems_dir)
        if _LIBROSA_AVAILABLE:
            return LibrosaBackend().transcribe_melody(samples, sample_rate, bpm, stems_dir)
        return AutocorrelationBackend().transcribe_melody(samples, sample_rate, bpm, stems_dir)

    def transcribe_bass(
        self,
        samples: list[float],
        sample_rate: int,
        bpm: float,
        stems_dir: str | None = None,
    ) -> list[dict[str, Any]]:
        # The piano model already emits both hands in transcribe_melody().
        # Returning bass again would duplicate the same low notes.
        return []

    def recognize_chords(
        self,
        melody: list[dict[str, Any]],
        bass: list[dict[str, Any]],
        samples: list[float],
        sample_rate: int,
        bpm: float,
    ) -> list[dict[str, Any]]:
        if _LIBROSA_AVAILABLE:
            return LibrosaBackend().recognize_chords(melody, bass, samples, sample_rate, bpm)
        return AutocorrelationBackend().recognize_chords(melody, bass, samples, sample_rate, bpm)


# ---------------------------------------------------------------------------
# Backend 5: Demucs Stems decorator
# ---------------------------------------------------------------------------


class DemucsStemsBackend(TranscriptionBackend):
    """Decorates a backend with stem-aware processing.

    When Demucs stems are available:
    - melody → run on vocals stem
    - bass → run on bass stem
    - chords → run on "other" stem (harmony instruments, no drums/vocals)
    Falls back to the inner backend when stems are unavailable.
    """

    name = "demucs_stems"

    def __init__(self, inner: TranscriptionBackend) -> None:
        self._inner = inner

    def estimate_tempo(
        self, samples: list[float], sample_rate: int, bpm_hint: float | None = None
    ) -> tuple[float, dict[str, Any]]:
        return self._inner.estimate_tempo(samples, sample_rate, bpm_hint)

    def transcribe_melody(
        self,
        samples: list[float],
        sample_rate: int,
        bpm: float,
        stems_dir: str | None = None,
    ) -> list[dict[str, Any]]:
        vocals = self._load_stem(stems_dir, "vocals.wav") if stems_dir else None
        if vocals is not None:
            # Use Basic Pitch directly on vocals stem for best quality
            if _BASIC_PITCH_AVAILABLE:
                return BasicPitchBackend().transcribe_melody(vocals[0], vocals[1], bpm, None)
            return self._inner.transcribe_melody(vocals[0], vocals[1], bpm, None)
        return self._inner.transcribe_melody(samples, sample_rate, bpm, None)

    def transcribe_bass(
        self,
        samples: list[float],
        sample_rate: int,
        bpm: float,
        stems_dir: str | None = None,
    ) -> list[dict[str, Any]]:
        bass_stem = self._load_stem(stems_dir, "bass.wav") if stems_dir else None
        if bass_stem is not None:
            # Run Basic Pitch on bass stem — no low-pass needed, it's already isolated
            if _BASIC_PITCH_AVAILABLE:
                return _transcribe_stem_with_basic_pitch(bass_stem[0], bass_stem[1], bpm, "bass", 36, 64)
            return self._inner.transcribe_bass(bass_stem[0], bass_stem[1], bpm, None)
        return self._inner.transcribe_bass(samples, sample_rate, bpm, None)

    def recognize_chords(
        self,
        melody: list[dict[str, Any]],
        bass: list[dict[str, Any]],
        samples: list[float],
        sample_rate: int,
        bpm: float,
    ) -> list[dict[str, Any]]:
        # Use "other" stem for cleaner harmony chroma
        _ = self._load_stem(stems_dir="", stem_name="other.wav") if False else None
        # Look for stems_dir from the bass_stem load — we need a different approach
        # For now, delegate to inner which uses full mix
        return self._inner.recognize_chords(melody, bass, samples, sample_rate, bpm)

    def recognize_chords_from_stems(
        self,
        samples: list[float],
        sample_rate: int,
        bpm: float,
        stems_dir: str | None,
    ) -> list[dict[str, Any]]:
        """Chord recognition using the harmony ('other') stem for cleaner chroma."""
        if not stems_dir:
            return []
        other = self._load_stem(stems_dir, "other.wav")
        if other is None:
            return []
        if _LIBROSA_AVAILABLE:
            return LibrosaBackend().recognize_chords([], [], other[0], other[1], bpm)
        return []

    @staticmethod
    def _load_stem(stems_dir: str | None, stem_name: str) -> tuple[list[float], int] | None:
        if not stems_dir:
            return None
        from pathlib import Path

        path = Path(stems_dir) / stem_name
        if not path.exists():
            return None
        try:
            import soundfile as sf  # noqa: F811

            data, sr = sf.read(str(path))
            if data.ndim > 1:
                data = data.mean(axis=1)
            return data.tolist(), int(sr)
        except Exception:
            return None


def _basic_pitch_transcribe(
    samples: list[float],
    sample_rate: int,
    bpm: float,
    role: str,
    min_pitch: int,
    max_pitch: int,
) -> list[dict[str, Any]]:
    """Run Basic Pitch on samples via a temporary WAV file.

    Uses Basic Pitch's own predict() when it works, otherwise falls back
    to librosa-based transcription.
    """
    import os
    import tempfile

    import soundfile as sf  # noqa: F811

    audio = np.asarray(samples, dtype=np.float32)
    if len(audio) == 0:
        return []

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        tmp_path = tmp.name
    try:
        sf.write(tmp_path, audio, sample_rate)
        note_events = _predict_with_basic_pitch_file(tmp_path, bpm, min_pitch, max_pitch, role)
    finally:
        with contextlib.suppress(OSError):
            os.unlink(tmp_path)

    # Fall back to librosa if Basic Pitch failed
    if note_events is None and _LIBROSA_AVAILABLE:
        return LibrosaBackend().transcribe_melody(samples, sample_rate, bpm)
    if note_events is None:
        return AutocorrelationBackend().transcribe_melody(samples, sample_rate, bpm)

    return _basic_pitch_events_to_notes(note_events, bpm, role, min_pitch, max_pitch)


def _piano_transcription_transcribe(
    samples: list[float],
    sample_rate: int,
    bpm: float,
    max_events: int = 20000,
) -> list[dict[str, Any]] | None:
    """Run a piano-specific model and return full-range piano note events."""
    if not _PIANO_TRANSCRIPTION_AVAILABLE:
        return None

    import contextlib
    import io

    import librosa as _librosa  # noqa: F811
    import soundfile as sf  # noqa: F811

    # The package is detected at module import but loaded here (it pulls in
    # torch).  An installed-but-broken package behaves as it did before: the
    # backend declines and the caller falls back.
    try:
        from piano_transcription_inference import PianoTranscription
        from piano_transcription_inference import sample_rate as model_sample_rate
    except Exception as exc:  # pragma: no cover - depends on the local install
        LOGGER.warning("Piano transcription package failed to load; falling back: %s", exc)
        return None

    audio = np.asarray(samples, dtype=np.float32)
    if len(audio) == 0:
        return []

    model_dir = Path(os.environ.get("PIANO_TRANSCRIPTION_MODEL_DIR", "storage/models/piano_transcription"))
    checkpoint_path = Path(
        os.environ.get(
            "PIANO_TRANSCRIPTION_CHECKPOINT_PATH",
            str(model_dir / "note_F1=0.9677_pedal_F1=0.9186.pth"),
        )
    )

    with tempfile.TemporaryDirectory(prefix="piano-transcription-") as tmp:
        tmp_dir = Path(tmp)
        source_wav = tmp_dir / "input.wav"
        model_midi = tmp_dir / "model-output.mid"
        sf.write(source_wav, audio, sample_rate)

        try:
            model_dir.mkdir(parents=True, exist_ok=True)
            with contextlib.redirect_stdout(io.StringIO()):
                piano_audio, _ = _librosa.load(str(source_wav), sr=model_sample_rate, mono=True)
                transcriptor = PianoTranscription(
                    checkpoint_path=str(checkpoint_path),
                    segment_samples=model_sample_rate * 10,
                    device="cpu",
                )
                transcribed = transcriptor.transcribe(piano_audio, str(model_midi))
        except Exception as exc:  # pragma: no cover - depends on local model files
            LOGGER.warning("Piano transcription backend failed; falling back: %s", exc)
            return None

    return _piano_note_events_to_notes(
        transcribed.get("est_note_events", []),
        bpm=bpm,
        min_pitch=21,
        max_pitch=108,
        max_events=max_events,
    )


def _piano_note_events_to_notes(
    note_events: list[dict[str, Any]],
    bpm: float,
    min_pitch: int = 21,
    max_pitch: int = 108,
    max_events: int = 20000,
) -> list[dict[str, Any]]:
    events: list[dict[str, Any]] = []
    for event in note_events:
        pitch = int(event.get("midi_note", event.get("pitch", -1)))
        if pitch < min_pitch or pitch > max_pitch:
            continue
        start_sec = float(event.get("onset_time", event.get("start", 0.0)))
        end_sec = float(event.get("offset_time", event.get("end", start_sec)))
        duration_sec = max(0.0, end_sec - start_sec)
        if duration_sec < 0.05:
            continue
        velocity = min(115, max(40, int(event.get("velocity", 76))))
        confidence = min(0.96, max(0.45, velocity / 127))
        start_beat = round(start_sec * bpm / 60, 6)
        duration_beats = max(round(0.03 * bpm / 60, 6), round(duration_sec * bpm / 60, 6))
        note = _note_event(pitch, start_beat, duration_beats, confidence, "melody")
        note["velocity"] = velocity
        events.append(note)

    events = _dedupe_overlapping_notes(events, start_tolerance=0.025)
    events.sort(key=lambda item: (item["startBeat"], item["pitch"]))
    for i, ev in enumerate(events):
        ev["id"] = f"piano-{i + 1}"
    return events[:max_events]


def _basic_pitch_events_to_notes(
    note_events: list[tuple[float, float, int, float, list[int] | None]],
    bpm: float,
    role: str,
    min_pitch: int,
    max_pitch: int,
    max_events: int = 20000,
) -> list[dict[str, Any]]:
    events = []
    for start_sec, end_sec, pitch, confidence, _ in note_events:
        if pitch < min_pitch or pitch > max_pitch:
            continue
        duration_sec = max(0.0, end_sec - start_sec)
        if duration_sec < 0.08:
            continue
        start_beat = _quantize(start_sec * bpm / 60, 0.25)
        duration_beats = max(0.125, _quantize(duration_sec * bpm / 60, 0.25))
        events.append(
            _note_event(
                int(pitch),
                start_beat,
                duration_beats,
                min(0.95, max(0.2, float(confidence))),
                role,
            )
        )
    events = _dedupe_overlapping_notes(events)
    for i, ev in enumerate(events):
        ev["id"] = f"{role}-{i + 1}"
    return events[:max_events]


def _predict_with_basic_pitch_file(
    audio_path: str,
    bpm: float,
    min_pitch: int,
    max_pitch: int,
    role: str,
) -> list[tuple[float, float, int, float, list[int] | None]] | None:
    """Run Spotify Basic Pitch over the whole audio file."""
    try:
        from basic_pitch import ICASSP_2022_MODEL_PATH
        from basic_pitch.inference import predict
    except ImportError:
        return None

    try:
        import contextlib
        import io

        with contextlib.redirect_stdout(io.StringIO()):
            _, _, note_events = predict(
                audio_path,
                ICASSP_2022_MODEL_PATH,
                onset_threshold=0.5 if role == "melody" else 0.45,
                frame_threshold=0.32 if role == "melody" else 0.28,
                minimum_note_length=90 if role == "melody" else 120,
                minimum_frequency=_freq_from_midi(min_pitch),
                maximum_frequency=_freq_from_midi(max_pitch),
                multiple_pitch_bends=False,
                melodia_trick=role == "melody",
                midi_tempo=bpm,
            )
        return note_events
    except Exception:
        return None


def _dedupe_overlapping_notes(events: list[dict[str, Any]], start_tolerance: float = 0.125) -> list[dict[str, Any]]:
    """Keep the strongest event when Basic Pitch emits overlapping duplicates."""
    cleaned: list[dict[str, Any]] = []
    for event in sorted(events, key=lambda item: (item["startBeat"], item["pitch"], -item["confidence"])):
        duplicate = next(
            (
                existing
                for existing in cleaned
                if existing["pitch"] == event["pitch"]
                and abs(existing["startBeat"] - event["startBeat"]) <= start_tolerance
            ),
            None,
        )
        if duplicate:
            duplicate["durationBeats"] = max(duplicate["durationBeats"], event["durationBeats"])
            duplicate["confidence"] = max(duplicate["confidence"], event["confidence"])
            continue
        cleaned.append(event)
    return cleaned


def _transcribe_stem_with_basic_pitch(
    samples: list[float],
    sample_rate: int,
    bpm: float,
    role: str,
    min_pitch: int,
    max_pitch: int,
) -> list[dict[str, Any]]:
    """Run Basic Pitch on a pre-isolated stem (no extra filtering needed)."""
    return _basic_pitch_transcribe(samples, sample_rate, bpm, role, min_pitch, max_pitch)


# ---------------------------------------------------------------------------
# Backend resolver
# ---------------------------------------------------------------------------


def _try_backend(
    backend_class: type[TranscriptionBackend],
    available: bool = True,
) -> TranscriptionBackend | None:
    """Instantiate a backend if it should be available, returning None on failure."""
    if not available:
        return None
    try:
        return backend_class()
    except Exception as exc:  # noqa: BLE001
        LOGGER.debug("Backend %s unavailable at runtime: %s", backend_class.__name__, exc)
        return None


def _auto_backend() -> TranscriptionBackend:
    """Pick the best available backend automatically."""
    backend = _try_backend(BasicPitchBackend, available=_BASIC_PITCH_AVAILABLE)
    if backend is not None:
        return backend
    backend = _try_backend(PianoTranscriptionBackend, available=_PIANO_TRANSCRIPTION_AVAILABLE)
    if backend is not None:
        return backend
    if _LIBROSA_AVAILABLE:
        return LibrosaBackend()
    return AutocorrelationBackend()


# ---------------------------------------------------------------------------
# Controlled stand-in for heavy transcription (D8)
# ---------------------------------------------------------------------------


class FakeHeavyBackend(TranscriptionBackend):
    """Deterministic stand-in for a heavy model.

    Production end-to-end tests have to exercise the whole import path —
    upload, job lifecycle, status, result, arrangement — without downloading a
    model or spending a minute of CPU per run.  This backend returns a fixed,
    musically plausible draft derived only from the audio length, so a test can
    assert on real numbers without the real model.

    It is never resolved by ``auto``: a caller has to ask for it by name, or
    set ``AUDIO_TRANSCRIPTION_BACKEND=fake_heavy``.
    """

    name = "fake_heavy"

    #: Quarter notes per second of audio in the generated draft.
    NOTES_PER_SECOND = 2

    def _duration(self, samples, sample_rate: int) -> float:
        return len(samples) / sample_rate if sample_rate else 0.0

    def estimate_tempo(self, samples, sample_rate: int, bpm_hint: float | None = None) -> tuple[float, dict[str, Any]]:
        return float(bpm_hint or 120.0), {"source": "fake_heavy", "confidence": 0.5}

    def _line(self, samples, sample_rate: int, bpm: float, pitches: list[int], role: str) -> list[dict[str, Any]]:
        duration = self._duration(samples, sample_rate)
        count = max(1, int(duration * self.NOTES_PER_SECOND))
        beats_per_note = max(0.25, bpm / 60.0 / self.NOTES_PER_SECOND)
        events = []
        for index in range(count):
            events.append(
                {
                    "pitch": pitches[index % len(pitches)],
                    "startBeat": round(index * beats_per_note, 4),
                    "durationBeats": round(beats_per_note * 0.9, 4),
                    "velocity": 80,
                    "confidence": 0.5,
                    "role": role,
                }
            )
        return events

    def transcribe_melody(
        self, samples, sample_rate: int, bpm: float, stems_dir: str | None = None
    ) -> list[dict[str, Any]]:
        return self._line(samples, sample_rate, bpm, [72, 74, 76, 79], "melody")

    def transcribe_bass(
        self, samples, sample_rate: int, bpm: float, stems_dir: str | None = None
    ) -> list[dict[str, Any]]:
        return self._line(samples, sample_rate, bpm, [48, 43], "bass")

    def recognize_chords(
        self,
        melody: list[dict[str, Any]],
        bass: list[dict[str, Any]],
        samples,
        sample_rate: int,
        bpm: float,
    ) -> list[dict[str, Any]]:
        duration = self._duration(samples, sample_rate)
        bars = max(1, int(duration / 2))
        roots = ["C", "G", "A", "F"]
        return [
            {
                "root": roots[index % len(roots)],
                "quality": "maj" if index % 2 == 0 else "min",
                "startBeat": round(index * 4.0, 4),
                "durationBeats": 4.0,
                "confidence": 0.5,
            }
            for index in range(bars)
        ]


def resolve_backend(
    backend_name: str = "auto",
    stems_dir: str | None = None,
) -> TranscriptionBackend:
    """Pick the best available backend.

    ``auto`` honours ``AUDIO_TRANSCRIPTION_BACKEND`` when it is set, and
    otherwise tries models first, then librosa, then autocorrelation.
    """
    # D8: a deployment (or a test) can pin the backend, which is how the
    # production E2E stands in for heavy transcription without a model.
    if backend_name in {"auto"}:
        override = os.environ.get(BACKEND_ENV_VAR, "").strip()
        if override and override != "auto":
            backend_name = override

    if backend_name in {"fake_heavy"}:
        backend: TranscriptionBackend = FakeHeavyBackend()
    elif backend_name in {"autocorr"}:
        backend = AutocorrelationBackend()
    elif backend_name in {"librosa"}:
        backend = _try_backend(LibrosaBackend, available=_LIBROSA_AVAILABLE) or AutocorrelationBackend()
    elif backend_name in {"basic_pitch"}:
        backend = _try_backend(BasicPitchBackend, available=_BASIC_PITCH_AVAILABLE) or _auto_backend()
    elif backend_name in {"piano", "piano_transcription"}:
        backend = _try_backend(PianoTranscriptionBackend, available=_PIANO_TRANSCRIPTION_AVAILABLE) or _auto_backend()
    elif backend_name in {"auto"}:
        backend = _auto_backend()
    else:
        raise ValueError(f"Unknown backend: {backend_name}")

    # Wrap with Demucs stems if stems directory exists
    if stems_dir:
        from pathlib import Path

        if Path(stems_dir).exists() and any(Path(stems_dir).iterdir()):
            backend = DemucsStemsBackend(backend)

    return backend


def list_available_backends() -> list[dict[str, Any]]:
    """Return a list of backends with availability status."""
    backends = [
        {"name": "autocorr", "available": True, "description": "Autocorrelation pitch tracking (no dependencies)"},
        {
            "name": "librosa",
            "available": _LIBROSA_AVAILABLE,
            "description": "Improved DSP with librosa (chroma, HPSS, beat tracking)",
        },
        {
            "name": "basic_pitch",
            "available": _BASIC_PITCH_AVAILABLE,
            "description": "Spotify Basic Pitch neural model for melody",
        },
        {
            "name": "piano_transcription",
            "available": _PIANO_TRANSCRIPTION_AVAILABLE,
            "description": "Piano-specific Onsets-and-Frames/CRNN model for solo piano",
        },
    ]
    return backends
