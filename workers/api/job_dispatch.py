"""Hand durable jobs to the deployment's executor under an explicit policy.

``JOB_EXECUTOR`` selects the policy (default: ``celery`` when
``APP_ENV=production``, otherwise ``auto``):

* ``celery`` — production contract.  Jobs run only on Celery workers, never
  inside the API process.  If the broker is unreachable the job stays durably
  ``queued`` (``enqueued_at`` NULL) and the periodic recovery sweep hands it
  off once the broker is back; a job that cannot be scheduled within
  ``JOB_QUEUE_MAX_WAIT_SECONDS`` fails with a clear error.
* ``auto`` — development: Celery when a broker is reachable, otherwise the
  bounded in-process executor (no Redis required).
* ``local`` — the bounded in-process executor only.

The job row always exists before hand-off, and ``enqueued_at`` is recorded
*before* the message is sent, so every delivery is ordered after it and the
recovery sweep can tell an outstanding message from a consumed or lost one.

Broker calls are bounded: each waits at most ``BROKER_CALL_TIMEOUT_SECONDS``
and only one is outstanding per process, so a stalled broker (accepting
connections but never answering) cannot hang a request, the recovery sweep
or pile up blocked threads.  A send whose outcome is unknown keeps its
``enqueued_at`` and is re-sent by recovery as a lost message.
"""

from __future__ import annotations

import asyncio
import contextlib
import os
import threading
import time
import uuid
from collections.abc import Callable
from typing import Any, Literal

from workers.api.db import JOB_KIND_AUDIO_IMPORT, db_clear_enqueued, db_mark_enqueued
from workers.api.local_executor import local_executor

APP_ENV = os.getenv("APP_ENV", os.getenv("ENVIRONMENT", "development"))
CELERY_ENABLED = os.getenv("CELERY_ENABLED", "1") not in ("0", "false", "no")
JOB_EXECUTOR = (os.getenv("JOB_EXECUTOR", "") or ("celery" if APP_ENV == "production" else "auto")).strip().lower()
if JOB_EXECUTOR not in {"celery", "auto", "local"}:
    raise RuntimeError(f"JOB_EXECUTOR must be celery, auto or local (got {JOB_EXECUTOR!r})")

_CELERY_PROBE_TTL_SECONDS = 30.0
_celery_probe: tuple[float, bool] | None = None
BROKER_CALL_TIMEOUT_SECONDS = float(os.getenv("BROKER_CALL_TIMEOUT_SECONDS", "8"))
_broker_slot = threading.Semaphore(1)


class BrokerBusy(Exception):
    """An earlier broker call is still outstanding (the broker is stalled)."""


async def _broker_call(fn: Callable[..., Any], *args: Any, **kwargs: Any) -> Any:
    """Run a blocking broker call in its own thread, bounded and single-flight.

    Raises :class:`BrokerBusy` without calling *fn* while an earlier call is
    still running, and ``TimeoutError`` when this call does not finish within
    ``BROKER_CALL_TIMEOUT_SECONDS`` (its thread then ends with the client's
    socket timeout and frees the slot).
    """
    if not _broker_slot.acquire(blocking=False):
        raise BrokerBusy
    loop = asyncio.get_running_loop()
    done: asyncio.Future[Any] = loop.create_future()

    def settle(setter: Callable[[Any], None], value: Any) -> None:
        if not done.done():
            setter(value)

    def run() -> None:
        try:
            result = fn(*args, **kwargs)
        except BaseException as exc:  # noqa: BLE001 - handed to the awaiting caller
            with contextlib.suppress(RuntimeError):  # caller's loop already closed
                loop.call_soon_threadsafe(settle, done.set_exception, exc)
        else:
            with contextlib.suppress(RuntimeError):
                loop.call_soon_threadsafe(settle, done.set_result, result)
        finally:
            _broker_slot.release()

    threading.Thread(target=run, name="broker-call", daemon=True).start()
    return await asyncio.wait_for(done, BROKER_CALL_TIMEOUT_SECONDS)


Dispatch = Literal["dispatched", "deferred", "rejected"]


def uses_local_executor() -> bool:
    """Whether this process may run jobs in its own bounded executor."""
    return JOB_EXECUTOR in {"auto", "local"}


def local_target() -> str | None:
    """Dispatch target naming this process's in-memory queue (if any)."""
    if not uses_local_executor() or local_executor.instance_id is None:
        return None
    return f"local:{local_executor.instance_id}"


def _probe_celery() -> bool:
    try:
        from workers.celery_app import app

        conn = app.connection()
        conn.ensure_connection(max_retries=1, timeout=2)
        conn.release()
        return True
    except Exception:
        return False


async def celery_available() -> bool:
    """Whether a Celery broker is reachable (probe cached briefly, off-loop)."""
    global _celery_probe
    if not CELERY_ENABLED or JOB_EXECUTOR == "local":
        return False
    now = time.monotonic()
    if _celery_probe is not None and now - _celery_probe[0] < _CELERY_PROBE_TTL_SECONDS:
        return _celery_probe[1]
    available = await probe_broker()
    _celery_probe = (now, available)
    return available


async def probe_broker() -> bool:
    """Bounded, uncached broker reachability check."""
    try:
        return bool(await _broker_call(_probe_celery))
    except (BrokerBusy, TimeoutError):
        return False


def _mark_unavailable() -> None:
    global _celery_probe
    _celery_probe = (time.monotonic(), False)


def _forget_probe() -> None:
    global _celery_probe
    _celery_probe = None


async def _send_celery(job_id: str, kind: str) -> bool:
    from workers.tasks import process_audio_import_job, process_audio_job

    task_fn = process_audio_import_job if kind == JOB_KIND_AUDIO_IMPORT else process_audio_job
    task_id = uuid.uuid4().hex
    if not await db_mark_enqueued(job_id, task_id=task_id, target="celery"):
        return False  # no longer queued (cancelled/claimed) — nothing to send
    try:
        await _broker_call(task_fn.apply_async, kwargs={"job_id": job_id}, task_id=task_id)
    except TimeoutError:
        # Outcome unknown: keep enqueued_at; recovery re-sends it as lost.
        _mark_unavailable()
        return False
    except Exception:
        await db_clear_enqueued(job_id)
        _forget_probe()
        return False
    return True


async def enqueue_job(job_id: str, kind: str) -> Dispatch:
    """Hand a queued job to an executor according to ``JOB_EXECUTOR``.

    Returns ``dispatched``, ``deferred`` (production broker unavailable — the
    job stays queued and recovery re-dispatches it) or ``rejected`` (the
    local queue is full).
    """
    if JOB_EXECUTOR != "local" and await celery_available() and await _send_celery(job_id, kind):
        return "dispatched"
    if JOB_EXECUTOR == "celery":
        return "deferred"
    target = local_target()
    if target is None:
        return "rejected"
    if not await db_mark_enqueued(job_id, target=target):
        return "dispatched"  # no longer queued; nothing to run
    if await local_executor.try_submit(job_id, kind):
        return "dispatched"
    await db_clear_enqueued(job_id)
    return "rejected"


async def recovery_enqueue(job_id: str, kind: str) -> bool:
    """Enqueue adapter for the recovery sweep."""
    return await enqueue_job(job_id, kind) == "dispatched"


async def revoke_queued_task(task_id: str) -> None:
    """Best-effort, bounded removal of a not-yet-started Celery message.

    Revoke only drops a message that has not started; it never stops a
    running task (that is what cooperative cancellation is for).  The durable
    claim already prevents a cancelled job from running.
    """
    if not task_id or not CELERY_ENABLED or JOB_EXECUTOR == "local":
        return
    with contextlib.suppress(Exception):
        from workers.celery_app import app

        await _broker_call(app.control.revoke, task_id, terminate=False)
