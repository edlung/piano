"""Periodic recovery of durable jobs (local executor and Celery alike).

Runs at startup and then every ``JOB_RECOVERY_INTERVAL_SECONDS``:

* **Hand-off recovery** — a ``queued`` job is handed off again when no message
  for it can still be outstanding: never handed off (crash between insert and
  enqueue, failed send, release on shutdown), delivered but not claimable
  (global processing limit busy), sitting in the in-memory queue of another
  local-executor instance (lost on restart), or last handed off longer than
  ``JOB_LOST_ENQUEUE_SECONDS`` ago (lost broker message).  This bounds broker
  duplicates to one outstanding message per job; any duplicate that still
  arrives fails the durable claim and does no work.  Task ids are not used
  to skip jobs.  A queued job with a pending cancellation request is
  cancelled, and a job never started within ``JOB_QUEUE_MAX_WAIT_SECONDS``
  fails with a clear error.
* **Prepared reservations** (unstarted imports) are never dispatched; a
  separate loop with the same interval expires them after their TTL and
  removes their staged files, so the physical cleanup bound is TTL plus one
  sweep interval even while hand-off is slow.
* **Dead execution** — a ``processing`` job whose lease expired (its worker
  stopped heartbeating) is taken over, fenced by attempt number: back to
  ``queued`` for a retry while attempts remain, otherwise ``interrupted``
  (terminal, user may retry), or ``cancelled`` when cancellation was
  requested.  A live long inference keeps renewing its lease and is never
  touched.
"""

from __future__ import annotations

import asyncio
import contextlib
import logging
import os
from collections.abc import Awaitable, Callable
from datetime import datetime

from workers.api.db import (
    JOB_STATUS_CANCELLED,
    JOB_STATUS_INTERRUPTED,
    JOB_STATUS_PROCESSING,
    JOB_STATUS_QUEUED,
    db_cancel_queued,
    db_fail_unschedulable,
    db_list_recovery_candidates,
    db_recover_expired,
    utcnow,
)

logger = logging.getLogger("piano.reconciliation")

JOB_RECOVERY_INTERVAL_SECONDS = float(os.getenv("JOB_RECOVERY_INTERVAL_SECONDS", "30"))
JOB_LOST_ENQUEUE_SECONDS = float(os.getenv("JOB_LOST_ENQUEUE_SECONDS", "600"))
JOB_LOCAL_HANDOFF_GRACE_SECONDS = float(os.getenv("JOB_LOCAL_HANDOFF_GRACE_SECONDS", "10"))
JOB_QUEUE_MAX_WAIT_SECONDS = float(os.getenv("JOB_QUEUE_MAX_WAIT_SECONDS", "3600"))
# Same setting the runner enforces at every claim (job_runner.JOB_MAX_ATTEMPTS).
JOB_MAX_ATTEMPTS = int(os.getenv("JOB_MAX_ATTEMPTS", "2"))

Enqueue = Callable[[str, str], Awaitable[bool]]


async def reconcile_jobs(
    enqueue: Enqueue | None,
    *,
    now: datetime | None = None,
    lost_enqueue_seconds: float | None = None,
    local_target: str | None = None,
    local_handoff_grace_seconds: float | None = None,
    queue_max_wait_seconds: float | None = None,
    max_attempts: int | None = None,
) -> list[tuple[str, str]]:
    """One recovery pass. Returns ``(job_id, action)`` pairs."""
    moment = now or utcnow()
    attempts_limit = JOB_MAX_ATTEMPTS if max_attempts is None else max_attempts
    actions: list[tuple[str, str]] = []

    max_wait = JOB_QUEUE_MAX_WAIT_SECONDS if queue_max_wait_seconds is None else queue_max_wait_seconds
    for job_id in await db_fail_unschedulable(now=moment, max_wait_seconds=max_wait):
        actions.append((job_id, "failed_unschedulable"))

    candidates = await db_list_recovery_candidates(
        now=moment,
        lost_enqueue_seconds=JOB_LOST_ENQUEUE_SECONDS if lost_enqueue_seconds is None else lost_enqueue_seconds,
        local_target=local_target,
        local_handoff_grace_seconds=(
            JOB_LOCAL_HANDOFF_GRACE_SECONDS if local_handoff_grace_seconds is None else local_handoff_grace_seconds
        ),
    )
    for job in candidates:
        job_id = job["id"]
        if job["status"] == JOB_STATUS_QUEUED:
            if job.get("cancelRequestedAt"):
                if await db_cancel_queued(job_id):
                    actions.append((job_id, "cancelled"))
                continue
            if enqueue is not None and await enqueue(job_id, job["kind"]):
                actions.append((job_id, "reenqueued"))
            continue

        if job["status"] != JOB_STATUS_PROCESSING:
            continue
        attempt = job.get("attempts") or 0
        if job.get("cancelRequestedAt"):
            if await db_recover_expired(
                job_id,
                attempt,
                now=moment,
                new_status=JOB_STATUS_CANCELLED,
                message="Audio import cancelled.",
                error="cancelled",
            ):
                actions.append((job_id, "cancelled"))
        elif attempt < attempts_limit:
            if await db_recover_expired(
                job_id,
                attempt,
                now=moment,
                new_status=JOB_STATUS_QUEUED,
                message="The previous attempt stopped unexpectedly; retrying.",
            ):
                actions.append((job_id, "requeued"))
                if enqueue is not None and await enqueue(job_id, job["kind"]):
                    actions.append((job_id, "reenqueued"))
        elif await db_recover_expired(
            job_id,
            attempt,
            now=moment,
            new_status=JOB_STATUS_INTERRUPTED,
            message="Processing was interrupted. Please try again.",
            error="interrupted",
        ):
            actions.append((job_id, "interrupted"))
    return actions


async def recovery_loop(
    enqueue: Enqueue,
    stop: asyncio.Event,
    interval: float | None = None,
    local_target: Callable[[], str | None] | None = None,
) -> None:
    """Run the prepared sweep and :func:`reconcile_jobs` now and then
    periodically until *stop*.

    The two run as independent loops, so a slow hand-off (e.g. a stalled
    broker) never delays reservation expiry and cleanup, and vice versa.
    """
    period = JOB_RECOVERY_INTERVAL_SECONDS if interval is None else interval

    async def sweep() -> None:
        # Prepared reservations: expire overdue ones and retry pending
        # cleanups (restart-safe: runs at startup and every pass).
        from workers.api import routes_audio_import
        from workers.api.prepared_storage import sweep_prepared

        swept = await sweep_prepared(routes_audio_import.STORAGE_DIR)
        if swept:
            logger.info("Prepared reservation sweep: %s", swept)

    async def reconcile() -> None:
        actions = await reconcile_jobs(enqueue, local_target=local_target() if local_target else None)
        if actions:
            logger.info("Job recovery actions: %s", actions)

    async def periodically(name: str, step: Callable[[], Awaitable[None]]) -> None:
        while not stop.is_set():
            try:
                await step()
            except Exception:  # noqa: BLE001 - keep sweeping on transient errors
                logger.exception("Job %s pass failed", name)
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(stop.wait(), timeout=period)

    await asyncio.gather(periodically("prepared sweep", sweep), periodically("recovery", reconcile))
