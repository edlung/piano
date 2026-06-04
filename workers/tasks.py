"""Celery tasks for background audio processing.

Status is tracked via Celery's built-in AsyncResult (stored in Redis).
The API layer reads task state from Redis and syncs to DB on fetch.
"""

from __future__ import annotations

from pathlib import Path

from workers.celery_app import app


@app.task(bind=True, name="process_audio_job")
def process_audio_job(
    self,
    job_id: str,
    input_path: str,
    output_path: str,
    work_dir: str,
    backend: str = "auto",
    run_demucs: bool = False,
) -> dict:
    """Run the full audio transcription pipeline in the background.

    Returns a dict with status: complete | failed.
    The Celery AsyncResult state tracks progress: PENDING → STARTED → SUCCESS/FAILURE.
    """
    from workers.audio_analysis.audio_pipeline import (
        create_audio_job,
        write_job,
    )

    try:
        job = create_audio_job(
            Path(input_path),
            real_transcription=True,
            run_demucs=run_demucs,
            work_dir=Path(work_dir),
            backend=backend,
            mock_transcription=False,
        )

        if job.status == "complete" and job.symbolicDraft:
            write_job(job, Path(output_path))
            return {
                "ok": True,
                "jobId": job_id,
                "status": "complete",
                "jobPath": output_path,
                "backend": job.environment.get("transcriptionBackend", "unknown"),
            }

        raise RuntimeError("Pipeline produced no symbolic draft")

    except Exception as exc:
        # Re-raise so Celery marks the task as FAILURE
        raise RuntimeError(f"{type(exc).__name__}: {exc}") from exc
