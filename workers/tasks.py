"""Celery tasks for background audio processing.

The database is the source of truth.  Both tasks run the shared
attempt-fenced runner: a delivery first *claims* the durable job, so replayed,
duplicated or late messages for a job that is already running or finished do
no work and publish nothing.  Celery's own result backend is auxiliary.
"""

from __future__ import annotations

import asyncio
from collections.abc import Coroutine
from typing import Any

from workers.celery_app import app


def _run(coro: Coroutine[Any, Any, str]) -> str:
    """Run a coroutine on a fresh loop and close the loop's DB pool after."""

    async def runner() -> str:
        from workers.api.db import close_db

        try:
            return await coro
        finally:
            await close_db()

    return asyncio.run(runner())


def _deliver(task: Any, job_id: str) -> dict:
    from workers.api.job_runner import run_job

    del task
    outcome = _run(run_job(job_id))
    # "busy" (global processing limit reached): the message is consumed and
    # the job stays queued with its delivery recorded; the recovery sweep
    # hands it off again.  No retry message is published here, so at most
    # one message per job is outstanding.
    return {"ok": outcome == "completed", "jobId": job_id, "outcome": outcome}


@app.task(bind=True, name="process_audio_job", ignore_result=True)
def process_audio_job(self, job_id: str, *_legacy_args: Any, **_legacy_kwargs: Any) -> dict:
    """Legacy /api/audio-jobs pipeline.

    Paths and options come from the durable record; extra arguments sent by
    messages enqueued before the durable contract are accepted and ignored.
    """
    return _deliver(self, job_id)


@app.task(bind=True, name="process_audio_import_job", ignore_result=True)
def process_audio_import_job(self, job_id: str) -> dict:
    """Main audio-import pipeline."""
    return _deliver(self, job_id)
