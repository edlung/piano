"""Audio import API: YouTube/file audio -> MIDI timeline track.

Jobs are durable database records (``kind='audio_import'``).  Every
status/result/file/cancel/start/WS endpoint requires the job's principal: the
owning account, or — for guests — the job-scoped, TTL-limited capability
returned once at preparation (``X-Job-Capability`` header; WebSocket clients
send it in their first message, never in the URL).  Knowing a job id grants
nothing.

Creation is two explicit steps (ratified SOL-C08 contract):

1. ``POST /api/audio-import/jobs`` *prepares*: it validates and stages the
   source under a server-generated private directory and persists an
   expiring, non-executing ``prepared`` reservation (separate count/byte
   quota).  Nothing is downloaded, dispatched or executed, so a lost response
   or a closed page costs only a reservation that expires after
   ``PREPARED_TTL_SECONDS`` (files removed by the next sweep).
2. ``POST /api/audio-import/jobs/{id}/start`` — sent by the client only after
   it has persisted the returned recovery handle — atomically moves the
   unexpired reservation to ``queued`` under the active-job admission limit
   and dispatches it.  Starting is idempotent; cancelled/expired reservations
   are never revived.  There is no auto-start path.

The legacy ``/api/audio-jobs`` contract (``routes_audio``) is separate and
unchanged.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import time
from datetime import timedelta
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field
from starlette.types import Receive

from workers.api.auth import decode_access_token, get_current_user_optional
from workers.api.db import (
    JOB_KIND_AUDIO_IMPORT,
    JOB_STAGE_RECEIVING,
    JOB_STATUS_CANCELLED,
    JOB_STATUS_COMPLETED,
    JOB_STATUS_FAILED,
    JOB_STATUS_PREPARED,
    JOB_STATUS_QUEUED,
    JOB_TERMINAL_STATUSES,
    db_cancel_queued,
    db_create_job,
    db_finish_intake,
    db_get_job,
    db_get_job_for_principal,
    db_request_cancel,
    db_start_prepared,
    db_transition_job,
    utcnow,
)
from workers.api.host_capacity import admission, forecast
from workers.api.job_dispatch import enqueue_job, revoke_queued_task
from workers.api.job_lifecycle import (
    guest_capability_expiry,
    hash_guest_capability,
    new_guest_capability,
    public_audio_import_status,
)
from workers.api.prepared_storage import end_prepared
from workers.api.rate_limit import create_limit
from workers.api.snapshot_budget import DISK_HINT
from workers.api.upload_intake import IntakeLimitExceeded, bounded_receive, stage_multipart, too_large, too_slow
from workers.astra import access as astra_access
from workers.audio_analysis.audio_import import (
    AudioImportError,
    ClipRange,
    UploadedAudioService,
    YouTubeAudioService,
    new_job_id,
    normalize_clip,
)

router = APIRouter(prefix="/api")

STORAGE_DIR = Path("storage/audio-import")

MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_SIZE_MB", "100")) * 1024 * 1024
# Multipart framing allowance on top of the audio bytes.
UPLOAD_OVERHEAD_BYTES = 64 * 1024
MAX_JSON_BODY_BYTES = 16 * 1024
# Server-side intake deadline for receiving (and staging) a whole request body.
INTAKE_TIMEOUT_SECONDS = float(os.getenv("UPLOAD_INTAKE_TIMEOUT_SECONDS", "600"))
# A receiving reservation expires this long after its intake deadline, so the
# sweep never removes files of an intake that is still allowed to write.
INTAKE_EXPIRY_GRACE_SECONDS = 60.0
# Global admission bound on queued + processing jobs (all processes).
MAX_ACTIVE_JOBS = int(os.getenv("MAX_ACTIVE_JOBS", "8"))
# Prepared reservations: lifetime and a separate quota (count and staged bytes).
PREPARED_TTL_SECONDS = float(os.getenv("PREPARED_TTL_SECONDS", "120"))
MAX_PREPARED_JOBS = int(os.getenv("MAX_PREPARED_JOBS", "16"))
MAX_PREPARED_BYTES = int(os.getenv("MAX_PREPARED_BYTES_MB", "1024")) * 1024 * 1024
WS_AUTH_TIMEOUT_SECONDS = 5.0
WS_POLL_SECONDS = 1.0

youtube_audio_service = YouTubeAudioService()
uploaded_audio_service = UploadedAudioService()

NOT_FOUND = "Audio import job not found."


def _capability_from_request(request: Request) -> str | None:
    return request.headers.get("x-job-capability") or None


async def _authorized_job(
    job_id: str,
    current_user: dict[str, Any] | None,
    capability: str | None,
) -> dict[str, Any]:
    """Return the job only when the principal owns it (user or capability)."""
    user_id = (current_user or {}).get("user_id")
    job = await db_get_job_for_principal(job_id, kind=JOB_KIND_AUDIO_IMPORT, user_id=user_id, capability=capability)
    if job is None:
        raise HTTPException(status_code=404, detail=NOT_FOUND)
    return job


def _declared_length(request: Request) -> int | None:
    try:
        value = int(request.headers.get("content-length", ""))
    except ValueError:
        return None
    return value if value >= 0 else None


def _validate_model(value: Any) -> str:
    if isinstance(value, str) and astra_access.options(value):
        return value
    if not isinstance(value, str) or value not in {"auto", "piano_transcription", "transkun", "compare", "ensemble"}:
        raise AudioImportError("Choose Piano Transcription Inference or Transkun V2.")
    return str(value)


async def _read_youtube(receive: Receive) -> tuple[str, bool, str, ClipRange | None]:
    body = b""
    more_body = True
    while more_body:
        message = await receive()
        body += message.get("body", b"")
        more_body = bool(message.get("more_body", False))
    payload = json.loads(body)
    if not isinstance(payload, dict) or payload.get("sourceType") != "youtube":
        raise AudioImportError("sourceType must be youtube.")
    url = youtube_audio_service.validate_url(str(payload.get("url", "")))
    clip = normalize_clip(payload.get("clipStart"), payload.get("clipEnd"))
    return url, bool(payload.get("runDemucs", False)), _validate_model(payload.get("backend", "auto")), clip


class ImportPreview(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid")
    sourceType: Literal["youtube", "file"]
    size: int = Field(ge=0, le=MAX_UPLOAD_BYTES)
    seconds: int = Field(ge=1, le=600)
    runDemucs: bool


@router.post("/audio-import/estimate")
def estimate_import(data: ImportPreview, _rate: None = Depends(create_limit(60, 60))) -> dict:  # noqa: B008
    # No names, URLs or audio. Include a conservative multipart envelope.
    size = data.size + UPLOAD_OVERHEAD_BYTES if data.sourceType == "file" else 0
    hint = {"sourceType": data.sourceType, "clipEnd": data.seconds, "runDemucs": data.runDemucs}
    return forecast(STORAGE_DIR, size, hint)


@router.post("/audio-import/jobs")
async def prepare_audio_import_job(
    request: Request,
    current_user: dict[str, Any] | None = Depends(get_current_user_optional),  # noqa: B008
    _rate: None = Depends(create_limit(3, 60)),  # noqa: B008
):
    """Prepare an audio import: stage the source, reserve, do not execute.

    Returns ``{jobId, status: "prepared", expiresAt, capability?}``.  The job
    runs only after ``POST /api/audio-import/jobs/{jobId}/start``.  An
    unstarted reservation expires after ``PREPARED_TTL_SECONDS`` without any
    download or ML work.  Rate limited: 3/minute.

    Intake is owned durably before the first byte is read: a ``receiving``
    reservation is admitted under the prepared count/byte quota, charged the
    most it may stage (the body bound) and given an expiry past the intake
    deadline.  The upload is streamed into its private directory; on success
    the charge drops to the staged bytes and the prepared TTL starts.  Any
    failure ends the reservation and removes its files; a crash leaves a
    charged row that the periodic sweep expires and cleans up.
    """
    entered = time.monotonic()
    entered_at = utcnow()
    deadline = entered + INTAKE_TIMEOUT_SECONDS
    is_json = request.headers.get("content-type", "").startswith("application/json")
    body_limit = MAX_JSON_BODY_BYTES if is_json else MAX_UPLOAD_BYTES + UPLOAD_OVERHEAD_BYTES
    declared = _declared_length(request)
    if declared is not None and declared > body_limit:
        raise HTTPException(status_code=413, detail=too_large(MAX_UPLOAD_BYTES).detail)
    receive_limit = body_limit if declared is None else declared
    charge = 0 if is_json else receive_limit
    # The hints can only change the estimate of future work. Actual bytes
    # are always charged and the stored job is checked again before execution.
    seconds = request.headers.get("x-piano-seconds", "")
    hint = {
        "sourceType": "youtube" if is_json else "file",
        "runDemucs": request.headers.get("x-piano-stems") == "1",
        "clipEnd": int(seconds)
        if seconds.isascii() and seconds.isdigit() and 0 < len(seconds) <= 3 and int(seconds) > 0
        else 600,
    }
    with admission(STORAGE_DIR, charge, hint) as enough:
        if not enough:
            raise HTTPException(status_code=507, detail=DISK_HINT)

        job_id = new_job_id()
        job_dir = (STORAGE_DIR / job_id).resolve()
        owner_user_id = (current_user or {}).get("user_id")
        capability = None if owner_user_id else new_guest_capability()
        created = await db_create_job(
            job_id,
            kind=JOB_KIND_AUDIO_IMPORT,
            owner_user_id=owner_user_id,
            guest_capability_hash=hash_guest_capability(capability) if capability else None,
            capability_expires_at=guest_capability_expiry() if capability else None,
            source_type="youtube" if is_json else "file",
            job_dir=str(job_dir),
            status=JOB_STATUS_PREPARED,
            stage=JOB_STAGE_RECEIVING,
            progress=0,
            message="Receiving the upload.",
            prepared_expires_at=entered_at + timedelta(seconds=INTAKE_TIMEOUT_SECONDS + INTAKE_EXPIRY_GRACE_SECONDS),
            staged_bytes=charge,
            prepared_quota=(MAX_PREPARED_JOBS, MAX_PREPARED_BYTES),
        )
        if created == "busy":
            raise HTTPException(
                status_code=503, detail="Too many imports are being prepared. Please retry in a minute."
            )
        if created != "created":
            raise HTTPException(status_code=409, detail="Could not allocate a unique job id.")

        receive = bounded_receive(request.receive, receive_limit, deadline, size_limit=MAX_UPLOAD_BYTES)
        try:
            if is_json:
                url, run_demucs, backend, clip = await _read_youtube(receive)
                source_type, file_name, file_path, staged_bytes = "youtube", "youtube", url, 0
            else:
                await asyncio.to_thread(job_dir.mkdir, parents=True)
                source_path = job_dir / "source"
                fields, file_name, staged_bytes = await stage_multipart(
                    receive,
                    request.headers.get("content-type", ""),
                    source_path,
                    deadline=deadline,
                    validate_filename=uploaded_audio_service.validate_filename,
                )
                if fields.get("sourceType", "file") != "file":
                    raise AudioImportError("Upload an audio file with sourceType=file.")
                if not staged_bytes:
                    raise AudioImportError("The uploaded audio file is empty.")
                if staged_bytes > MAX_UPLOAD_BYTES:
                    raise too_large(MAX_UPLOAD_BYTES)
                run_demucs = fields.get("runDemucs", "false").lower() == "true"
                backend = _validate_model(fields.get("backend", "auto"))
                clip = normalize_clip(fields.get("clipStart"), fields.get("clipEnd"))
                source_type, file_path = "file", str(source_path)
            if studio := astra_access.options(backend):
                if not await asyncio.to_thread(astra_access.allowed, backend, owner_user_id, request.headers, is_json):
                    raise HTTPException(
                        status_code=403, detail="Для Astra нужны подключённая учётная запись и согласие на обработку."
                    )
                run_demucs = studio.parts
            expires_at = await db_finish_intake(
                job_id,
                staged_bytes=staged_bytes,
                ttl_seconds=PREPARED_TTL_SECONDS,
                source_type=source_type,
                file_name=file_name,
                file_path=file_path,
                run_demucs=run_demucs,
                backend=backend,
                clip_start=clip[0] if clip else None,
                clip_end=clip[1] if clip else None,
            )
            if expires_at is None:
                raise too_slow()
        except BaseException as exc:
            with contextlib.suppress(Exception):
                await end_prepared(job_id, STORAGE_DIR, stage="intake_failed", message="The upload was not completed.")
            if isinstance(exc, IntakeLimitExceeded):
                raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
            if isinstance(exc, (AudioImportError, json.JSONDecodeError, UnicodeDecodeError)):
                detail = str(exc) if isinstance(exc, AudioImportError) else "Malformed request."
                raise HTTPException(status_code=400, detail=detail) from exc
            raise

    response: dict[str, Any] = {
        "jobId": job_id,
        "status": JOB_STATUS_PREPARED,
        "expiresAt": expires_at.isoformat(timespec="microseconds"),
    }
    if capability:
        response["capability"] = capability
    return response


@router.post("/audio-import/jobs/{job_id}/start")
async def start_audio_import_job(
    job_id: str,
    request: Request,
    current_user: dict[str, Any] | None = Depends(get_current_user_optional),  # noqa: B008
    _rate: None = Depends(create_limit(30, 60)),  # noqa: B008
):
    """Explicitly start a prepared import (the only execution admission path).

    Idempotent for the same job: a repeated start reports the current state.
    409 for an expired/cancelled reservation, 503 while the active-job limit
    is reached (the reservation stays prepared; retry the same job).
    """
    job = await _authorized_job(job_id, current_user, _capability_from_request(request))
    if job["status"] != JOB_STATUS_PREPARED:
        if job["status"] in JOB_TERMINAL_STATUSES and job["status"] != JOB_STATUS_COMPLETED:
            raise HTTPException(status_code=409, detail="This import was cancelled or expired. Please start a new one.")
        return public_audio_import_status(job)
    with admission(STORAGE_DIR, job=job) as enough:
        if not enough:
            raise HTTPException(status_code=507, detail=DISK_HINT)
    outcome = await db_start_prepared(job_id, max_active=MAX_ACTIVE_JOBS)
    if outcome == "busy":
        raise HTTPException(status_code=503, detail="Server is busy. Please retry in a minute.")
    if outcome == "expired":
        await end_prepared(job_id, STORAGE_DIR, stage="expired", message="The prepared import expired.")
        raise HTTPException(status_code=409, detail="This import expired before it was started. Please try again.")
    if outcome in {"terminal", "missing"}:
        raise HTTPException(status_code=409, detail="This import was cancelled or expired. Please start a new one.")
    if outcome == "started":
        dispatch = await enqueue_job(job_id, JOB_KIND_AUDIO_IMPORT)
        if dispatch == "rejected":
            await db_transition_job(
                job_id,
                {JOB_STATUS_QUEUED},
                JOB_STATUS_FAILED,
                stage="failed",
                progress=100,
                error="Server is busy. Please retry.",
                message="Server is busy. Please retry.",
            )
            raise HTTPException(status_code=503, detail="Server is busy. Please retry in a minute.")
    latest = await db_get_job(job_id) or job
    payload = public_audio_import_status(latest)
    if outcome == "started" and latest["status"] == JOB_STATUS_QUEUED and not latest.get("enqueuedAt"):
        # Production broker unreachable: durably queued, dispatched by recovery.
        payload["message"] = "Waiting for a processing worker."
    return payload


@router.get("/audio-import/jobs/{job_id}")
async def get_audio_import_status(
    job_id: str,
    request: Request,
    current_user: dict[str, Any] | None = Depends(get_current_user_optional),  # noqa: B008
):
    job = await _authorized_job(job_id, current_user, _capability_from_request(request))
    return public_audio_import_status(job)


@router.get("/audio-import/jobs/{job_id}/result")
async def get_audio_import_result(
    job_id: str,
    request: Request,
    current_user: dict[str, Any] | None = Depends(get_current_user_optional),  # noqa: B008
):
    job = await _authorized_job(job_id, current_user, _capability_from_request(request))
    if job["status"] == JOB_STATUS_FAILED:
        raise HTTPException(status_code=400, detail=job.get("error") or "Audio import failed.")
    if job["status"] == JOB_STATUS_CANCELLED:
        raise HTTPException(status_code=409, detail="Audio import was cancelled.")
    if job["status"] != JOB_STATUS_COMPLETED or not job.get("result"):
        raise HTTPException(status_code=409, detail="Audio import is not complete yet.")
    return job["result"]


@router.get("/files/{job_id}/preview.wav")
async def preview_audio_import(
    job_id: str,
    request: Request,
    current_user: dict[str, Any] | None = Depends(get_current_user_optional),  # noqa: B008
):
    job = await _authorized_job(job_id, current_user, _capability_from_request(request))
    if job["status"] == JOB_STATUS_COMPLETED and job.get("jobDir") and job.get("jobPath"):
        root = Path(job["jobDir"]).resolve()
        attempt = Path(job["jobPath"]).resolve().parent
        clip = attempt / "input.wav"
        if attempt.is_relative_to(root) and clip.is_file() and not clip.is_symlink():
            return FileResponse(clip, media_type="audio/wav", headers={"Cache-Control": "private, no-store"})
    raise HTTPException(status_code=404, detail="The original excerpt is unavailable.")


@router.get("/files/{job_id}/output.mid")
async def get_audio_import_midi(
    job_id: str,
    request: Request,
    current_user: dict[str, Any] | None = Depends(get_current_user_optional),  # noqa: B008
):
    job = await _authorized_job(job_id, current_user, _capability_from_request(request))
    job_dir = Path(job.get("jobDir") or "").resolve()
    midi_path = Path(job.get("jobPath") or "").resolve()
    if job["status"] != JOB_STATUS_COMPLETED or not midi_path.is_file() or not midi_path.is_relative_to(job_dir):
        raise HTTPException(status_code=404, detail="Generated MIDI was not found.")
    return FileResponse(midi_path, media_type="audio/midi", filename=f"{job_id}.mid")


@router.websocket("/ws/jobs/{job_id}")
async def ws_job_progress(websocket: WebSocket, job_id: str):
    """Optional progress notifications; polling remains the source of truth.

    The client authenticates with its first message
    ``{"capability": ..., "token": ...}`` (or an ``Authorization`` header).
    The principal is re-validated before *every* delivery — an expired guest
    capability or access token closes the socket (4401) exactly as HTTP would
    deny the request.  Status is read from the database, so updates from any
    process (local executor or Celery worker) are delivered.
    """
    await websocket.accept()
    try:
        token, capability = _ws_credentials_from_headers(websocket)
        if token is None and capability is None:
            raw = await asyncio.wait_for(websocket.receive_text(), timeout=WS_AUTH_TIMEOUT_SECONDS)
            token, capability = _ws_credentials_from_message(raw)
        if await _ws_authorized_job(job_id, token, capability) is None:
            await websocket.close(code=4404)
            return

        last_sent = None
        while True:
            job = await _ws_authorized_job(job_id, token, capability)
            if job is None:
                # Expired/revoked principal (or job gone): stop delivering.
                await websocket.close(code=4401)
                return
            fingerprint = (job["status"], job.get("stage"), job.get("progress"), job.get("updatedAt"))
            if fingerprint != last_sent:
                await websocket.send_json(public_audio_import_status(job))
                last_sent = fingerprint
            if job["status"] in JOB_TERMINAL_STATUSES:
                await websocket.close(code=1000)
                return
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(websocket.receive_text(), timeout=WS_POLL_SECONDS)
    except (WebSocketDisconnect, TimeoutError):
        with contextlib.suppress(Exception):
            await websocket.close(code=4401)
    except Exception:
        with contextlib.suppress(Exception):
            await websocket.close(code=1011)


async def _ws_authorized_job(job_id: str, token: str | None, capability: str | None) -> dict[str, Any] | None:
    """Resolve the principal now (token expiry included) and load the job."""
    user_id = None
    if token:
        payload = decode_access_token(token)
        if payload and payload.get("sub"):
            user_id = payload["sub"]
    return await db_get_job_for_principal(job_id, kind=JOB_KIND_AUDIO_IMPORT, user_id=user_id, capability=capability)


def _ws_credentials_from_headers(websocket: WebSocket) -> tuple[str | None, str | None]:
    token = None
    auth_header = websocket.headers.get("authorization") or ""
    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip() or None
    capability = websocket.headers.get("x-job-capability") or None
    return token, capability


def _ws_credentials_from_message(raw: str) -> tuple[str | None, str | None]:
    try:
        message = json.loads(raw)
    except json.JSONDecodeError:
        return None, None
    if not isinstance(message, dict):
        return None, None
    token = message.get("token")
    capability = message.get("capability")
    return (
        token if isinstance(token, str) and token else None,
        capability if isinstance(capability, str) and capability else None,
    )


@router.delete("/audio-import/jobs/{job_id}")
async def cancel_audio_import_job(
    job_id: str,
    request: Request,
    current_user: dict[str, Any] | None = Depends(get_current_user_optional),  # noqa: B008
):
    """Cancel a job.

    * ``prepared`` (never started): atomically ``prepared -> cancelled`` and
      its staged files are removed; it can never be started afterwards.
    * ``queued`` (unclaimed): atomically ``queued -> cancelled``; no worker
      can claim it afterwards.  Returns ``status: cancelled``.
    * ``processing``: records a durable cancellation request; the owning
      worker stops at its next checkpoint and records ``cancelled`` only
      after its execution has stopped.  Returns ``status: processing`` with
      ``cancelRequested: true``; poll for the terminal state.
    * terminal: returned unchanged.
    """
    job = await _authorized_job(job_id, current_user, _capability_from_request(request))
    if job["status"] in JOB_TERMINAL_STATUSES:
        return {"jobId": job_id, "status": job["status"]}

    if job["status"] == JOB_STATUS_PREPARED and await end_prepared(
        job_id, STORAGE_DIR, stage="cancelled", message="Audio import cancelled."
    ):
        return {"jobId": job_id, "status": JOB_STATUS_CANCELLED}

    if await db_cancel_queued(job_id):
        await revoke_queued_task(job.get("taskId") or "")
        return {"jobId": job_id, "status": JOB_STATUS_CANCELLED}

    # A worker claimed it (possibly concurrently with this request).
    await db_request_cancel(job_id)
    latest = await db_get_job(job_id) or job
    if latest["status"] in JOB_TERMINAL_STATUSES:
        return {"jobId": job_id, "status": latest["status"]}
    return {"jobId": job_id, "status": latest["status"], "cancelRequested": True}
