"""Audio import API: YouTube/file audio -> MIDI timeline track."""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import shutil
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from starlette.datastructures import UploadFile

from workers.api.auth import get_current_user
from workers.api.rate_limit import create_limit
from workers.api.ws_manager import ws_manager
from workers.audio_analysis.audio_import import (
    STAGE_MESSAGES,
    STAGE_PROGRESS,
    AudioImportError,
    AudioToMidiService,
    UploadedAudioService,
    YouTubeAudioService,
    new_job_id,
    timeline_track_to_dict,
)

router = APIRouter(prefix="/api")

STORAGE_DIR = Path("storage/audio-import")

# Maximum upload size in bytes (default 100 MB)
MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_SIZE_MB", "100")) * 1024 * 1024


@dataclass
class AudioImportJob:
    job_id: str
    source_type: str
    run_demucs: bool = False
    status: str = "queued"
    stage: str = "queued"
    progress: int = 0
    message: str = STAGE_MESSAGES["queued"]
    error: str = ""
    result: dict[str, Any] | None = None
    job_dir: Path = field(default_factory=Path)


jobs: dict[str, AudioImportJob] = {}
youtube_audio_service = YouTubeAudioService()
uploaded_audio_service = UploadedAudioService()
audio_to_midi_service = AudioToMidiService()


@router.post("/audio-import/jobs")
async def create_audio_import_job(
    request: Request,
    background_tasks: BackgroundTasks,
    current_user: dict[str, Any] = Depends(get_current_user),  # noqa: B008
    _rate: None = Depends(create_limit(3, 60)),  # noqa: B008
):
    """Create an audio import job from JSON YouTube URL or multipart upload. Requires authentication. Rate limited: 3/minute."""

    job_id = new_job_id()
    job_dir = STORAGE_DIR / job_id
    job_dir.mkdir(parents=True, exist_ok=True)

    content_type = request.headers.get("content-type", "")
    try:
        if content_type.startswith("application/json"):
            payload = await request.json()
            source_type = payload.get("sourceType")
            url = payload.get("url", "")
            run_demucs = bool(payload.get("runDemucs", False))
            if source_type != "youtube":
                raise AudioImportError("sourceType must be youtube.")
            youtube_audio_service.validate_url(url)
            job = AudioImportJob(job_id=job_id, source_type="youtube", run_demucs=run_demucs, job_dir=job_dir)
            jobs[job_id] = job
            background_tasks.add_task(_process_youtube_job, job_id, url)
            return {"jobId": job_id, "status": "queued"}

        form = await request.form()
        source_type = str(form.get("sourceType", "file"))
        upload = form.get("file")
        run_demucs = str(form.get("runDemucs", "false")).lower() == "true"
        if source_type != "file" or not isinstance(upload, UploadFile):
            raise AudioImportError("Upload an audio file with sourceType=file.")
        filename = upload.filename or "audio"
        content = await upload.read()
        if len(content) > MAX_UPLOAD_BYTES:
            max_mb = MAX_UPLOAD_BYTES // (1024 * 1024)
            raise AudioImportError(f"File too large. Maximum size is {max_mb} MB.")
        uploaded_audio_service.validate_filename(filename)
        job = AudioImportJob(job_id=job_id, source_type="file", run_demucs=run_demucs, job_dir=job_dir)
        jobs[job_id] = job
        background_tasks.add_task(_process_upload_job, job_id, filename, content)
        return {"jobId": job_id, "status": "queued"}
    except AudioImportError as exc:
        _cleanup_empty_dir(job_dir)
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/audio-import/jobs/{job_id}")
async def get_audio_import_status(job_id: str):
    job = _get_job(job_id)
    return {
        "jobId": job.job_id,
        "status": job.status,
        "stage": job.stage,
        "progress": job.progress,
        "message": job.message,
        **({"error": job.error} if job.error else {}),
    }


@router.get("/audio-import/jobs/{job_id}/result")
async def get_audio_import_result(job_id: str):
    job = _get_job(job_id)
    if job.status == "failed":
        raise HTTPException(status_code=400, detail=job.error or "Audio import failed.")
    if job.status != "completed" or not job.result:
        raise HTTPException(status_code=409, detail="Audio import is not complete yet.")
    return job.result


@router.get("/files/{job_id}/output.mid")
async def get_audio_import_midi(job_id: str):
    job = _get_job(job_id)
    midi_path = job.job_dir / "output.mid"
    if job.status != "completed" or not midi_path.exists():
        raise HTTPException(status_code=404, detail="Generated MIDI was not found.")
    return FileResponse(midi_path, media_type="audio/midi", filename=f"{job_id}.mid")


@router.websocket("/ws/jobs/{job_id}")
async def ws_job_progress(websocket: WebSocket, job_id: str):
    """WebSocket endpoint for real-time job progress updates."""
    conn_id = await ws_manager.connect(websocket)
    ws_manager.subscribe(conn_id, job_id)
    try:
        # Send current status immediately on connect
        job = jobs.get(job_id)
        if job:
            await websocket.send_json(
                {
                    "jobId": job.job_id,
                    "status": job.status,
                    "stage": job.stage,
                    "progress": job.progress,
                    "message": job.message,
                    **({"error": job.error} if job.error else {}),
                }
            )
        while True:
            # Keep connection alive — client may send pings
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        ws_manager.disconnect(conn_id)


@router.delete("/audio-import/jobs/{job_id}")
async def cancel_audio_import_job(job_id: str):
    job = _get_job(job_id)
    if job.status in {"completed", "failed"}:
        return {"jobId": job_id, "status": job.status}
    _set_stage(job, "failed", status="cancelled", message="Audio import cancelled.")
    return {"jobId": job_id, "status": "cancelled"}


def _process_youtube_job(job_id: str, url: str) -> None:
    job = _get_job(job_id)
    try:
        _set_stage(job, "downloading_audio")
        wav_path = youtube_audio_service.extract_audio(url, job.job_dir)
        _run_transcription_job(job, wav_path)
    except Exception as exc:
        _fail_job(job, exc)


def _process_upload_job(job_id: str, filename: str, content: bytes) -> None:
    job = _get_job(job_id)
    try:
        _set_stage(job, "validating_audio")
        wav_path = uploaded_audio_service.prepare_upload(filename, content, job.job_dir)
        _run_transcription_job(job, wav_path)
    except Exception as exc:
        _fail_job(job, exc)


def _run_transcription_job(job: AudioImportJob, wav_path: Path) -> None:
    _set_stage(job, "converting_audio")
    _set_stage(job, "separating_stems")
    _set_stage(job, "detecting_tempo")
    _set_stage(job, "transcribing_melody")
    _set_stage(job, "detecting_chords")
    result = audio_to_midi_service.transcribe_to_midi(
        str(wav_path),
        job.job_id,
        job.job_dir,
        run_demucs=job.run_demucs,
    )
    _set_stage(job, "cleaning_midi")
    output_midi = job.job_dir / "output.mid"
    source_midi = Path(result.midi_path)
    if source_midi.exists() and source_midi.resolve() != output_midi.resolve():
        shutil.copyfile(source_midi, output_midi)
    elif not output_midi.exists():
        raise AudioImportError("Transcription failed to create a MIDI file.")
    _set_stage(job, "building_timeline_track")
    job.result = {
        "jobId": job.job_id,
        "midiUrl": f"/api/files/{job.job_id}/output.mid",
        "timelineTrack": timeline_track_to_dict(result.timeline_track),
        "analysis": result.analysis,
    }
    (job.job_dir / "result.json").write_text(json.dumps(job.result, indent=2) + "\n", encoding="utf-8")
    _set_stage(job, "completed", status="completed")


def _set_stage(job: AudioImportJob, stage: str, status: str = "processing", message: str | None = None) -> None:
    job.status = status
    job.stage = stage
    job.progress = STAGE_PROGRESS.get(stage, job.progress)
    job.message = message or STAGE_MESSAGES.get(stage, stage.replace("_", " ").title())
    # Broadcast to WebSocket subscribers (fire-and-forget via background task)
    _broadcast_job_update(job)


def _fail_job(job: AudioImportJob, exc: Exception) -> None:
    message = str(exc) if isinstance(exc, AudioImportError) else "Transcription failed."
    job.status = "failed"
    job.stage = "failed"
    job.progress = STAGE_PROGRESS["failed"]
    job.message = message
    job.error = message


def _broadcast_job_update(job: AudioImportJob) -> None:
    """Fire-and-forget broadcast to WebSocket subscribers."""
    try:
        loop = asyncio.get_event_loop()
        if loop.is_running():
            asyncio.create_task(
                ws_manager.broadcast(
                    job.job_id,
                    {
                        "jobId": job.job_id,
                        "status": job.status,
                        "stage": job.stage,
                        "progress": job.progress,
                        "message": job.message,
                        **({"error": job.error} if job.error else {}),
                    },
                )
            )
    except RuntimeError:
        pass  # No event loop (e.g., in tests)


def _get_job(job_id: str) -> AudioImportJob:
    job = jobs.get(job_id)
    if not job:
        raise HTTPException(status_code=404, detail=f"Audio import job not found: {job_id}")
    return job


def _cleanup_empty_dir(path: Path) -> None:
    with contextlib.suppress(OSError):
        path.rmdir()
