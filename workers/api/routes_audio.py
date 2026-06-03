"""Audio job routes — upload and retrieve transcription jobs."""

from __future__ import annotations

from dataclasses import asdict
from pathlib import Path

from fastapi import APIRouter, File, Form, UploadFile
from workers.audio_analysis.audio_pipeline import (
    SUPPORTED_SUFFIXES,
    create_audio_job,
    write_job,
)
from workers.api.db import db_save_audio_job
from workers.api.models import AudioJobResponse, ErrorResponse

router = APIRouter(prefix="/api")

UPLOAD_DIR = Path("storage/uploads")
OUTPUT_DIR = Path("storage/generated")


@router.post("/audio-jobs", response_model=AudioJobResponse | ErrorResponse)
async def create_audio_job_endpoint(
    audio: UploadFile = File(...),
    mockTranscription: str = Form("0"),
    realTranscription: str = Form("0"),
    runDemucs: str = Form("0"),
    backend: str = Form("auto"),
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

    with input_path.open("wb") as f:
        content = await audio.read()
        f.write(content)

    base_name = input_path.stem
    work_dir = OUTPUT_DIR / f"{base_name}.audio-work"
    output_path = OUTPUT_DIR / f"{base_name}.audio-job.json"

    job = create_audio_job(
        input_path,
        mock_transcription=_truthy(mockTranscription),
        run_demucs=_truthy(runDemucs),
        work_dir=work_dir,
        real_transcription=_truthy(realTranscription) and not _truthy(mockTranscription),
        backend=backend,
    )
    write_job(job, output_path)

    # Persist to DB
    try:
        await db_save_audio_job(
            job_id=base_name,
            file_name=filename,
            file_path=str(input_path),
            job_path=str(output_path),
            backend=job.environment.get("transcriptionBackend", "unknown"),
        )
    except Exception:
        pass  # DB is best-effort for audio jobs

    return AudioJobResponse(
        ok=True,
        job=asdict(job),
        jobPath=str(output_path),
        inputPath=str(input_path),
        backend=job.environment.get("transcriptionBackend", "unknown"),
    )


def _truthy(value: str) -> bool:
    return str(value).lower() in {"1", "true", "yes", "on"}
