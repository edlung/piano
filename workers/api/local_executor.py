"""Bounded in-process executor for development without Redis.

Mirrors the Celery contract: jobs are persisted in the database *before* they
are submitted, and workers run them through the same attempt-fenced runner.
The in-memory queue holds only job ids (no job truth); a lost queue is
recovered by the periodic reconciliation sweep.

Concurrency and queue depth are bounded; an id already waiting is not queued
twice, and a duplicate that slips through fails the durable claim without
doing work.  On shutdown the executor signals running jobs and waits for
their worker threads to really return (the runner keeps heartbeating its
lease meanwhile and then hands the job back to ``queued``); capacity is only
released afterwards.  A non-interruptible native call is waited for to its
end — it is never detached from its lease by cancelling the awaiting task.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import os
import threading
import uuid
from collections.abc import Awaitable, Callable

logger = logging.getLogger("piano.local_executor")

LOCAL_JOB_WORKERS = int(os.getenv("LOCAL_JOB_WORKERS", "1"))
LOCAL_JOB_QUEUE_SIZE = int(os.getenv("LOCAL_JOB_QUEUE_SIZE", "16"))
LOCAL_BUSY_RETRY_SECONDS = float(os.getenv("LOCAL_BUSY_RETRY_SECONDS", "2"))
LOCAL_SHUTDOWN_GRACE_SECONDS = float(os.getenv("LOCAL_SHUTDOWN_GRACE_SECONDS", "20"))

JobRunner = Callable[..., Awaitable[str]]


class LocalJobExecutor:
    """Runs durable jobs as asyncio tasks with bounded concurrency."""

    def __init__(self, max_workers: int | None = None, queue_size: int | None = None) -> None:
        self.max_workers = max(1, max_workers or LOCAL_JOB_WORKERS)
        self.queue_size = max(self.max_workers, queue_size or LOCAL_JOB_QUEUE_SIZE)
        self._queue: asyncio.Queue[str] | None = None
        self._pending: set[str] = set()
        self._running_ids: set[str] = set()
        self._workers: list[asyncio.Task[None]] = []
        self._run_job: JobRunner | None = None
        self.stop_event = threading.Event()
        self.worker_id: str | None = None
        # Names this process's in-memory queue in ``dispatch_target``.
        self.instance_id: str | None = None

    @property
    def running(self) -> bool:
        return any(not worker.done() for worker in self._workers) and not self.stop_event.is_set()

    def status(self) -> dict[str, int | bool]:
        return {
            "running": self.running,
            "workers": sum(not worker.done() for worker in self._workers),
            "waiting": len(self._pending),
            "active": len(self._running_ids),
        }

    def configure(self, run_job: JobRunner, worker_id: str | None = None) -> None:
        """Set the runner coroutine ``run_job(job_id, *, worker_id, stop_event)``."""
        self._run_job = run_job
        self.worker_id = worker_id

    async def start(self) -> None:
        if self.running:
            return
        if self._workers:
            await self.stop()
        # A fresh signal per run: jobs of a previous run keep their own.
        self.stop_event = threading.Event()
        self.instance_id = uuid.uuid4().hex
        self._queue = asyncio.Queue(maxsize=self.queue_size)
        self._pending.clear()
        self._workers = [
            asyncio.create_task(self._worker(), name=f"local-job-worker-{index}") for index in range(self.max_workers)
        ]

    async def stop(self, grace_seconds: float | None = None) -> None:
        """Signal running jobs and wait until their execution has really ended.

        *grace_seconds* only controls when a warning is logged; the executor
        keeps waiting for non-interruptible work (whose lease stays alive)
        instead of abandoning it.
        """
        if not self._workers:
            return
        self.stop_event.set()
        workers = list(self._workers)
        grace = LOCAL_SHUTDOWN_GRACE_SECONDS if grace_seconds is None else grace_seconds
        _, still_running = await asyncio.wait(workers, timeout=grace)
        if still_running:
            logger.warning(
                "Waiting for %d running job(s) to finish non-interruptible work before shutdown",
                len(still_running),
            )
            await asyncio.wait(still_running)
        self._workers = []
        self._queue = None
        self._pending.clear()
        self.instance_id = None

    async def try_submit(self, job_id: str, kind: str | None = None) -> bool:
        """Queue a job id without blocking. Returns False when not accepted."""
        del kind  # the durable record determines the pipeline
        if self._queue is None or self.stop_event.is_set():
            return False
        if job_id in self._pending or job_id in self._running_ids:
            return True
        try:
            self._queue.put_nowait(job_id)
        except asyncio.QueueFull:
            return False
        self._pending.add(job_id)
        return True

    async def _worker(self) -> None:
        assert self._queue is not None
        queue = self._queue
        while not self.stop_event.is_set():
            try:
                job_id = await asyncio.wait_for(queue.get(), timeout=0.25)
            except TimeoutError:
                continue
            self._pending.discard(job_id)
            self._running_ids.add(job_id)
            try:
                outcome = await self._run(job_id)
            finally:
                self._running_ids.discard(job_id)
                queue.task_done()
            if outcome == "busy" and not self.stop_event.is_set():
                # Global processing limit reached elsewhere; retry later.
                await asyncio.sleep(LOCAL_BUSY_RETRY_SECONDS)
                with contextlib.suppress(asyncio.QueueFull):
                    if job_id not in self._pending:
                        queue.put_nowait(job_id)
                        self._pending.add(job_id)

    async def _run(self, job_id: str) -> str:
        if self._run_job is None:
            return "not_configured"
        try:
            return await self._run_job(job_id, worker_id=self.worker_id, stop_event=self.stop_event)
        except asyncio.CancelledError:
            raise
        except Exception:  # pragma: no cover - defensive; a worker must not die
            logger.exception("Local job %s failed outside the runner", job_id)
            return "error"


# Shared singleton, started/stopped by the FastAPI lifespan.
local_executor = LocalJobExecutor()
