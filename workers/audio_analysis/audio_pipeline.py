#!/usr/bin/env python3
"""Audio analysis pipeline for the Piano Beginner Arranger.

Creates a stable job contract and fills it with transcription results from
pluggable backends (autocorrelation, librosa, Basic Pitch, Demucs stems).
"""

from __future__ import annotations

import logging
import os
import sys
import warnings

# Suppress noisy third-party warnings before any library imports
os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")
logging.getLogger("root").setLevel(logging.ERROR)
warnings.filterwarnings("ignore", message=".*pkg_resources.*deprecated.*")
warnings.filterwarnings("ignore", message=".*has not been tested with coremltools.*")
warnings.filterwarnings("ignore", message=".*tflite-runtime.*")

import argparse  # noqa: E402
import hashlib  # noqa: E402
import json  # noqa: E402
import mimetypes  # noqa: E402
import shutil  # noqa: E402
import wave  # noqa: E402
from dataclasses import asdict, dataclass  # noqa: E402
from datetime import UTC, datetime  # noqa: E402
from pathlib import Path  # noqa: E402
from typing import Any  # noqa: E402

import numpy as np  # noqa: E402

from workers.audio_analysis.audio_io import read_wav_mono_float32  # noqa: E402
from workers.audio_analysis.managed_process import (  # noqa: E402
    CancelCheck,
    cancellation_scope,
    checkpoint,
    run_managed,
)
from workers.audio_analysis.resource_budget import record_job_cost  # noqa: E402
from workers.audio_analysis.resource_metrics import measure  # noqa: E402
from workers.audio_analysis.transcription_backends import (  # noqa: E402
    DemucsStemsBackend,
    list_available_backends,
    resolve_backend,
)

SUPPORTED_SUFFIXES = {".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg"}
DEMUCS_CLI_TIMEOUT_SECONDS = float(os.getenv("DEMUCS_CLI_TIMEOUT_SECONDS", "1200"))
FFMPEG_TIMEOUT_SECONDS = float(os.getenv("FFMPEG_TIMEOUT_SECONDS", "300"))
# Frames between cancellation checkpoints in pure-Python sample loops.
CHECKPOINT_FRAMES = 1 << 16


@dataclass
class PipelineStage:
    id: str
    name: str
    status: str
    output: dict[str, Any]
    notes: list[str]


@dataclass
class AudioJob:
    version: int
    status: str
    createdAt: str
    source: dict[str, Any]
    environment: dict[str, Any]
    artifacts: dict[str, Any]
    stages: list[PipelineStage]
    symbolicDraft: dict[str, Any]


def create_audio_job(
    input_path: Path,
    mock_transcription: bool = False,
    run_demucs: bool = False,
    work_dir: Path | None = None,
    real_transcription: bool = False,
    bpm: float | None = None,
    backend: str = "auto",
    cancel_check: CancelCheck | None = None,
) -> AudioJob:
    """Build an analysis job; *cancel_check* enables cooperative cancellation."""
    if cancel_check is None:
        return _create_audio_job(input_path, mock_transcription, run_demucs, work_dir, real_transcription, bpm, backend)
    with cancellation_scope(cancel_check):
        return _create_audio_job(input_path, mock_transcription, run_demucs, work_dir, real_transcription, bpm, backend)


def _create_audio_job(
    input_path: Path,
    mock_transcription: bool,
    run_demucs: bool,
    work_dir: Path | None,
    real_transcription: bool,
    bpm: float | None,
    backend: str,
) -> AudioJob:
    checkpoint()
    if not input_path.exists():
        raise FileNotFoundError(f"Audio file not found: {input_path}")
    if input_path.suffix.lower() not in SUPPORTED_SUFFIXES:
        supported = ", ".join(sorted(SUPPORTED_SUFFIXES))
        raise ValueError(f"Unsupported audio format '{input_path.suffix}'. Supported: {supported}")

    file_hash = sha256_file(input_path)
    job_id = f"audio-{file_hash[:12]}"
    mime_type = mimetypes.guess_type(input_path.name)[0] or "application/octet-stream"
    workspace = work_dir or input_path.parent / f"{input_path.stem}.audio-work"
    source = {
        "path": str(input_path),
        "fileName": input_path.name,
        "mimeType": mime_type,
        "sizeBytes": input_path.stat().st_size,
        "sha256": file_hash,
    }
    environment = analyze_environment()
    artifacts = build_artifact_manifest(workspace, job_id)

    stages = [
        PipelineStage(
            id="normalize_audio",
            name="Normalize audio",
            status="ready" if environment["tools"]["ffmpeg"]["available"] else "missing_dependency",
            output={
                "target": "wav 44.1kHz stereo",
                "artifact": artifacts["normalizedAudio"],
                "backend": "ffmpeg",
            },
            notes=dependency_notes("ffmpeg", environment),
        ),
        PipelineStage(
            id="source_separation",
            name="Demucs source separation",
            status=demucs_stage_status(environment, run_demucs),
            output={
                "stems": artifacts["stems"],
                "backend": "demucs",
                "command": build_demucs_command(input_path, workspace),
            },
            notes=demucs_notes(environment, run_demucs),
        ),
        PipelineStage(
            id="melody_extraction",
            name="Vocal melody extraction",
            status="ready_to_run" if real_transcription else "needs_models",
            output={"trackRole": "melody", "events": []},
            notes=["Use vocals stem when available, otherwise use a simple full-mix monophonic pitch tracker."],
        ),
        PipelineStage(
            id="bass_extraction",
            name="Bass note extraction",
            status="ready_to_run" if real_transcription else "needs_models",
            output={"trackRole": "bass", "events": []},
            notes=["Use bass stem when available, otherwise use a simple full-mix low-register pitch tracker."],
        ),
        PipelineStage(
            id="chord_recognition",
            name="Harmony / chord recognition",
            status="ready_to_run" if real_transcription else "needs_models",
            output={"chords": []},
            notes=["Infer coarse bar-level chords from detected bass and melody notes."],
        ),
        PipelineStage(
            id="symbolic_draft",
            name="Music representation draft",
            status="blocked_until_models",
            output={"song": symbolic_draft(input_path.stem, file_hash)},
            notes=["The web app can consume this shape once real events are present."],
        ),
    ]

    if run_demucs and environment["tools"]["demucs"]["available"]:
        checkpoint()
        stem_paths = run_demucs_separation(input_path, workspace)
        checkpoint()
        for stage in stages:
            if stage.id == "source_separation":
                stage.status = "complete"
                stage.notes = ["Demucs command completed. Downstream transcription models are still required."]
        # Update artifacts with actual stem paths
        for stem_name, stem_path in stem_paths.items():
            artifacts["stems"][stem_name] = str(stem_path)

    job = AudioJob(
        version=1,
        status="needs_models",
        createdAt=datetime.now(UTC).isoformat(),
        source=source,
        environment=environment,
        artifacts=artifacts,
        stages=stages,
        symbolicDraft=symbolic_draft(input_path.stem, file_hash),
    )
    if real_transcription:
        checkpoint()
        apply_real_transcription(job, input_path, workspace, bpm, backend)
    if mock_transcription:
        apply_mock_transcription(job)
    return job


def analyze_environment() -> dict[str, Any]:
    env: dict[str, Any] = {
        "tools": {
            "ffmpeg": tool_info("ffmpeg"),
            "ffprobe": tool_info("ffprobe"),
            "demucs": tool_info("demucs"),
        },
    }
    # Include backend availability for the UI
    env["availableBackends"] = list_available_backends()
    return env


def tool_info(name: str) -> dict[str, Any]:
    path = shutil.which(name)
    return {
        "available": path is not None,
        "path": path,
    }


def build_artifact_manifest(workspace: Path, job_id: str) -> dict[str, Any]:
    stems_dir = workspace / "stems"
    return {
        "jobId": job_id,
        "workspace": str(workspace),
        "normalizedAudio": str(workspace / "normalized.wav"),
        "stems": {
            "vocals": str(stems_dir / "vocals.wav"),
            "bass": str(stems_dir / "bass.wav"),
            "drums": str(stems_dir / "drums.wav"),
            "other": str(stems_dir / "other.wav"),
        },
        "draftMidi": str(workspace / "draft.mid"),
        "jobJson": str(workspace / "job.json"),
    }


def dependency_notes(tool_name: str, environment: dict[str, Any]) -> list[str]:
    tool = environment["tools"][tool_name]
    if tool["available"]:
        return [f"{tool_name} found at {tool['path']}."]
    return [f"{tool_name} is not installed or not on PATH."]


def demucs_stage_status(environment: dict[str, Any], run_demucs: bool) -> str:
    if not environment["tools"]["demucs"]["available"]:
        return "missing_dependency"
    return "ready_to_run" if run_demucs else "ready"


def demucs_notes(environment: dict[str, Any], run_demucs: bool) -> list[str]:
    if not environment["tools"]["demucs"]["available"]:
        return ["Demucs is not installed. Install it before running real source separation."]
    if run_demucs:
        return ["Demucs is available and will be executed for this job."]
    return ["Demucs is available. Re-run with --run-demucs to create stems."]


def build_demucs_command(input_path: Path, workspace: Path) -> list[str]:
    """CLI fallback command (used when Python API is unavailable)."""
    return [
        "demucs",
        "--out",
        str(workspace),
        str(input_path),
    ]


def run_demucs_separation(input_path: Path, workspace: Path) -> dict[str, Path]:
    """Run Demucs via Python API (preferred) or subprocess CLI fallback.

    Returns a mapping of stem name → file path.
    """
    workspace.mkdir(parents=True, exist_ok=True)
    checkpoint()
    if sys.platform == "darwin":
        # The named loader and CLI may contact a registry even with a warm cache.
        from workers.audio_analysis.local_stems import separate

        return separate(input_path, workspace)
    # The in-process model call cannot be interrupted; cancellation is
    # observed at the boundaries around it.
    stem_paths = _run_demucs_python_api(input_path, workspace)
    if stem_paths:
        return stem_paths
    # Fallback: managed CLI subprocess (terminated on cancellation/timeout).
    run_managed(build_demucs_command(input_path, workspace), timeout=DEMUCS_CLI_TIMEOUT_SECONDS)
    return _find_demucs_stems(workspace, input_path.stem)


def _run_demucs_python_api(input_path: Path, workspace: Path) -> dict[str, Path] | None:
    """Try running Demucs through its Python API (torch + pretrained model).

    Returns stem paths on success, None if the API is unavailable.
    """
    try:
        import torch
        from demucs import pretrained
    except ImportError:
        return None

    try:
        model = pretrained.get_model("htdemucs")
        device = "mps" if torch.backends.mps.is_available() else "cpu"
        return split_model(input_path, workspace, model, device)
    except OSError:
        raise
    except Exception:
        return None


def split_model(input_path: Path, workspace: Path, model: Any, device: str) -> dict[str, Path]:
    import torch
    import torchaudio
    from demucs.apply import apply_model

    model.to(device)

    # FFmpeg provides mono PCM. HTDemucs expects normalized stereo.
    # Use existing libsndfile for I/O even on torchaudio without torchcodec.
    import soundfile as sf

    samples, sr = sf.read(str(input_path), dtype="float32", always_2d=True)
    wav = torch.from_numpy(samples.T.copy())
    if sr != model.samplerate:
        wav = torchaudio.functional.resample(wav, sr, model.samplerate)
    if wav.shape[0] != model.audio_channels:
        wav = wav.mean(dim=0, keepdim=True).expand(model.audio_channels, -1)
    wav = wav.to(device)
    mono = wav.mean(dim=0)
    scale, offset = mono.std().clamp_min(1e-7), mono.mean()
    with torch.no_grad():
        sources = apply_model(model, ((wav - offset) / scale)[None], device=device, shifts=0, split=True, overlap=0.25)[
            0
        ]
        sources = sources * scale + offset
    stem_names = model.sources
    stem_paths: dict[str, Path] = {}
    stem_dir = workspace / "stems"
    stem_dir.mkdir(parents=True, exist_ok=True)
    for i, name in enumerate(stem_names):
        checkpoint()
        if i < sources.shape[0]:
            out_path = stem_dir / f"{name}.wav"
            sf.write(str(out_path), sources[i].cpu().numpy().T, model.samplerate, subtype="PCM_16")
            stem_paths[name] = out_path

    return stem_paths


def _find_demucs_stems(workspace: Path, song_name: str) -> dict[str, Path]:
    """Locate Demucs stems created by the CLI tool."""
    demucs_out = workspace / "htdemucs" / song_name
    stem_paths: dict[str, Path] = {}
    stem_map = {
        "vocals": "vocals.wav",
        "bass": "bass.wav",
        "drums": "drums.wav",
        "other": "other.wav",
    }
    search_dirs = [demucs_out, workspace]
    for stem_name, filename in stem_map.items():
        for search_dir in search_dirs:
            candidate = search_dir / filename
            if candidate.exists():
                stem_paths[stem_name] = candidate
                break
    return stem_paths


def apply_real_transcription(
    job: AudioJob, input_path: Path, workspace: Path, bpm: float | None, backend_name: str = "auto"
) -> None:
    """Transcribe audio using the selected backend and fill the job.

    Backends are resolved at runtime: ``auto`` picks the best available
    (Basic Pitch > librosa > autocorrelation).
    """
    workspace.mkdir(parents=True, exist_ok=True)
    normalized_path = Path(job.artifacts["normalizedAudio"])
    source_wav = normalize_audio(input_path, normalized_path, job.environment)
    samples, sample_rate = read_wav_mono(source_wav)
    if samples.size == 0:
        mark_real_transcription_failed(job, "No readable PCM samples were found.")
        return

    # Resolve backend and stems directory
    stems_dir = _find_stems_dir(job)
    backend = resolve_backend(backend_name, stems_dir)

    # Store backend info in environment for UI
    available_backends = list_available_backends()
    job.environment["transcriptionBackend"] = backend.name
    job.environment["availableBackends"] = available_backends

    # D6: every heavy stage is measured per backend — duration, RSS and RTF.
    # The numbers are recorded on the job, which is what a resource limit has
    # to be based on instead of a guess.
    audio_seconds = len(samples) / sample_rate if sample_rate else None
    device = backend_device(backend)
    stage_metrics: dict[str, dict[str, Any]] = {}

    def measured(label: str):
        return measure(label, backend=backend.name, device=device, audio_seconds=audio_seconds)

    # Tempo estimation
    checkpoint()
    with measured("tempo_estimation") as tempo_cost:
        estimated_bpm, tempo_meta = backend.estimate_tempo(samples, sample_rate, bpm)
    stage_metrics["tempo_estimation"] = tempo_cost.as_dict()
    if bpm is not None:
        estimated_bpm = float(bpm)
        tempo_meta = {"source": "user-provided", "confidence": 0.9}

    # Transcription
    checkpoint()
    with measured("melody_extraction") as melody_cost:
        melody = backend.transcribe_melody(samples, sample_rate, estimated_bpm, stems_dir)
    stage_metrics["melody_extraction"] = melody_cost.as_dict()
    checkpoint()
    with measured("bass_extraction") as bass_cost:
        bass = backend.transcribe_bass(samples, sample_rate, estimated_bpm, stems_dir)
    stage_metrics["bass_extraction"] = bass_cost.as_dict()
    checkpoint()
    with measured("chord_recognition") as chord_cost:
        # Use stem-aware chord recognition when Demucs ran
        if isinstance(backend, DemucsStemsBackend) and stems_dir:
            chords = backend.recognize_chords_from_stems(samples, sample_rate, estimated_bpm, stems_dir)
            if not chords:
                chords = backend.recognize_chords(melody, bass, samples, sample_rate, estimated_bpm)
        else:
            chords = backend.recognize_chords(melody, bass, samples, sample_rate, estimated_bpm)
    stage_metrics["chord_recognition"] = chord_cost.as_dict()

    job.environment["stageCost"] = stage_metrics
    job.environment["transcriptionDevice"] = device

    # D6: feed this job's heaviest stage back into admission control, so the
    # next job's cap is based on what backends actually cost on this box
    # instead of the flat JOB_MAX_PROCESSING guess.
    worst_peak = max(
        (cost.get("peak_rss_bytes") or 0 for cost in stage_metrics.values()),
        default=0,
    )
    worst_children_peak = max(
        (cost.get("children_peak_rss_bytes") or 0 for cost in stage_metrics.values()),
        default=0,
    )
    record_job_cost(backend.name, max(worst_peak, worst_children_peak))

    job.status = "ready_for_review" if melody or bass or chords else "no_events_detected"
    job.symbolicDraft["tempoMap"] = [
        {"beat": 0, "bpm": round(estimated_bpm, 2), "confidence": round(tempo_meta.get("confidence", 0.45), 3)}
    ]
    job.symbolicDraft["durationSec"] = round(len(samples) / sample_rate, 3)
    job.symbolicDraft["tracks"] = [
        {"id": "melody", "name": "Melody draft", "role": "melody", "notes": melody, "confidence": _avg_conf(melody)},
        {"id": "bass", "name": "Bass draft", "role": "bass", "notes": bass, "confidence": _avg_conf(bass)},
    ]
    job.symbolicDraft["chords"] = chords
    job.symbolicDraft["requiresManualReview"] = True

    for stage in job.stages:
        if stage.id == "normalize_audio":
            stage.status = "complete"
            stage.output = {
                "target": "wav mono",
                "artifact": str(source_wav),
                "backend": "ffmpeg" if source_wav == normalized_path else "wav-reader",
            }
            stage.notes = [
                "Audio was normalized for transcription."
                if source_wav == normalized_path
                else "Input WAV was read directly."
            ]
        elif stage.id == "melody_extraction":
            stage.status = "complete" if melody else "no_events_detected"
            stage.output = {
                "trackRole": "melody",
                "events": melody,
                "backend": f"{backend.name}-v2",
                "cost": stage_metrics["melody_extraction"],
            }
            stage.notes = [
                f"Melody transcribed with {backend.name} backend. Review and correct before exporting.",
                melody_cost.summary(),
            ]
        elif stage.id == "bass_extraction":
            stage.status = "complete" if bass else "no_events_detected"
            stage.output = {
                "trackRole": "bass",
                "events": bass,
                "backend": f"{backend.name}-v2",
                "cost": stage_metrics["bass_extraction"],
            }
            stage.notes = [
                f"Bass transcribed with {backend.name} backend. Review and correct before exporting.",
                bass_cost.summary(),
            ]
        elif stage.id == "chord_recognition":
            stage.status = "complete" if chords else "no_events_detected"
            stage.output = {
                "chords": chords,
                "backend": f"{backend.name}-chroma-v2",
                "cost": stage_metrics["chord_recognition"],
            }
            stage.notes = [f"Chords recognized with {backend.name} backend.", chord_cost.summary()]
        elif stage.id == "symbolic_draft":
            stage.status = "ready_for_review" if job.status == "ready_for_review" else "no_events_detected"
            stage.output = {"song": job.symbolicDraft, "backend": f"{backend.name}-v2"}
            stage.notes = [f"Generated by the {backend.name} transcription backend. Manual review is required."]


def backend_device(backend: Any) -> str:
    """Report the device a backend ran on (D6: measured per backend and device).

    Backends may expose their own ``device``; otherwise a torch build with a
    live CUDA device is the only way this project reaches a GPU today.
    """
    declared = getattr(backend, "device", None)
    if isinstance(declared, str) and declared:
        return declared
    try:  # pragma: no cover - depends on the local install
        import torch

        if torch.cuda.is_available():
            return "cuda"
    except Exception:
        pass
    return "cpu"


def _find_stems_dir(job: AudioJob) -> str | None:
    """Return the Demucs stems directory if it contains actual files.

    Checks both the Python-API layout ({work_dir}/stems/) and the
    CLI layout ({work_dir}/htdemucs/{song_name}/).
    """
    stems = job.artifacts.get("stems", {})
    if isinstance(stems, dict):
        for stem_path in stems.values():
            p = Path(str(stem_path))
            if p.exists():
                return str(p.parent)
    # Also check the workspace stems directory
    workspace = job.artifacts.get("workspace")
    if workspace:
        stem_dir = Path(workspace) / "stems"
        if stem_dir.exists() and any(stem_dir.iterdir()):
            return str(stem_dir)
    return None


def normalize_audio(input_path: Path, output_path: Path, environment: dict[str, Any]) -> Path:
    if input_path.suffix.lower() == ".wav":
        try:
            with wave.open(str(input_path), "rb"):
                return input_path
        except wave.Error:
            pass
    if not environment["tools"]["ffmpeg"]["available"]:
        raise RuntimeError("ffmpeg is required to normalize non-WAV audio for real transcription.")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    run_managed(
        ["ffmpeg", "-y", "-i", str(input_path), "-ac", "1", "-ar", "22050", str(output_path)],
        timeout=FFMPEG_TIMEOUT_SECONDS,
    )
    return output_path


def read_wav_mono(path: Path) -> tuple[np.ndarray, int]:
    """Read a WAV file as mono float32, in blocks (D6).

    Returns a numpy array rather than a ``list[float]``: the same numbers at a
    quarter of the memory, without a Python object per sample.  A cancellation
    checkpoint runs per block, so a long read stays interruptible.
    """
    return read_wav_mono_float32(path, block_frames=CHECKPOINT_FRAMES, checkpoint=checkpoint)


def _avg_conf(events: list[dict[str, Any]]) -> float:
    """Average confidence across a list of note/chord events."""
    if not events:
        return 0.0
    return round(sum(e.get("confidence", 0) for e in events) / len(events), 3)


def mark_real_transcription_failed(job: AudioJob, message: str) -> None:
    job.status = "no_events_detected"
    for stage in job.stages:
        if stage.id in {"melody_extraction", "bass_extraction", "chord_recognition", "symbolic_draft"}:
            stage.status = "no_events_detected"
            stage.notes = [message]


def symbolic_draft(title: str, source_hash: str) -> dict[str, Any]:
    return {
        "id": f"audio-{source_hash[:12]}",
        "title": title,
        "sourceType": "audio",
        "durationSec": None,
        "tempoMap": [],
        "keyMap": [],
        "sections": [],
        "tracks": [
            {"id": "melody", "name": "Melody draft", "role": "melody", "notes": [], "confidence": 0},
            {"id": "bass", "name": "Bass draft", "role": "bass", "notes": [], "confidence": 0},
        ],
        "chords": [],
        "requiresManualReview": True,
    }


def apply_mock_transcription(job: AudioJob) -> None:
    """Fill a job with deterministic demo events for end-to-end UI testing."""
    melody = [
        note_event(64, 0, 1, 0.74),
        note_event(67, 1, 1, 0.78),
        note_event(69, 2, 1, 0.71),
        note_event(72, 3, 1, 0.8),
        note_event(71, 4, 1, 0.52),
        note_event(69, 5, 1, 0.72),
        note_event(67, 6, 1, 0.69),
        note_event(64, 7, 1, 0.76),
        note_event(67, 8, 1, 0.73),
        note_event(69, 9, 1, 0.7),
        note_event(71, 10, 1, 0.58),
        note_event(72, 11, 1, 0.75),
        note_event(72, 12, 1, 0.72),
        note_event(71, 13, 1, 0.69),
        note_event(69, 14, 1, 0.73),
        note_event(67, 15, 1, 0.77),
    ]
    bass = [
        note_event(40, 0, 2, 0.81),
        note_event(45, 4, 2, 0.78),
        note_event(47, 8, 2, 0.76),
        note_event(40, 12, 2, 0.83),
    ]
    chords = [
        chord_event("E", "min", 0, 4, 0.78),
        chord_event("A", "min", 4, 4, 0.74),
        chord_event("B", "maj", 8, 4, 0.56),
        chord_event("E", "min", 12, 4, 0.79),
    ]

    job.status = "ready_for_review"
    job.symbolicDraft["tempoMap"] = [{"beat": 0, "bpm": 96}]
    job.symbolicDraft["keyMap"] = [{"tonic": "E", "mode": "minor", "confidence": 0.72}]
    job.symbolicDraft["requiresManualReview"] = True
    job.environment["transcriptionBackend"] = "mock"
    job.environment["availableBackends"] = list_available_backends()

    for stage in job.stages:
        if stage.id == "normalize_audio":
            stage.status = "complete"
            stage.output = {"target": "wav 44.1kHz", "mock": True}
            stage.notes = ["Mock mode: no audio processing was run."]
        elif stage.id == "source_separation":
            stage.status = "mocked"
            stage.output = {"stems": ["vocals", "bass", "other"], "mock": True}
            stage.notes = ["Mock mode: Demucs output is simulated."]
        elif stage.id == "melody_extraction":
            stage.status = "complete"
            stage.output = {"trackRole": "melody", "events": melody, "mock": True, "backend": "mock-v2"}
            stage.notes = ["Mock melody events for UI and arranger testing."]
        elif stage.id == "bass_extraction":
            stage.status = "complete"
            stage.output = {"trackRole": "bass", "events": bass, "mock": True, "backend": "mock-v2"}
            stage.notes = ["Mock bass events for left-hand generation testing."]
        elif stage.id == "chord_recognition":
            stage.status = "complete"
            stage.output = {"chords": chords, "mock": True, "backend": "mock-v2"}
            stage.notes = ["Mock chord events for harmony-guided arrangement testing."]
        elif stage.id == "symbolic_draft":
            stage.status = "ready_for_review"
            stage.output = {"song": job.symbolicDraft, "mock": True, "backend": "mock-v2"}
            stage.notes = ["The web app imports stage outputs and marks low-confidence items for review."]


def note_event(pitch: int, start_beat: float, duration_beats: float, confidence: float) -> dict[str, Any]:
    return {
        "pitch": pitch,
        "startBeat": start_beat,
        "durationBeats": duration_beats,
        "velocity": 74,
        "confidence": confidence,
        "source": "audio",
    }


def chord_event(root: str, quality: str, start_beat: float, duration_beats: float, confidence: float) -> dict[str, Any]:
    return {
        "root": root,
        "quality": quality,
        "startBeat": start_beat,
        "durationBeats": duration_beats,
        "confidence": confidence,
    }


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_job(job: AudioJob, output_path: Path) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    payload = asdict(job)
    output_path.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(description="Create an audio analysis job with pluggable transcription backends.")
    parser.add_argument("input", nargs="?", type=Path, help="Path to MP3/WAV/FLAC/etc.")
    parser.add_argument("--output", "--out", dest="output", type=Path, help="Where to write the job JSON.")
    parser.add_argument("--work-dir", type=Path, help="Directory for normalized audio, stems, and draft artifacts.")
    parser.add_argument(
        "--run-demucs", action="store_true", help="Run Demucs if it is installed and write stems to the work dir."
    )
    parser.add_argument(
        "--mock-transcription",
        action="store_true",
        help="Fill melody, bass, and chord stages with deterministic demo events.",
    )
    parser.add_argument(
        "--real-transcription",
        action="store_true",
        help="Run real audio transcription with the selected backend.",
    )
    parser.add_argument(
        "--backend",
        choices=["auto", "autocorr", "librosa", "basic_pitch"],
        default="auto",
        help="Transcription backend to use (default: auto = best available).",
    )
    parser.add_argument("--bpm", type=float, help="Override tempo for real transcription.")
    parser.add_argument(
        "--list-backends",
        action="store_true",
        help="Print available backends and exit.",
    )
    args = parser.parse_args()

    if args.list_backends:
        for b in list_available_backends():
            status = "✓ available" if b["available"] else "✗ not installed"
            print(f"  {b['name']:15s} {status:18s} {b['description']}")
        return 0

    if not args.input or not args.output:
        parser.error("input and --output are required (unless --list-backends)")
        return 1

    job = create_audio_job(
        args.input,
        mock_transcription=args.mock_transcription,
        run_demucs=args.run_demucs,
        work_dir=args.work_dir,
        real_transcription=args.real_transcription,
        bpm=args.bpm,
        backend=args.backend,
    )
    write_job(job, args.output)
    print(f"Wrote audio analysis job: {args.output}")
    if args.real_transcription:
        print(f"Backend used: {job.environment.get('transcriptionBackend', 'unknown')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
