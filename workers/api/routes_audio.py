"""Audio job routes — upload, enqueue, and poll transcription jobs."""

from __future__ import annotations

import contextlib
import json
import os
from dataclasses import asdict
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile

from workers.api.auth import get_current_user
from workers.api.db import (
    db_get_audio_job,
    db_save_audio_job,
    db_update_audio_job,
)
from workers.api.models import AudioJobResponse, ErrorResponse
from workers.api.rate_limit import create_limit
from workers.audio_analysis.audio_pipeline import (
    SUPPORTED_SUFFIXES,
    create_audio_job,
    write_job,
)

router = APIRouter(prefix="/api")

UPLOAD_DIR = Path("storage/uploads")
OUTPUT_DIR = Path("storage/generated")

# Maximum upload size in bytes (default 100 MB)
MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_SIZE_MB", "100")) * 1024 * 1024

REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")
CELERY_ENABLED = os.getenv("CELERY_ENABLED", "1") not in ("0", "false", "no")


def _celery_available() -> bool:
    """Check if Celery/Redis is reachable."""
    if not CELERY_ENABLED:
        return False
    try:
        from workers.celery_app import app

        # Ping the broker
        conn = app.connection()
        conn.ensure_connection(max_retries=1, timeout=2)
        conn.release()
        return True
    except Exception:
        return False


# ---------------------------------------------------------------------------
# POST /api/audio-jobs  — upload + enqueue (or process synchronously)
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

    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)

    # Safe filename
    safe = "".join(c if c.isalnum() or c in "._-" else "-" for c in Path(filename).name).strip(".-") or "audio"
    input_path = UPLOAD_DIR / safe
    counter = 1
    while input_path.exists():
        input_path = UPLOAD_DIR / f"{Path(safe).stem}-{counter}{Path(safe).suffix}"
        counter += 1

    content = await audio.read()
    if len(content) > MAX_UPLOAD_BYTES:
        max_mb = MAX_UPLOAD_BYTES // (1024 * 1024)
        return ErrorResponse(error=f"File too large. Maximum size is {max_mb} MB.")

    with input_path.open("wb") as f:
        f.write(content)

    base_name = input_path.stem
    work_dir = OUTPUT_DIR / f"{base_name}.audio-work"
    output_path = OUTPUT_DIR / f"{base_name}.audio-job.json"

    is_mock = _truthy(mockTranscription)
    is_real = _truthy(realTranscription) and not is_mock
    do_demucs = _truthy(runDemucs)

    # --- Synchronous path (mock or Celery unavailable) ---
    if is_mock or not is_real or not _celery_available():
        job = create_audio_job(
            input_path,
            mock_transcription=is_mock,
            run_demucs=do_demucs,
            work_dir=work_dir,
            real_transcription=is_real,
            backend=backend,
        )
        write_job(job, output_path)
        with contextlib.suppress(Exception):
            await db_save_audio_job(
                job_id=base_name,
                file_name=filename,
                file_path=str(input_path),
                job_path=str(output_path),
                backend=job.environment.get("transcriptionBackend", "unknown"),
                status=job.status,
            )
        return AudioJobResponse(
            ok=True,
            job=asdict(job),
            jobPath=str(output_path),
            inputPath=str(input_path),
            backend=job.environment.get("transcriptionBackend", "unknown"),
        )

    # --- Async path: enqueue Celery task ---
    from workers.tasks import process_audio_job

    task = process_audio_job.delay(
        job_id=base_name,
        input_path=str(input_path),
        output_path=str(output_path),
        work_dir=str(work_dir),
        backend=backend,
        run_demucs=do_demucs,
    )

    with contextlib.suppress(Exception):
        await db_save_audio_job(
            job_id=base_name,
            file_name=filename,
            file_path=str(input_path),
            job_path="",  # not ready yet
            backend=backend,
            status="pending",
            task_id=task.id,
        )

    return AudioJobResponse(
        ok=True,
        job={
            "jobId": base_name,
            "taskId": task.id,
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
async def get_audio_job_status(job_id: str):
    """Poll audio job status. Returns the job JSON when complete."""
    record = await db_get_audio_job(job_id)
    if record is None:
        raise HTTPException(status_code=404, detail=f"Audio job not found: {job_id}")

    task_id = record.get("taskId", "")

    # Check Celery task status if we have a task_id
    if task_id and record["status"] in ("pending", "processing"):
        try:
            from celery.result import AsyncResult

            from workers.celery_app import app as celery_app

            result = AsyncResult(task_id, app=celery_app)
            if result.ready():
                if result.successful():
                    task_result = result.get(timeout=5)
                    await db_update_audio_job(
                        job_id,
                        status="complete",
                        job_path=task_result.get("jobPath", ""),
                    )
                    record["status"] = "complete"
                    record["jobPath"] = task_result.get("jobPath", "")
                else:
                    error_msg = str(result.info) if result.info else "Unknown error"
                    await db_update_audio_job(job_id, status="failed", error=error_msg)
                    record["status"] = "failed"
                    record["error"] = error_msg
            elif result.state == "STARTED":
                record["status"] = "processing"
        except Exception:
            pass  # Redis might be temporarily down; return DB status

    # If complete, try to load and return the full job JSON
    if record["status"] == "complete" and record.get("jobPath"):
        job_path = Path(record["jobPath"])
        if job_path.exists():
            try:
                job_data = json.loads(job_path.read_text())
                return {
                    "ok": True,
                    "jobId": job_id,
                    "status": "complete",
                    "job": job_data,
                    "jobPath": str(job_path),
                    "inputPath": record.get("filePath", ""),
                    "backend": record.get("backend", "unknown"),
                }
            except Exception:
                pass

    return {
        "ok": True,
        "jobId": job_id,
        "status": record["status"],
        "error": record.get("error", ""),
        "jobPath": record.get("jobPath", ""),
        "inputPath": record.get("filePath", ""),
        "backend": record.get("backend", "unknown"),
        "taskId": task_id,
    }


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------


def _truthy(value: str) -> bool:
    return str(value).lower() in {"1", "true", "yes", "on"}
