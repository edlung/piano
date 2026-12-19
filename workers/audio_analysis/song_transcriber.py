"""Audio-to-SongIR transcription module for piano-learning workflows.

The module is intentionally arrangement-oriented.  It favors a recognizable,
playable symbolic draft over dense raw transcription and exposes SongIR as the
canonical downstream format.
"""

from __future__ import annotations

import json
import logging
import math
import mimetypes
import shutil
import struct
import wave
from collections.abc import Iterable
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any

import numpy as np

from workers.audio_analysis.audio_io import SUPPORTED_SAMPLE_WIDTHS, read_wav_info
from workers.audio_analysis.audio_pipeline import (
    SUPPORTED_SUFFIXES,
    analyze_environment,
    read_wav_mono,
    run_demucs_separation,
    sha256_file,
)
from workers.audio_analysis.managed_process import JobCancelled, checkpoint, run_managed
from workers.audio_analysis.transcription_backends import PianoTranscriptionBackend, resolve_backend

LOGGER = logging.getLogger(__name__)

TARGET_SAMPLE_RATE = 44_100
FFMPEG_NORMALIZE_TIMEOUT_SECONDS = 300.0
DEFAULT_TIME_SIGNATURE = "4/4"
SUPPORTED_CHORD_QUALITIES = {"maj", "min", "7", "maj7", "min7", "sus2", "sus4"}
PITCH_CLASS_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]


@dataclass(slots=True)
class TranscriptionConfig:
    """Runtime knobs for the audio-to-MIDI pipeline."""

    work_dir: Path | None = None
    output_dir: Path | None = None
    run_demucs: bool = True
    backend: str = "auto"
    bpm_hint: float | None = None
    quantize_grid: float = 0.25
    min_note_seconds: float = 0.08
    merge_gap_seconds: float = 0.055
    max_melody_notes: int = 512
    max_bass_notes: int = 256
    chord_window_beats: float = 4.0
    force_rebuild: bool = False
    preparation: SharedPreparation | None = None


@dataclass(slots=True)
class AudioMetadata:
    path: str
    normalized_path: str
    duration: float
    sample_rate: int
    bitrate: int | None
    channels: int
    mime_type: str
    sha256: str


@dataclass(slots=True)
class Stems:
    vocals: str
    bass: str
    drums: str
    other: str
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class Section:
    label: str
    start: float
    end: float
    confidence: float = 0.5


@dataclass(slots=True)
class SongAnalysis:
    bpm: float
    key: str
    time_signature: str
    beat_grid: list[float]
    downbeats: list[float]
    sections: list[Section]
    confidence: float = 0.5


@dataclass(slots=True)
class MelodyNote:
    pitch: int
    start: float
    end: float
    confidence: float
    velocity: int = 76


@dataclass(slots=True)
class BassNote:
    pitch: int
    start: float
    end: float
    confidence: float
    velocity: int = 72


@dataclass(slots=True)
class Chord:
    name: str
    start: float
    end: float
    confidence: float = 0.5


@dataclass(slots=True)
class SongIR:
    title: str
    tempo: float
    key: str
    time_signature: str
    duration: float
    melody: list[MelodyNote]
    bass: list[BassNote]
    chords: list[Chord]
    sections: list[Section]
    beat_grid: list[float] = field(default_factory=list)
    downbeats: list[float] = field(default_factory=list)
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class TranscriptionResult:
    song_ir: SongIR
    midi_file: str
    song_ir_file: str
    json_file: str
    chords: list[Chord]
    tempo: float
    key: str
    metadata: dict[str, Any] = field(default_factory=dict)


@dataclass(slots=True)
class SharedPreparation:
    """Owned by one comparison. Reuse normalization, stems and tempo only inside that job."""

    ready: tuple[AudioMetadata, Stems, SongAnalysis] | None = None


def transcribe_song(input_file: str | Path, config: TranscriptionConfig | None = None) -> TranscriptionResult:
    """Run the full audio → SongIR → MIDI pipeline."""

    cfg = config or TranscriptionConfig()
    source_path = Path(input_file)
    if not source_path.exists():
        raise FileNotFoundError(f"Audio file not found: {source_path}")
    if source_path.suffix.lower() not in SUPPORTED_SUFFIXES:
        supported = ", ".join(sorted(SUPPORTED_SUFFIXES))
        raise ValueError(f"Unsupported audio format '{source_path.suffix}'. Supported: {supported}")

    work_dir = cfg.work_dir or source_path.parent / f"{source_path.stem}.song-work"
    output_dir = cfg.output_dir or work_dir
    work_dir.mkdir(parents=True, exist_ok=True)
    output_dir.mkdir(parents=True, exist_ok=True)

    # checkpoint() raises JobCancelled between stages when the running job's
    # cancellation scope reports a stop; a stage already in progress may
    # finish, but no later stage starts.
    LOGGER.info("Starting transcription for %s", source_path)
    checkpoint()
    if cfg.preparation and cfg.preparation.ready:
        audio, stems, analysis = cfg.preparation.ready
        if Path(audio.path) != source_path:
            raise ValueError("Prepared audio belongs to a different recording")
    else:
        audio = import_audio(source_path, work_dir)
        checkpoint()
        stems = separate_audio(Path(audio.normalized_path), work_dir, run_demucs=cfg.run_demucs)
        checkpoint()
        analysis = analyze_song(Path(audio.normalized_path), cfg)
        if not stems.metadata.get("fallback_to_mix", False):
            from workers.audio_analysis.drum_guide import drum_attacks

            try:
                stems.metadata["drumAttacks"] = drum_attacks(Path(stems.drums))
            except JobCancelled:
                raise
            except (OSError, ValueError, RuntimeError, ImportError):
                stems.metadata["drumAttacks"] = []
        if cfg.preparation is not None:
            cfg.preparation.ready = (audio, stems, analysis)
    checkpoint()
    # When stems are just copies of the full mix (no Demucs), running both
    # melody AND bass transcription on the same audio creates duplicated
    # notes that merge into a cacophony.  Transcribe once instead.
    using_mix_copy = stems.metadata.get("fallback_to_mix", False)
    if using_mix_copy:
        melody = extract_melody(Path(audio.normalized_path), analysis, cfg)
        bass: list[BassNote] = []
        checkpoint()
        chords = detect_harmony(Path(stems.other), analysis, melody, bass, cfg)
    else:
        melody = extract_melody(Path(stems.vocals), analysis, cfg)
        stems.metadata["leadSource"] = "vocals"
        checkpoint()
        if not melody and Path(stems.other) != Path(stems.vocals):
            melody = extract_melody(Path(stems.other), analysis, cfg)
            stems.metadata["leadSource"] = "other"
            checkpoint()
        bass = extract_bass(Path(stems.bass), analysis, cfg)
        checkpoint()
        chords = detect_harmony(Path(stems.other), analysis, melody, bass, cfg)
    checkpoint()

    song_ir = SongIR(
        title=source_path.stem,
        tempo=analysis.bpm,
        key=analysis.key,
        time_signature=analysis.time_signature,
        duration=audio.duration,
        melody=melody,
        bass=bass,
        chords=chords,
        sections=analysis.sections,
        beat_grid=analysis.beat_grid,
        downbeats=analysis.downbeats,
        metadata={
            "source": asdict(audio),
            "stems": asdict(stems),
            "pipeline": "audio_to_song_ir_v1",
            "backend": cfg.backend,
            "demucs": {
                "requested": cfg.run_demucs,
                "fallback_to_mix": stems.metadata.get("fallback_to_mix", False),
                "backend": stems.metadata.get("backend"),
                "leadSource": stems.metadata.get("leadSource", "mix"),
                "drumAttacks": stems.metadata.get("drumAttacks", []),
                "chordCount": len(chords),
            },
        },
    )
    song_ir = cleanup_song_ir(song_ir, cfg)
    checkpoint()

    midi_file = output_dir / f"{source_path.stem}.transcribed.mid"
    song_ir_file = output_dir / f"{source_path.stem}.song-ir.json"
    json_file = output_dir / f"{source_path.stem}.transcription.json"
    export_midi(song_ir, midi_file)
    export_song_ir(song_ir, song_ir_file)
    export_json(
        {
            "song_ir": song_ir_to_dict(song_ir),
            "midi_file": str(midi_file),
            "tempo": song_ir.tempo,
            "key": song_ir.key,
            "chords": [asdict(chord) for chord in song_ir.chords],
        },
        json_file,
    )

    LOGGER.info("Finished transcription for %s", source_path)
    return TranscriptionResult(
        song_ir=song_ir,
        midi_file=str(midi_file),
        song_ir_file=str(song_ir_file),
        json_file=str(json_file),
        chords=song_ir.chords,
        tempo=song_ir.tempo,
        key=song_ir.key,
        metadata={"audio": asdict(audio), "stems": asdict(stems)},
    )


def import_audio(input_audio: str | Path, work_dir: str | Path) -> AudioMetadata:
    """Normalize input audio to mono WAV at 44.1 kHz and collect metadata."""

    path = Path(input_audio)
    workspace = Path(work_dir)
    workspace.mkdir(parents=True, exist_ok=True)
    normalized = workspace / "normalized.wav"
    environment = analyze_environment()

    if _needs_ffmpeg_normalize(path):
        if not environment["tools"]["ffmpeg"]["available"]:
            raise RuntimeError("ffmpeg is required to import MP3/FLAC/M4A or resample WAV to 44.1 kHz.")
        _run_ffmpeg_normalize(path, normalized)
    else:
        normalized = path

    duration, sample_rate, channels = _wav_info(normalized)
    bitrate = _probe_bitrate(path, environment)
    return AudioMetadata(
        path=str(path),
        normalized_path=str(normalized),
        duration=duration,
        sample_rate=sample_rate,
        bitrate=bitrate,
        channels=channels,
        mime_type=mimetypes.guess_type(path.name)[0] or "application/octet-stream",
        sha256=sha256_file(path),
    )


def separate_audio(input_audio: str | Path, work_dir: str | Path, run_demucs: bool = True) -> Stems:
    """Run HTDemucs separation and return normalized stem paths.

    If separation is disabled or unavailable, the normalized mix is used as a
    conservative fallback for vocals/bass/other so the rest of the pipeline can
    still create a reviewable SongIR draft.
    """

    source = Path(input_audio)
    workspace = Path(work_dir)
    stems_dir = workspace / "stems"
    stems_dir.mkdir(parents=True, exist_ok=True)
    metadata: dict[str, Any] = {"backend": "htdemucs", "fallback_to_mix": False}
    found: dict[str, Path] = {}

    if run_demucs:
        try:
            found = run_demucs_separation(source, workspace)
            checkpoint()
        except JobCancelled:
            raise
        except Exception as exc:  # pragma: no cover - depends on local ML stack
            checkpoint()
            if isinstance(exc, OSError) and exc.errno in (28, 69, 122):
                raise
            LOGGER.warning("Demucs separation failed; falling back to mix: %s", exc)
            metadata["error"] = str(exc)
    else:
        metadata["backend"] = "mix_fallback"

    # Consumers read these files. Four byte-for-byte copies of the entire
    # recording would serve no purpose when no separation ran.
    if not found:
        metadata["fallback_to_mix"] = True
        return Stems(str(source), str(source), str(source), str(source), metadata)

    stem_paths: dict[str, Path] = {}
    for name in ("vocals", "bass", "drums", "other"):
        stem_paths[name] = found.get(name, stems_dir / f"{name}.wav")
        if not stem_paths[name].exists():
            _copy_wav(source, stem_paths[name])
            metadata["fallback_to_mix"] = True

    return Stems(
        vocals=str(stem_paths["vocals"]),
        bass=str(stem_paths["bass"]),
        drums=str(stem_paths["drums"]),
        other=str(stem_paths["other"]),
        metadata=metadata,
    )


def analyze_song(input_audio: str | Path, config: TranscriptionConfig | None = None) -> SongAnalysis:
    """Detect tempo, beat grid, downbeats, key, and coarse sections."""

    cfg = config or TranscriptionConfig()
    samples, sample_rate = read_wav_mono(Path(input_audio))
    duration = len(samples) / sample_rate if sample_rate else 0.0
    backend = resolve_backend("librosa" if _module_available("librosa") else "autocorr")
    bpm, tempo_meta = backend.estimate_tempo(samples, sample_rate, cfg.bpm_hint)
    if cfg.bpm_hint:
        bpm = float(cfg.bpm_hint)
    bpm = _reasonable_bpm(bpm)
    beat_seconds = 60.0 / bpm
    beat_grid = [round(i * beat_seconds, 6) for i in range(max(1, int(math.ceil(duration / beat_seconds)) + 1))]
    time_signature = DEFAULT_TIME_SIGNATURE
    beats_per_bar = _beats_per_bar(time_signature)
    downbeats = [beat_grid[i] for i in range(0, len(beat_grid), beats_per_bar)]
    key = _estimate_key(samples, sample_rate)
    sections = _estimate_sections(duration, bpm, beats_per_bar)
    return SongAnalysis(
        bpm=round(bpm, 3),
        key=key,
        time_signature=time_signature,
        beat_grid=beat_grid,
        downbeats=downbeats,
        sections=sections,
        confidence=float(tempo_meta.get("confidence", 0.45)),
    )


def extract_melody(
    vocal_stem: str | Path,
    analysis: SongAnalysis,
    config: TranscriptionConfig | None = None,
) -> list[MelodyNote]:
    """Extract and clean a monophonic melody line from a vocal stem."""

    cfg = config or TranscriptionConfig()
    events = _backend_notes(Path(vocal_stem), analysis.bpm, cfg.backend, "melody", cfg.max_melody_notes)
    notes = [
        MelodyNote(
            pitch=int(event["pitch"]),
            start=_beats_to_seconds(float(event["startBeat"]), analysis.bpm),
            end=_beats_to_seconds(float(event["startBeat"] + event["durationBeats"]), analysis.bpm),
            confidence=float(event.get("confidence", 0.45)),
            velocity=_event_velocity(event, float(event.get("confidence", 0.45)), 66, 110),
        )
        for event in events
    ]
    return cleanup_notes(notes, analysis.bpm, cfg)


def extract_bass(
    bass_stem: str | Path,
    analysis: SongAnalysis,
    config: TranscriptionConfig | None = None,
) -> list[BassNote]:
    """Extract a simplified bass/root line."""

    cfg = config or TranscriptionConfig()
    events = _backend_notes(Path(bass_stem), analysis.bpm, cfg.backend, "bass", cfg.max_bass_notes)
    notes = [
        BassNote(
            pitch=_normalize_bass_pitch(int(event["pitch"])),
            start=_beats_to_seconds(float(event["startBeat"]), analysis.bpm),
            end=_beats_to_seconds(float(event["startBeat"] + event["durationBeats"]), analysis.bpm),
            confidence=float(event.get("confidence", 0.45)),
            velocity=_event_velocity(event, float(event.get("confidence", 0.45)), 52, 100),
        )
        for event in events
    ]
    return cleanup_notes(notes, analysis.bpm, cfg)


def detect_harmony(
    accompaniment_stem: str | Path,
    analysis: SongAnalysis,
    melody: list[MelodyNote],
    bass: list[BassNote],
    config: TranscriptionConfig | None = None,
) -> list[Chord]:
    """Detect a simplified chord progression from accompaniment/melody/bass."""

    cfg = config or TranscriptionConfig()
    samples, sample_rate = read_wav_mono(Path(accompaniment_stem))
    backend = resolve_backend(cfg.backend)
    melody_events = [_note_to_backend_event(note, analysis.bpm) for note in melody]
    bass_events = [_note_to_backend_event(note, analysis.bpm) for note in bass]
    raw = backend.recognize_chords(melody_events, bass_events, samples, sample_rate, analysis.bpm)
    chords = [_backend_chord_to_ir(chord, analysis.bpm, cfg.chord_window_beats) for chord in raw]
    if not chords and (melody or bass):
        chords = _fallback_chords_from_notes(melody, bass, analysis, cfg)
    return merge_adjacent_chords(chords)


def cleanup_song_ir(song_ir: SongIR, config: TranscriptionConfig | None = None) -> SongIR:
    """Apply automatic note and harmony cleanup to the canonical IR."""

    cfg = config or TranscriptionConfig()
    song_ir.melody = cleanup_notes(song_ir.melody, song_ir.tempo, cfg)
    song_ir.bass = cleanup_notes(song_ir.bass, song_ir.tempo, cfg)
    song_ir.chords = merge_adjacent_chords(
        [chord for chord in song_ir.chords if chord.end - chord.start >= cfg.min_note_seconds]
    )
    return song_ir


def cleanup_notes(
    notes: list[MelodyNote] | list[BassNote],
    bpm: float,
    config: TranscriptionConfig | None = None,
) -> Any:
    """Remove ghost notes, duplicates, slides, octave errors, and fragments."""

    cfg = config or TranscriptionConfig()
    if not notes:
        return []
    quantized = []
    for note in sorted(notes, key=lambda item: (item.start, item.pitch)):
        if note.end - note.start < cfg.min_note_seconds:
            continue
        start = _quantize_seconds(note.start, bpm, cfg.quantize_grid)
        end = max(start + cfg.min_note_seconds, _quantize_seconds(note.end, bpm, cfg.quantize_grid))
        note.pitch = _fix_octave_error(note.pitch)
        if isinstance(note, BassNote):
            note.pitch = _normalize_bass_pitch(note.pitch)
        note.start = start
        note.end = end
        quantized.append(note)

    deduped: list[Any] = []
    for note in quantized:
        duplicate = next(
            (
                existing
                for existing in deduped
                if existing.pitch == note.pitch and abs(existing.start - note.start) < 0.025
            ),
            None,
        )
        if duplicate:
            duplicate.end = max(duplicate.end, note.end)
            duplicate.confidence = max(duplicate.confidence, note.confidence)
            duplicate.velocity = max(duplicate.velocity, note.velocity)
        else:
            deduped.append(note)

    merged: list[Any] = []
    for note in deduped:
        if merged and merged[-1].pitch == note.pitch and 0 <= note.start - merged[-1].end <= cfg.merge_gap_seconds:
            merged[-1].end = max(merged[-1].end, note.end)
            merged[-1].confidence = max(merged[-1].confidence, note.confidence)
            continue
        # A short attack after a rest is a distinct note, even on the same key.
        if (
            merged
            and abs(merged[-1].pitch - note.pitch) == 1
            and note.end - note.start < 0.16
            and 0 <= note.start - merged[-1].end <= cfg.merge_gap_seconds
        ):
            merged[-1].end = max(merged[-1].end, note.end)
            merged[-1].confidence = max(merged[-1].confidence, note.confidence * 0.95)
            continue
        merged.append(note)
    return merged


def export_midi(song_ir: SongIR, output_path: str | Path) -> str:
    """Export SongIR to a multi-track MIDI file."""

    output = Path(output_path)
    output.parent.mkdir(parents=True, exist_ok=True)
    try:
        _export_midi_with_mido(song_ir, output)
    except Exception as exc:
        LOGGER.debug("mido MIDI export unavailable, using stdlib writer: %s", exc)
        _export_midi_stdlib(song_ir, output)
    return str(output)


def export_song_ir(song_ir: SongIR, output_path: str | Path) -> str:
    output = Path(output_path)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(song_ir_to_dict(song_ir), indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return str(output)


def export_json(payload: dict[str, Any], output_path: str | Path) -> str:
    output = Path(output_path)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    return str(output)


def song_ir_to_dict(song_ir: SongIR) -> dict[str, Any]:
    return asdict(song_ir)


def _backend_notes(path: Path, bpm: float, backend_name: str, role: str, limit: int) -> list[dict[str, Any]]:
    samples, sample_rate = read_wav_mono(path)
    backend = resolve_backend(backend_name)
    # The piano models already hear both registers. The bass method is a
    # deliberate no-op on a mix. Here we have an isolated stem instead.
    if role == "bass" and not isinstance(backend, PianoTranscriptionBackend):
        events = backend.transcribe_bass(samples, sample_rate, bpm)
    else:
        events = backend.transcribe_melody(samples, sample_rate, bpm)
    if role == "bass":
        events = [event for event in events if 21 <= int(event["pitch"]) <= 60]
    return events[:limit]


def _backend_chord_to_ir(chord: dict[str, Any], bpm: float, default_duration_beats: float) -> Chord:
    quality = chord.get("quality", "maj")
    if quality == "dominant7":
        quality = "7"
    if quality not in SUPPORTED_CHORD_QUALITIES:
        quality = "maj" if quality in {"major", ""} else "min" if quality in {"minor"} else "maj"
    name = _format_chord_name(str(chord.get("root", "C")), quality)
    start_beat = float(chord.get("startBeat", chord.get("beat", 0.0)))
    duration = float(chord.get("durationBeats", chord.get("duration", default_duration_beats)))
    return Chord(
        name=name,
        start=_beats_to_seconds(start_beat, bpm),
        end=_beats_to_seconds(start_beat + duration, bpm),
        confidence=float(chord.get("confidence", 0.45)),
    )


def _fallback_chords_from_notes(
    melody: list[MelodyNote],
    bass: list[BassNote],
    analysis: SongAnalysis,
    config: TranscriptionConfig,
) -> list[Chord]:
    beat_seconds = 60 / analysis.bpm
    window = config.chord_window_beats * beat_seconds
    duration = max([0.0] + [n.end for n in melody] + [n.end for n in bass])
    chords: list[Chord] = []
    start = 0.0
    while start < duration:
        end = start + window
        local = [n for n in melody + bass if n.start < end and n.end > start]
        if local:
            root_note = max(
                [n for n in local if isinstance(n, BassNote)] or local,
                key=lambda note: note.end - note.start,
            )
            root_pc = root_note.pitch % 12
            pcs = {n.pitch % 12 for n in local}
            quality = "min" if (root_pc + 3) % 12 in pcs and (root_pc + 4) % 12 not in pcs else "maj"
            chords.append(Chord(_format_chord_name(PITCH_CLASS_NAMES[root_pc], quality), start, end, 0.38))
        start = end
    return chords


def merge_adjacent_chords(chords: list[Chord], max_gap: float = 0.05) -> list[Chord]:
    merged: list[Chord] = []
    for chord in sorted(chords, key=lambda item: item.start):
        if merged and merged[-1].name == chord.name and chord.start - merged[-1].end <= max_gap:
            merged[-1].end = max(merged[-1].end, chord.end)
            merged[-1].confidence = max(merged[-1].confidence, chord.confidence)
        else:
            merged.append(chord)
    return merged


def _note_to_backend_event(note: MelodyNote | BassNote, bpm: float) -> dict[str, Any]:
    start_beat = _seconds_to_beats(note.start, bpm)
    duration_beats = max(0.125, _seconds_to_beats(note.end - note.start, bpm))
    return {
        "pitch": note.pitch,
        "startBeat": start_beat,
        "durationBeats": duration_beats,
        "confidence": note.confidence,
        "source": "song_ir",
    }


def _needs_ffmpeg_normalize(path: Path) -> bool:
    if path.suffix.lower() != ".wav":
        return True
    try:
        info = read_wav_info(path)
    except (wave.Error, EOFError):
        return True
    return (
        info.sample_rate != TARGET_SAMPLE_RATE or info.channels != 1 or info.sample_width not in SUPPORTED_SAMPLE_WIDTHS
    )


def _run_ffmpeg_normalize(input_path: Path, output_path: Path) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    run_managed(
        [
            "ffmpeg",
            "-y",
            "-i",
            str(input_path),
            "-ac",
            "1",
            "-ar",
            str(TARGET_SAMPLE_RATE),
            str(output_path),
        ],
        timeout=FFMPEG_NORMALIZE_TIMEOUT_SECONDS,
    )


def _wav_info(path: Path) -> tuple[float, int, int]:
    with wave.open(str(path), "rb") as wav:
        frames = wav.getnframes()
        sample_rate = wav.getframerate()
        channels = wav.getnchannels()
    return frames / sample_rate if sample_rate else 0.0, sample_rate, channels


def _probe_bitrate(path: Path, environment: dict[str, Any]) -> int | None:
    if not environment["tools"]["ffprobe"]["available"]:
        return None
    try:
        result = run_managed(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=bit_rate",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(path),
            ],
            timeout=60,
        )
        value = result.stdout.strip()
        return int(value) if value.isdigit() else None
    except JobCancelled:
        raise
    except Exception:
        return None


def _copy_wav(source: Path, target: Path) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    if source.resolve() != target.resolve():
        shutil.copyfile(source, target)


def _reasonable_bpm(value: float) -> float:
    bpm = float(value or 120.0)
    while bpm < 55:
        bpm *= 2
    while bpm > 180:
        bpm /= 2
    return max(55.0, min(180.0, bpm))


def _estimate_key(samples, sample_rate: int) -> str:
    if len(samples) == 0:
        return "C major"
    if _module_available("librosa") and _module_available("numpy"):
        try:
            import librosa
            import numpy as np

            audio = np.asarray(samples, dtype=np.float32)
            chroma = librosa.feature.chroma_cqt(y=audio, sr=sample_rate)
            vector = chroma.mean(axis=1)
            return _key_from_chroma([float(x) for x in vector])
        except Exception as exc:
            LOGGER.debug("librosa key detection failed: %s", exc)
    pitch = _dominant_pitch_class_autocorr(samples, sample_rate)
    return f"{PITCH_CLASS_NAMES[pitch]} major"


def _key_from_chroma(chroma: list[float]) -> str:
    major = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
    minor = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]
    best_name = "C major"
    best_score = -1e9
    for root in range(12):
        for mode, profile in (("major", major), ("minor", minor)):
            score = sum(chroma[(root + i) % 12] * profile[i] for i in range(12))
            if score > best_score:
                best_score = score
                best_name = f"{PITCH_CLASS_NAMES[root]} {mode}"
    return best_name


def _dominant_pitch_class_autocorr(samples, sample_rate: int) -> int:
    if len(samples) == 0:
        return 0
    frame = 4096
    hop = 2048
    audio = _as_float_array(samples)
    counts: dict[int, float] = {}
    for start in range(0, max(0, audio.size - frame), hop):
        chunk = audio[start : start + frame]
        freq = _estimate_frequency(chunk, sample_rate, 55, 1760)
        if freq:
            midi = round(69 + 12 * math.log2(freq / 440))
            counts[midi % 12] = counts.get(midi % 12, 0.0) + float(chunk @ chunk)
    return max(counts, key=counts.get) if counts else 0


def _as_float_array(samples) -> np.ndarray:
    """Audio as a contiguous float64 array, without copying when possible."""
    return np.ascontiguousarray(samples, dtype=np.float64)


def _estimate_frequency(samples, sample_rate: int, min_freq: float, max_freq: float) -> float | None:
    """Dominant frequency by autocorrelation (D6: vectorised, float arrays).

    The lag search and the acceptance threshold are unchanged; each lag's sum
    is a dot product instead of a Python loop over samples.
    """
    if len(samples) == 0:
        return None
    centered = _as_float_array(samples)
    centered = centered - centered.mean()
    energy = float(centered @ centered)
    if energy <= 1e-9:
        return None
    min_lag = max(1, int(sample_rate / max_freq))
    max_lag = min(centered.size - 1, int(sample_rate / min_freq))
    best_lag = 0
    best_score = 0.0
    for lag in range(min_lag, max_lag):
        score = float(centered[: centered.size - lag] @ centered[lag:]) / energy
        if score > best_score:
            best_score = score
            best_lag = lag
    return sample_rate / best_lag if best_lag and best_score > 0.25 else None


def _estimate_sections(duration: float, bpm: float, beats_per_bar: int) -> list[Section]:
    if duration <= 0:
        return []
    bar_seconds = 60 / bpm * beats_per_bar
    phrase_seconds = max(bar_seconds * 8, 8.0)
    labels = ["intro", "verse", "chorus", "bridge", "outro"]
    sections: list[Section] = []
    start = 0.0
    index = 0
    while start < duration:
        end = min(duration, start + phrase_seconds)
        label = labels[min(index, len(labels) - 1)] if index < 2 else labels[1 + (index % 2)]
        if end == duration and duration - start < phrase_seconds * 0.75:
            label = "outro" if sections else label
        sections.append(Section(label=label, start=round(start, 3), end=round(end, 3), confidence=0.35))
        start = end
        index += 1
    return sections


def _beats_per_bar(time_signature: str) -> int:
    try:
        return int(time_signature.split("/", 1)[0])
    except Exception:
        return 4


def _beats_to_seconds(beats: float, bpm: float) -> float:
    return beats * 60 / bpm


def _seconds_to_beats(seconds: float, bpm: float) -> float:
    return seconds * bpm / 60


def _quantize_seconds(seconds: float, bpm: float, beat_grid: float) -> float:
    beat = _seconds_to_beats(seconds, bpm)
    return round(round(beat / beat_grid) * beat_grid * 60 / bpm, 6)


def _confidence_to_velocity(confidence: float, low: int, high: int) -> int:
    return max(1, min(127, round(low + (high - low) * max(0.0, min(1.0, confidence)))))


def _event_velocity(event: dict[str, Any], confidence: float, low: int, high: int) -> int:
    velocity = event.get("velocity")
    if isinstance(velocity, (int, float)):
        return max(1, min(127, round(velocity)))
    return _confidence_to_velocity(confidence, low, high)


def _normalize_bass_pitch(pitch: int) -> int:
    value = pitch
    while value < 36:
        value += 12
    while value > 60:
        value -= 12
    return value


def _fix_octave_error(pitch: int) -> int:
    value = pitch
    while value < 21:
        value += 12
    while value > 108:
        value -= 12
    return value


def _format_chord_name(root: str, quality: str) -> str:
    suffix = {
        "maj": "",
        "min": "m",
        "7": "7",
        "maj7": "maj7",
        "min7": "m7",
        "sus2": "sus2",
        "sus4": "sus4",
    }.get(quality, "")
    return f"{root}{suffix}"


def _chord_pitches(chord: Chord) -> list[int]:
    root_name = chord.name.rstrip("m").replace("maj7", "").replace("sus2", "").replace("sus4", "").replace("7", "")
    if root_name not in PITCH_CLASS_NAMES:
        root_name = chord.name[:2] if len(chord.name) > 1 and chord.name[1] == "#" else chord.name[:1]
    root_pc = PITCH_CLASS_NAMES.index(root_name) if root_name in PITCH_CLASS_NAMES else 0
    quality = _quality_from_chord_name(chord.name)
    intervals = {
        "maj": [0, 4, 7],
        "min": [0, 3, 7],
        "7": [0, 4, 7, 10],
        "maj7": [0, 4, 7, 11],
        "min7": [0, 3, 7, 10],
        "sus2": [0, 2, 7],
        "sus4": [0, 5, 7],
    }[quality]
    return [60 + ((root_pc + interval) % 12) for interval in intervals]


def _quality_from_chord_name(name: str) -> str:
    if name.endswith("maj7"):
        return "maj7"
    if name.endswith("m7"):
        return "min7"
    if name.endswith("sus2"):
        return "sus2"
    if name.endswith("sus4"):
        return "sus4"
    if name.endswith("7"):
        return "7"
    if name.endswith("m") and not name.endswith("dim"):
        return "min"
    return "maj"


def _module_available(name: str) -> bool:
    try:
        __import__(name)
        return True
    except Exception:
        return False


def _export_midi_with_mido(song_ir: SongIR, output: Path) -> None:
    import mido

    ticks_per_beat = 480
    mid = mido.MidiFile(type=1, ticks_per_beat=ticks_per_beat)
    metadata = mido.MidiTrack()
    mid.tracks.append(metadata)
    metadata.append(mido.MetaMessage("track_name", name="Metadata", time=0))
    metadata.append(mido.MetaMessage("set_tempo", tempo=mido.bpm2tempo(song_ir.tempo), time=0))
    numerator, denominator = _parse_time_signature(song_ir.time_signature)
    metadata.append(mido.MetaMessage("time_signature", numerator=numerator, denominator=denominator, time=0))
    metadata.append(mido.MetaMessage("text", text=f"key={song_ir.key}", time=0))
    metadata.append(mido.MetaMessage("text", text=f"title={song_ir.title}", time=0))
    _append_note_track(mid, "Melody", song_ir.melody, song_ir.tempo, ticks_per_beat, channel=0)
    _append_note_track(mid, "Bass", song_ir.bass, song_ir.tempo, ticks_per_beat, channel=1)
    if song_ir.metadata.get("pedal"):
        track = mido.MidiTrack()
        mid.tracks.append(track)
        track.append(mido.MetaMessage("track_name", name="Sustain", time=0))
        _write_delta_events(
            track,
            [
                (
                    round(event["beat"] * ticks_per_beat),
                    1,
                    mido.Message("control_change", channel=channel, control=64, value=event["value"]),
                )
                for event in song_ir.metadata["pedal"]
                for channel in (0, 1)
            ],
        )
    _append_chord_track(mid, song_ir, ticks_per_beat)
    mid.save(output)


def _append_note_track(
    midi_file: Any,
    name: str,
    notes: Iterable[MelodyNote | BassNote],
    bpm: float,
    ticks_per_beat: int,
    channel: int,
) -> None:
    import mido

    track = mido.MidiTrack()
    midi_file.tracks.append(track)
    track.append(mido.MetaMessage("track_name", name=name, time=0))
    events: list[tuple[int, int, Any]] = []
    for note in notes:
        start = round(_seconds_to_beats(note.start, bpm) * ticks_per_beat)
        end = max(start + 1, round(_seconds_to_beats(note.end, bpm) * ticks_per_beat))
        events.append(
            (start, 1, mido.Message("note_on", note=note.pitch, velocity=note.velocity, channel=channel, time=0))
        )
        events.append((end, 0, mido.Message("note_off", note=note.pitch, velocity=0, channel=channel, time=0)))
    _write_delta_events(track, events)


def _append_chord_track(midi_file: Any, song_ir: SongIR, ticks_per_beat: int) -> None:
    import mido

    track = mido.MidiTrack()
    midi_file.tracks.append(track)
    track.append(mido.MetaMessage("track_name", name="Chord Guide", time=0))
    events: list[tuple[int, int, Any]] = []
    for chord in song_ir.chords:
        start = round(_seconds_to_beats(chord.start, song_ir.tempo) * ticks_per_beat)
        events.append((start, 2, mido.MetaMessage("text", text=chord.name, time=0)))
    _write_delta_events(track, events)


def _write_delta_events(track: Any, events: list[tuple[int, int, Any]]) -> None:
    last = 0
    for tick, _, message in sorted(events, key=lambda item: (item[0], item[1])):
        message.time = max(0, tick - last)
        track.append(message)
        last = tick


def _export_midi_stdlib(song_ir: SongIR, output: Path) -> None:
    ticks_per_beat = 480
    tracks = [
        _stdlib_metadata_track(song_ir),
        _stdlib_note_track("Melody", song_ir.melody, song_ir.tempo, ticks_per_beat, 0),
        _stdlib_note_track("Bass", song_ir.bass, song_ir.tempo, ticks_per_beat, 1),
        _stdlib_chord_track(song_ir, ticks_per_beat),
    ]
    if song_ir.metadata.get("pedal"):
        tracks.insert(
            -1,
            _stdlib_events_to_track(
                [
                    (round(event["beat"] * ticks_per_beat), 1, bytes([0xB0 | channel, 64, event["value"]]))
                    for event in song_ir.metadata["pedal"]
                    for channel in (0, 1)
                ]
            ),
        )
    header = b"MThd" + struct.pack(">IHHH", 6, 1, len(tracks), ticks_per_beat)
    payload = header + b"".join(_midi_track(chunk) for chunk in tracks)
    output.write_bytes(payload)


def _stdlib_metadata_track(song_ir: SongIR) -> bytes:
    numerator, denominator = _parse_time_signature(song_ir.time_signature)
    tempo = round(60_000_000 / song_ir.tempo)
    data = bytearray()
    data += _meta_text(0x03, "Metadata")
    data += _meta_tempo(tempo)
    data += _meta_time_signature(numerator, denominator)
    data += _meta_text(0x01, f"title={song_ir.title}")
    data += _meta_text(0x01, f"key={song_ir.key}")
    data += b"\x00\xff\x2f\x00"
    return bytes(data)


def _stdlib_note_track(
    name: str,
    notes: Iterable[MelodyNote | BassNote],
    bpm: float,
    ticks_per_beat: int,
    channel: int,
) -> bytes:
    events: list[tuple[int, int, bytes]] = [(0, 2, _meta_text(0x03, name, include_delta=False))]
    for note in notes:
        start = round(_seconds_to_beats(note.start, bpm) * ticks_per_beat)
        end = max(start + 1, round(_seconds_to_beats(note.end, bpm) * ticks_per_beat))
        events.append((start, 1, bytes([0x90 | channel, note.pitch, note.velocity])))
        events.append((end, 0, bytes([0x80 | channel, note.pitch, 0])))
    return _stdlib_events_to_track(events)


def _stdlib_chord_track(song_ir: SongIR, ticks_per_beat: int) -> bytes:
    events: list[tuple[int, int, bytes]] = [(0, 2, _meta_text(0x03, "Chord Guide", include_delta=False))]
    for chord in song_ir.chords:
        start = round(_seconds_to_beats(chord.start, song_ir.tempo) * ticks_per_beat)
        events.append((start, 2, _meta_text(0x01, chord.name, include_delta=False)))
    return _stdlib_events_to_track(events)


def _stdlib_events_to_track(events: list[tuple[int, int, bytes]]) -> bytes:
    data = bytearray()
    last = 0
    for tick, _, payload in sorted(events, key=lambda item: (item[0], item[1])):
        data += _varlen(max(0, tick - last))
        data += payload
        last = tick
    data += b"\x00\xff\x2f\x00"
    return bytes(data)


def _midi_track(data: bytes) -> bytes:
    return b"MTrk" + struct.pack(">I", len(data)) + data


def _meta_text(kind: int, text: str, include_delta: bool = True) -> bytes:
    encoded = text.encode("utf-8")
    payload = bytes([0xFF, kind]) + _varlen(len(encoded)) + encoded
    return (b"\x00" if include_delta else b"") + payload


def _meta_tempo(microseconds_per_beat: int) -> bytes:
    return b"\x00\xff\x51\x03" + microseconds_per_beat.to_bytes(3, "big")


def _meta_time_signature(numerator: int, denominator: int) -> bytes:
    power = int(math.log2(denominator)) if denominator > 0 else 2
    return bytes([0x00, 0xFF, 0x58, 0x04, numerator, power, 24, 8])


def _varlen(value: int) -> bytes:
    buffer = value & 0x7F
    value >>= 7
    while value:
        buffer <<= 8
        buffer |= (value & 0x7F) | 0x80
        value >>= 7
    out = bytearray()
    while True:
        out.append(buffer & 0xFF)
        if buffer & 0x80:
            buffer >>= 8
        else:
            break
    return bytes(out)


def _parse_time_signature(value: str) -> tuple[int, int]:
    try:
        numerator, denominator = value.split("/", 1)
        return int(numerator), int(denominator)
    except Exception:
        return 4, 4
