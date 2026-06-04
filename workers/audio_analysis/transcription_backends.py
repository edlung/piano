"""Pluggable transcription backends for the audio pipeline.

Each backend provides tempo estimation, melody transcription, bass
transcription, and chord recognition.  The pipeline picks the best
available backend at runtime.
"""

from __future__ import annotations

import logging
import math
import os
import warnings
from typing import Any

# Suppress noisy third-party warnings before any library imports
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")
logging.getLogger("root").setLevel(logging.ERROR)
warnings.filterwarnings("ignore", message=".*pkg_resources.*deprecated.*")
warnings.filterwarnings("ignore", message=".*has not been tested with coremltools.*")
warnings.filterwarnings("ignore", message=".*tflite-runtime.*")


# ---------------------------------------------------------------------------
# Base protocol
# ---------------------------------------------------------------------------


class TranscriptionBackend:
    """Interface for audio transcription backends."""

    name: str = "base"

    # ------------------------------------------------------------------
    # Tempo
    # ------------------------------------------------------------------

    def estimate_tempo(
        self, samples: list[float], sample_rate: int
    ) -> tuple[float, dict[str, Any]]:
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


def _rms(values: list[float]) -> float:
    if not values:
        return 0.0
    return math.sqrt(sum(v * v for v in values) / len(values))


def _average(values: list[float]) -> float:
    return sum(values) / len(values) if values else 0.0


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
    max_events: int = 256,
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


def _notes_in_range(
    notes: list[dict[str, Any]], start: float, end: float
) -> list[dict[str, Any]]:
    return [
        n
        for n in notes
        if n["startBeat"] < end and n["startBeat"] + n["durationBeats"] > start
    ]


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

        onsets = [
            max(0.0, energies[i] - energies[i - 1]) for i in range(1, len(energies))
        ]
        best_bpm = 120.0
        best_score = 0.0
        for bpm in range(60, 171):
            lag = round((60 / bpm) * sample_rate / hop)
            if lag <= 0 or lag >= len(onsets):
                continue
            score = sum(
                onsets[i] * onsets[i - lag] for i in range(lag, len(onsets))
            )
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
        return self._transcribe_monophonic(
            samples, sample_rate, bpm, "melody", 180, 1040
        )

    # Bass -----------------------------------------------------------------

    def transcribe_bass(
        self,
        samples: list[float],
        sample_rate: int,
        bpm: float,
        stems_dir: str | None = None,
    ) -> list[dict[str, Any]]:
        return self._transcribe_monophonic(
            samples, sample_rate, bpm, "bass", 45, 190
        )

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
            root_pc = (
                _most_common_pitch_class(local_bass)
                if local_bass
                else _most_common_pitch_class(local_melody)
            )
            if root_pc is None:
                continue
            pcs = {n["pitch"] % 12 for n in local_melody + local_bass}
            quality = (
                "min"
                if (root_pc + 3) % 12 in pcs and (root_pc + 4) % 12 not in pcs
                else "maj"
            )
            conf = min(0.68, 0.35 + 0.08 * len(pcs))
            chords.append(
                _chord_event(_pitch_class_name(root_pc), quality, start, 4, conf)
            )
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
            score = sum(
                centered[i] * centered[i + lag] for i in range(len(centered) - lag)
            )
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
    import numpy as np  # noqa: F811
    import librosa  # noqa: F401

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
        audio = np.array(samples, dtype=np.float32)
        onset_env = librosa.onset.onset_strength(y=audio, sr=sample_rate)
        bpm = librosa.feature.tempo(
            onset_envelope=onset_env, sr=sample_rate, start_bpm=bpm_hint or 120
        )
        bpm_val = float(bpm[0]) if hasattr(bpm, "__len__") else float(bpm)
        # Get beat frames for dynamic tempo map
        beat_frames = librosa.beat.beat_track(
            onset_envelope=onset_env, sr=sample_rate, bpm=bpm_val
        )[1]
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
        audio = np.array(samples, dtype=np.float32)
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

        audio = np.array(samples, dtype=np.float32)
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
        audio = np.array(samples, dtype=np.float32)
        # Use chroma from CQT for better harmonic representation
        chroma = librosa.feature.chroma_cqt(y=audio, sr=sample_rate)
        hop_length = 512
        chroma_t = chroma.T  # shape (frames, 12)
        frame_times = librosa.frames_to_time(
            np.arange(len(chroma_t)), sr=sample_rate, hop_length=hop_length
        )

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
            chords.append(
                _chord_event(
                    _pitch_class_name(root_pc), quality, start_beat, 4.0, conf
                )
            )
        return chords

    # Internals ------------------------------------------------------------

    @staticmethod
    def _spectral_peaks_to_notes(
        audio: "np.ndarray",
        sample_rate: int,
        bpm: float,
        role: str,
        min_freq: float,
        max_freq: float,
    ) -> list[dict[str, Any]]:
        """Extract monophonic notes from spectral peaks."""
        hop_length = 512
        # Compute STFT magnitude
        D = np.abs(
            librosa.stft(audio, hop_length=hop_length, n_fft=2048)
        )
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
        chroma_vector: "np.ndarray",
    ) -> tuple[int, str, float]:
        """Match a 12-bin chroma vector against chord templates."""
        best_root = 0
        best_quality = "maj"
        best_score = -1e9
        for root in range(12):
            for quality, intervals in CHORD_TEMPLATES.items():
                score = sum(
                    chroma_vector[(root + iv) % 12] * 2 for iv in intervals
                ) - sum(
                    chroma_vector[i]
                    for i in range(12)
                    if i not in {(root + iv) % 12 for iv in intervals}
                ) * 0.5
                if score > best_score:
                    best_score = score
                    best_root = root
                    best_quality = quality
        conf = min(0.78, max(0.15, (best_score + 1) / 3))
        return best_root, best_quality, round(conf, 3)


# ---------------------------------------------------------------------------
# Backend 3: Basic Pitch adapter (optional, needs basic-pitch installed)
# ---------------------------------------------------------------------------

_BASIC_PITCH_AVAILABLE = False
try:
    from basic_pitch.inference import predict  # noqa: F401

    _BASIC_PITCH_AVAILABLE = True
except ImportError:  # pragma: no cover
    pass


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
        """Run Basic Pitch on the audio (writes temp WAV, model expects file path)."""
        return _basic_pitch_transcribe(samples, sample_rate, bpm, "melody", 80, 1040)

    def transcribe_bass(
        self,
        samples: list[float],
        sample_rate: int,
        bpm: float,
        stems_dir: str | None = None,
    ) -> list[dict[str, Any]]:
        """Run Basic Pitch on low-pass filtered audio for bass transcription."""
        import scipy.signal as _signal

        audio = np.array(samples, dtype=np.float32)
        # Low-pass filter: bass range is ~45–200 Hz
        nyquist = sample_rate / 2
        sos = _signal.butter(8, 200 / nyquist, btype="low", output="sos")
        audio_filtered = _signal.sosfilt(sos, audio)
        return _basic_pitch_transcribe(
            audio_filtered.tolist(), sample_rate, bpm, "bass", 36, 64
        )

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
# Backend 4: Demucs Stems decorator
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
        other_stem = self._load_stem(stems_dir="", stem_name="other.wav") if False else None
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
    def _load_stem(
        stems_dir: str | None, stem_name: str
    ) -> tuple[list[float], int] | None:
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

    audio = np.array(samples, dtype=np.float32)
    model_sr = 22050
    if sample_rate != model_sr:
        import librosa as _librosa  # noqa: F811
        audio = _librosa.resample(audio, orig_sr=sample_rate, target_sr=model_sr)
        effective_sr = model_sr
    else:
        effective_sr = sample_rate

    # Try Basic Pitch first
    note_events = _predict_with_basic_pitch(audio, effective_sr, min_pitch, max_pitch)

    # Fall back to librosa if Basic Pitch failed
    if note_events is None and _LIBROSA_AVAILABLE:
        return LibrosaBackend().transcribe_melody(samples, sample_rate, bpm)
    if note_events is None:
        return AutocorrelationBackend().transcribe_melody(samples, sample_rate, bpm)

    # Convert to our note format
    events = []
    for start_sec, end_sec, pitch, confidence, _ in note_events:
        if pitch < min_pitch or pitch > max_pitch:
            continue
        duration_sec = max(0.0, end_sec - start_sec)
        if duration_sec < 0.06:
            continue
        start_beat = _quantize(start_sec * bpm / 60, 0.125)
        duration_beats = max(0.125, _quantize(duration_sec * bpm / 60, 0.125))
        events.append(
            _note_event(int(pitch), start_beat, duration_beats, min(0.9, float(confidence)), role)
        )
    for i, ev in enumerate(events):
        ev["id"] = f"{role}-{i + 1}"
    return events[:256]


def _predict_with_basic_pitch(
    audio: "np.ndarray",
    sample_rate: int,
    min_freq: float | None = None,
    max_freq: float | None = None,
) -> list[tuple[float, float, int, float, list[int] | None]] | None:
    """Run Basic Pitch inference via TF compat v1 session.

    Basic Pitch 0.3.0 ships with a TF1-format saved model that TF 2.16+
    cannot load via the standard API.  We use the compatibility loader to
    run inference directly, then use pretty_midi / mir_eval to convert
    model output to note events.
    """
    import os
    import tempfile

    try:
        import tensorflow as tf
        from basic_pitch import ICASSP_2022_MODEL_PATH
    except ImportError:
        return None

    # Resample and pad/trim to the model's expected length (43844 samples)
    target_len = 43844
    if len(audio) < target_len:
        padded = np.zeros(target_len, dtype=np.float32)
        padded[:len(audio)] = audio
    else:
        padded = audio[:target_len]
    model_input = padded.reshape(1, -1, 1).astype(np.float32)

    model_path = ICASSP_2022_MODEL_PATH
    if not os.path.isdir(model_path):
        return None

    graph = tf.Graph()
    try:
        with graph.as_default():
            sess = tf.compat.v1.Session()
            tf.compat.v1.saved_model.loader.load(sess, ["serve"], model_path)

            input_tensor = graph.get_tensor_by_name("serving_default_input_2:0")
            # The model has Identity ops as outputs — find them via naming convention
            output_tensors = []
            for op in graph.get_operations():
                if op.type == "Identity" and op.name.startswith("Identity"):
                    output_tensors.append(op.outputs[0])

            if len(output_tensors) < 2:
                return None

            result = sess.run(output_tensors, feed_dict={input_tensor: model_input})
            sess.close()

        # result[0] = onset probabilities, result[1] = pitch activations
        onsets = result[0].squeeze()  # (frames,)
        pitch_activations = result[1].squeeze()  # (frames, midi_bins)

        return _model_output_to_notes(onsets, pitch_activations, sample_rate, min_freq, max_freq)
    except Exception:
        return None


def _model_output_to_notes(
    onsets: "np.ndarray",
    pitch_activations: "np.ndarray",
    sample_rate: int,
    min_freq: float | None,
    max_freq: float | None,
) -> list[tuple[float, float, int, float, None]]:
    """Convert Basic Pitch model output to note events.

    Uses a simplified version of Basic Pitch's post-processing:
    threshold onsets, find pitch peaks, merge into notes.
    """
    # Parameters matching Basic Pitch defaults
    onset_threshold = 0.5
    frame_threshold = 0.3
    min_note_len_ms = 127.7
    hop_size = 512  # samples per frame in the mel spectrogram

    # Find onset peaks
    onset_frames = np.where(onsets > onset_threshold)[0]

    # If no onsets, return empty
    if len(onset_frames) == 0:
        return []

    # For each onset frame, find the strongest pitch
    notes = []
    midi_min = max(0, int(8.1757989156 * 12 / np.log2(2)) if min_freq else 0)  # ~21 = A0
    if min_freq is not None:
        midi_min = max(0, int(np.round(69 + 12 * np.log2(min_freq / 440))))

    midi_max = pitch_activations.shape[-1] - 1
    if max_freq is not None:
        midi_max = min(midi_max, int(np.round(69 + 12 * np.log2(max_freq / 440))))

    for onset_frame in onset_frames:
        # Get pitch activation at this frame
        pitch_probs = pitch_activations[onset_frame, midi_min:midi_max + 1]
        if pitch_probs.max() < frame_threshold:
            continue
        pitch_bin = midi_min + int(np.argmax(pitch_probs))
        confidence = float(pitch_probs.max())

        # Find note end (where pitch drops below threshold)
        end_frame = onset_frame + 1
        while end_frame < pitch_activations.shape[0]:
            if pitch_activations[end_frame, pitch_bin] < frame_threshold:
                break
            end_frame += 1

        start_sec = onset_frame * hop_size / sample_rate
        end_sec = end_frame * hop_size / sample_rate
        duration_ms = (end_sec - start_sec) * 1000
        if duration_ms < min_note_len_ms:
            continue

        notes.append((start_sec, end_sec, pitch_bin, min(0.9, confidence), None))

    return notes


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


def resolve_backend(
    backend_name: str = "auto",
    stems_dir: str | None = None,
) -> TranscriptionBackend:
    """Pick the best available backend.

    ``auto`` tries models first, then librosa, then autocorrelation.
    """
    if backend_name == "autocorr":
        backend: TranscriptionBackend = AutocorrelationBackend()
    elif backend_name == "librosa":
        backend = LibrosaBackend()
    elif backend_name == "basic_pitch":
        backend = BasicPitchBackend()
    elif backend_name == "auto":
        if _BASIC_PITCH_AVAILABLE:
            backend = BasicPitchBackend()
        elif _LIBROSA_AVAILABLE:
            backend = LibrosaBackend()
        else:
            backend = AutocorrelationBackend()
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
        {"name": "librosa", "available": _LIBROSA_AVAILABLE, "description": "Improved DSP with librosa (chroma, HPSS, beat tracking)"},
        {"name": "basic_pitch", "available": _BASIC_PITCH_AVAILABLE, "description": "Spotify Basic Pitch neural model for melody"},
    ]
    return backends
