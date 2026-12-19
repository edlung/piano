"""Legacy audio job routes — upload, enqueue, and poll transcription jobs.

Backed by the same durable ``audio_jobs`` store (``kind='audio_job'``) and
the same attempt-fenced runner as the main audio-import contract.  The
original response shapes and status vocabulary (``pending``/``complete``) are
preserved by an adapter.  Every request requires the owning account; jobs of
the other contract, foreign jobs and ownerless jobs answer 404.
"""

from __future__ import annotations

import asyncio
import json
import os
import shutil
import uuid
from dataclasses import asdict
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from workers.api.auth import get_current_user
from workers.api.db import (
    JOB_KIND_LEGACY,
    JOB_STATUS_COMPLETED,
    JOB_STATUS_FAILED,
    JOB_STATUS_QUEUED,
    db_create_job,
    db_get_job_for_principal,
    db_transition_job,
    legacy_status,
)
from workers.api.host_capacity import admission
from workers.api.job_dispatch import enqueue_job
from workers.api.models import AudioJobResponse, ErrorResponse
from workers.api.rate_limit import create_limit
from workers.api.snapshot_budget import DISK_HINT
from workers.audio_analysis.audio_pipeline import (
    SUPPORTED_SUFFIXES,
    create_audio_job,
    write_job,
)

router = APIRouter(prefix="/api")

UPLOAD_DIR = Path("storage/uploads")
OUTPUT_DIR = Path("storage/generated")

MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_SIZE_MB", "100")) * 1024 * 1024
MAX_ACTIVE_JOBS = int(os.getenv("MAX_ACTIVE_JOBS", "8"))


def _safe_name(filename: str) -> str:
    return "".join(c if c.isalnum() or c in "._-" else "-" for c in Path(filename).name).strip(".-") or "audio"


# ---------------------------------------------------------------------------
# POST /api/audio-jobs  — upload + enqueue (or process synchronously for mock)
# ---------------------------------------------------------------------------


@router.post("/audio-jobs", response_model=AudioJobResponse | ErrorResponse)
async def create_audio_job_endpoint(
    audio: UploadFile = File(...),  # noqa: B008
    mockTranscription: str = Form("0"),  # noqa: B008
    realTranscription: str = Form("0"),  # noqa: B008
    runDemucs: str = Form("0"),  # noqa: B008
    backend: str = Form("auto"),  # noqa: B008
    current_user: dict[str, Any] = Depends(get_current_user),  # noqa: B008
    _rate: None = Depends(create_limit(3, 60)),  # noqa: B008
):
    filename = audio.filename or "audio.mp3"
    if Path(filename).suffix.lower() not in SUPPORTED_SUFFIXES:
        supported = ", ".join(sorted(SUPPORTED_SUFFIXES))
        return ErrorResponse(error=f"Unsupported format. Supported: {supported}")

    is_mock = _truthy(mockTranscription)
    is_real = _truthy(realTranscription) and not is_mock
    do_demucs = _truthy(runDemucs)
    if do_demucs and not is_real:
        # The synchronous path never runs heavy work inside the API process;
        # Demucs runs only in the durable, queued real-transcription job.
        return ErrorResponse(error="Demucs separation is available only with realTranscription=1 (queued job).")

    content = await audio.read(MAX_UPLOAD_BYTES + 1)
    if len(content) > MAX_UPLOAD_BYTES:
        max_mb = MAX_UPLOAD_BYTES // (1024 * 1024)
        return ErrorResponse(error=f"File too large. Maximum size is {max_mb} MB.")

    # A random id and a private directory are allocated before any write, so
    # concurrent uploads of the same filename can never share a path.
    job_id = f"audio_{uuid.uuid4().hex}"
    upload_dir = UPLOAD_DIR / job_id
    output_dir = OUTPUT_DIR / job_id
    with admission(UPLOAD_DIR, len(content), {"runDemucs": do_demucs}) as enough:
        if not enough:
            return ErrorResponse(error=DISK_HINT)
        upload_dir.mkdir(parents=True, exist_ok=False)
        input_path = upload_dir / _safe_name(filename)
        input_path.write_bytes(content)

    # --- Synchronous path (mock draft or environment-only job; never Demucs) ---
    if not is_real:
        output_dir.mkdir(parents=True, exist_ok=False)
        output_path = output_dir / "audio-job.json"
        job = await asyncio.to_thread(
            create_audio_job,
            input_path,
            mock_transcription=is_mock,
            run_demucs=False,
            work_dir=output_dir / "work",
            real_transcription=False,
            backend=backend,
        )
        await asyncio.to_thread(write_job, job, output_path)
        backend_name = job.environment.get("transcriptionBackend", "unknown")
        await db_create_job(
            job_id,
            kind=JOB_KIND_LEGACY,
            owner_user_id=current_user["user_id"],
            file_name=filename,
            file_path=str(input_path),
            job_path=str(output_path),
            job_dir=str(output_dir),
            backend=backend_name,
            status=JOB_STATUS_COMPLETED,
            stage="completed",
            progress=100,
        )
        return AudioJobResponse(
            ok=True,
            job=asdict(job),
            jobPath=str(output_path),
            inputPath=str(input_path),
            backend=backend_name,
        )

    # Durable row is written *before* enqueue so accepted jobs survive restart.
    created = await db_create_job(
        job_id,
        kind=JOB_KIND_LEGACY,
        owner_user_id=current_user["user_id"],
        file_name=filename,
        file_path=str(input_path),
        job_dir=str(output_dir),
        backend=backend,
        run_demucs=do_demucs,
        status=JOB_STATUS_QUEUED,
        stage="queued",
        max_active=MAX_ACTIVE_JOBS,
    )
    if created != "created":
        shutil.rmtree(upload_dir, ignore_errors=True)
        return ErrorResponse(error="Server is busy. Please retry." if created == "busy" else "Could not create job.")

    if await enqueue_job(job_id, JOB_KIND_LEGACY) == "rejected":
        await db_transition_job(job_id, {JOB_STATUS_QUEUED}, JOB_STATUS_FAILED, error="Server is busy. Please retry.")
        return ErrorResponse(error="Server is busy. Please retry.")

    return AudioJobResponse(
        ok=True,
        job={
            "jobId": job_id,
            "taskId": "",
            "status": "pending",
            "fileName": filename,
            "inputPath": str(input_path),
            "message": "Audio job enqueued. Poll GET /api/audio-jobs/{jobId} for status.",
        },
        jobPath="",
        inputPath=str(input_path),
        backend=backend,
    )


# ---------------------------------------------------------------------------
# GET /api/audio-jobs/{job_id}  — poll job status
# ---------------------------------------------------------------------------


@router.get("/audio-jobs/{job_id}")
async def get_audio_job_status(job_id: str, current_user: dict[str, Any] = Depends(get_current_user)):  # noqa: B008
    """Poll audio job status (owner only). Returns the job JSON when complete."""
    record = await db_get_job_for_principal(job_id, kind=JOB_KIND_LEGACY, user_id=current_user["user_id"])
    if record is None:
        raise HTTPException(status_code=404, detail=f"Audio job not found: {job_id}")

    status = legacy_status(record["status"])
    if status == "complete" and record.get("jobPath"):
        job_path = Path(record["jobPath"])
        if job_path.is_file():
            try:
                job_data = json.loads(job_path.read_text())
            except (OSError, json.JSONDecodeError):
                job_data = None
            if job_data is not None:
                return {
                    "ok": True,
                    "jobId": job_id,
                    "status": "complete",
                    "job": job_data,
                    "jobPath": str(job_path),
                    "inputPath": record.get("filePath", ""),
                    "backend": record.get("backend", "unknown"),
                }

    return {
        "ok": True,
        "jobId": job_id,
        "status": status,
        "error": record.get("error") or "",
        "jobPath": record.get("jobPath", ""),
        "inputPath": record.get("filePath", ""),
        "backend": record.get("backend", "unknown"),
        "taskId": record.get("taskId", ""),
    }


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _truthy(value: str) -> bool:
    return str(value).lower() in {"1", "true", "yes", "on"}
