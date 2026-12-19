"""Attempt-fenced runner shared by both audio job contracts.

Used identically by the bounded local executor (development) and the Celery
tasks (production):

1. **Claim** — ``queued -> processing`` compare-and-set that increments the
   attempt number and grants this worker a lease.  Redelivered, duplicate or
   replayed messages fail the claim and do no work.
2. **Monitor** — while the blocking pipeline runs in a worker thread, an
   asyncio task renews the lease (heartbeat) and polls the durable
   cancellation flag.  Heartbeats continue during long non-interruptible
   inference, so recovery never mistakes a live job for a dead one.
3. **Execute** — pipeline stages observe a cooperative cancellation check
   (checkpoints, managed subprocesses).  Stage updates are fenced; if the
   lease was taken over, the stale attempt stops.
4. **Publish** — only after the worker thread has returned.  The terminal
   write is fenced by attempt + lease owner, so a stale attempt can never
   publish, and ``cancelled`` is recorded only after execution has stopped.
   On graceful shutdown the job is handed back to ``queued`` instead.
"""

from __future__ import annotations

import asyncio
import contextlib
import functools
import json
import logging
import os
import shutil
import socket
import threading
import time
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from workers.api.db import (
    JOB_KIND_AUDIO_IMPORT,
    JOB_KIND_LEGACY,
    JOB_STATUS_CANCELLED,
    JOB_STATUS_COMPLETED,
    JOB_STATUS_FAILED,
    JOB_STATUS_INTERRUPTED,
    JOB_STATUS_PROCESSING,
    JOB_STATUS_QUEUED,
    db_claim_job,
    db_fenced_finish,
    db_fenced_update,
    db_get_job,
    db_mark_delivered,
    db_renew_lease,
    db_transition_job,
)
from workers.api.host_capacity import admission, model_slot
from workers.api.snapshot_budget import DISK_HINT
from workers.astra.access import options as astra_options
from workers.astra.pipeline import enhance
from workers.audio_analysis.audio_import import (
    STAGE_MESSAGES,
    STAGE_PROGRESS,
    AudioImportError,
    AudioToMidiService,
    UploadedAudioService,
    YouTubeAudioService,
    normalize_clip,
    timeline_track_to_dict,
)
from workers.audio_analysis.managed_process import JobCancelled, cancellation_scope
from workers.audio_analysis.resource_budget import effective_max_processing
from workers.audio_analysis.stem_review import check_mix

logger = logging.getLogger("piano.job_runner")

JOB_LEASE_SECONDS = float(os.getenv("JOB_LEASE_SECONDS", "60"))
JOB_HEARTBEAT_SECONDS = float(os.getenv("JOB_HEARTBEAT_SECONDS", "15"))
JOB_CONTROL_POLL_SECONDS = float(os.getenv("JOB_CONTROL_POLL_SECONDS", "0.5"))
# Global bound on concurrently processing jobs across all workers/processes.
JOB_MAX_PROCESSING = int(os.getenv("JOB_MAX_PROCESSING", "1"))
# Total executions of one job (every claim is an attempt, however it ended).
JOB_MAX_ATTEMPTS = int(os.getenv("JOB_MAX_ATTEMPTS", "2"))
# Cooperative runtime limit of one attempt; below Celery's soft time limit
# (workers/celery_app.py), which stays only a backstop.
JOB_MAX_RUNTIME_SECONDS = float(os.getenv("JOB_MAX_RUNTIME_SECONDS", "1200"))
EXHAUSTED_MESSAGE = "Processing was interrupted too many times. Please try again."
TIME_LIMIT_MESSAGE = "Processing took too long and was stopped. Please try a shorter recording."

# Service singletons are not job state; tests replace them with controlled
# fakes.  Job truth lives exclusively in the database.
youtube_audio_service = YouTubeAudioService()
uploaded_audio_service = UploadedAudioService()
audio_to_midi_service = AudioToMidiService()


def default_worker_id() -> str:
    return f"{socket.gethostname()}:{os.getpid()}:{uuid.uuid4().hex[:8]}"


class JobControl:
    """Thread-safe stop signal; the first reason wins."""

    def __init__(self) -> None:
        self._event = threading.Event()
        self.reason: str | None = None
        self._lock = threading.Lock()

    def stop(self, reason: str) -> None:
        with self._lock:
            if self.reason is None:
                self.reason = reason
                self._event.set()

    def is_set(self) -> bool:
        return self._event.is_set()


class LeaseLost(JobCancelled):
    """Raised when this attempt no longer owns the job."""


@dataclass
class Attempt:
    job: dict[str, Any]
    number: int
    worker_id: str
    control: JobControl = field(default_factory=JobControl)

    @property
    def job_id(self) -> str:
        return str(self.job["id"])

    @property
    def attempt_dir(self) -> Path:
        # Each attempt writes into its own directory, so a stale attempt can
        # never clobber the artifacts a newer attempt publishes.
        return Path(self.job["jobDir"]) / f"attempt-{self.number}"

    async def stage(self, stage: str, message: str | None = None) -> None:
        if self.control.is_set():
            raise JobCancelled("Job stopped.")
        ok = await db_fenced_update(
            self.job_id,
            self.number,
            self.worker_id,
            stage=stage,
            progress=STAGE_PROGRESS.get(stage, 0),
            message=message or STAGE_MESSAGES.get(stage, stage.replace("_", " ").title()),
        )
        if not ok:
            self.control.stop("lease_lost")
            raise LeaseLost("Lease lost.")

    async def run_blocking(self, fn: Callable[..., Any], *args: Any, **kwargs: Any) -> Any:
        """Run *fn* in a worker thread under this attempt's cancellation scope.

        The await returns only after the thread has finished, so callers know
        execution has actually stopped before they publish anything.  If the
        awaiting task is cancelled (shutdown), the thread is asked to stop
        cooperatively and is still awaited to its real end — a cancelled
        ``await`` is never taken as evidence that native work stopped.
        """
        check = self.control.is_set

        def scoped() -> Any:
            with cancellation_scope(check):
                return fn(*args, **kwargs)

        thread = asyncio.ensure_future(asyncio.to_thread(scoped))
        try:
            return await asyncio.shield(thread)
        except asyncio.CancelledError:
            self.control.stop("shutdown")
            await _await_uncancellable(thread)
            raise


Executor = Callable[[Attempt], Awaitable[dict[str, Any]]]


async def run_job(
    job_id: str,
    *,
    worker_id: str | None = None,
    stop_event: threading.Event | None = None,
) -> str:
    """Run one durable job to an outcome. Safe to call for any delivery.

    Returns ``missing``, ``not_claimable``, ``busy``, ``completed``,
    ``failed``, ``cancelled``, ``released``, ``lease_lost`` or
    ``interrupted`` (no attempts left).
    """
    job = await db_get_job(job_id)
    if job is None:
        return "missing"
    executor = _EXECUTORS.get(job["kind"])
    if executor is None:
        return "not_claimable"
    # Record the delivery first: a consumed message that could not claim
    # (busy) is re-handed-off by recovery instead of being duplicated now.
    await db_mark_delivered(job_id)

    worker = worker_id or default_worker_id()
    # D6: never claim past the box's real memory — effective_max_processing
    # only ever lowers JOB_MAX_PROCESSING, and only once a backend's actual
    # cost has been measured; until then this is JOB_MAX_PROCESSING itself.
    outcome, number = await db_claim_job(
        job_id,
        worker,
        JOB_LEASE_SECONDS,
        max_processing=effective_max_processing(JOB_MAX_PROCESSING),
        max_attempts=JOB_MAX_ATTEMPTS,
    )
    if outcome == "exhausted":
        await db_transition_job(
            job_id,
            {JOB_STATUS_QUEUED},
            JOB_STATUS_INTERRUPTED,
            stage="interrupted",
            progress=100,
            message=EXHAUSTED_MESSAGE,
            error="interrupted",
        )
        return JOB_STATUS_INTERRUPTED
    if outcome != "claimed" or number is None:
        return outcome

    claimed = await db_get_job(job_id) or job
    attempt = Attempt(job=claimed, number=number, worker_id=worker)
    if not claimed.get("jobDir"):
        # Never run without an isolated job directory (no artifacts in CWD).
        attempt.control.stop("invalid")
        await db_fenced_finish(
            job_id,
            number,
            worker,
            JOB_STATUS_FAILED,
            stage="failed",
            progress=100,
            message="Job has no working directory; please resubmit.",
            error="missing job directory",
        )
        return JOB_STATUS_FAILED

    monitor_stop = asyncio.Event()
    monitor = asyncio.create_task(_monitor(attempt, stop_event, monitor_stop))
    published: dict[str, Any] | None = None
    error: BaseException | None = None
    cancelled_by_caller = False
    try:
        async with model_slot(attempt.control.is_set):
            with admission(Path(claimed["jobDir"]), job=claimed) as enough:
                if not enough:
                    raise AudioImportError(DISK_HINT)
                published = await executor(attempt)
    except JobCancelled:
        pass
    except asyncio.CancelledError:
        # Shutdown of the hosting task: run_blocking already waited for the
        # thread; hand the job back instead of abandoning it.
        cancelled_by_caller = True
        attempt.control.stop("shutdown")
        _uncancel_current()
    except Exception as exc:  # noqa: BLE001 - job boundary records any failure
        logger.exception("Job %s attempt %s failed", job_id, number)
        error = exc
    finally:
        # Execution has really stopped here; only now stop heartbeating.
        monitor_stop.set()
        await _await_uncancellable(monitor)

    result = await _publish(attempt, job["kind"], published, error, stop_event)
    if cancelled_by_caller:
        raise asyncio.CancelledError
    return result


async def _publish(
    attempt: Attempt,
    kind: str,
    published: dict[str, Any] | None,
    error: BaseException | None,
    stop_event: threading.Event | None,
) -> str:
    """Record the outcome of a finished attempt (fenced, cancellation-aware)."""
    job_id, number, worker = attempt.job_id, attempt.number, attempt.worker_id
    control = attempt.control
    if control.reason is None and stop_event is not None and stop_event.is_set() and published is None:
        control.stop("shutdown")

    reason = control.reason
    if reason == "lease_lost":
        return "lease_lost"
    if reason == "cancel_requested":
        return await _finish_cancelled(attempt)
    if reason == "time_limit":
        target, fields = (
            JOB_STATUS_FAILED,
            {"stage": "failed", "progress": 100, "message": TIME_LIMIT_MESSAGE, "error": TIME_LIMIT_MESSAGE},
        )
        success = JOB_STATUS_FAILED
    elif reason == "shutdown":
        target, fields = (
            JOB_STATUS_QUEUED,
            {"stage": "queued", "progress": 0, "message": "Server restarted; the job will resume."},
        )
        success = "released"
    elif error is not None or published is None:
        message = _failure_message(kind, error)
        # The client only sees a generic message for unexpected errors, so the
        # traceback has to reach the server log or the failure is undiagnosable.
        if error is not None and not isinstance(error, AudioImportError):
            logger.error("Job %s attempt %s failed", job_id, number, exc_info=error)
        target, fields = JOB_STATUS_FAILED, {"stage": "failed", "progress": 100, "message": message, "error": message}
        success = JOB_STATUS_FAILED
    else:
        target, fields = (
            JOB_STATUS_COMPLETED,
            {
                "stage": "completed",
                "progress": 100,
                "message": STAGE_MESSAGES["completed"],
                **published,
            },
        )
        success = JOB_STATUS_COMPLETED

    if await db_fenced_finish(job_id, number, worker, target, **fields):
        return success
    # The fenced update matched nothing: either a cancellation request was
    # accepted before it (it wins), or this attempt lost its lease.
    latest = await db_get_job(job_id)
    if (
        latest is not None
        and latest["status"] == JOB_STATUS_PROCESSING
        and latest["attempts"] == number
        and latest["leaseOwner"] == worker
        and latest.get("cancelRequestedAt")
    ):
        return await _finish_cancelled(attempt)
    return "lease_lost"


async def _finish_cancelled(attempt: Attempt) -> str:
    ok = await db_fenced_finish(
        attempt.job_id,
        attempt.number,
        attempt.worker_id,
        JOB_STATUS_CANCELLED,
        stage="cancelled",
        progress=100,
        message="Audio import cancelled.",
        error="cancelled",
    )
    return JOB_STATUS_CANCELLED if ok else "lease_lost"


def _uncancel_current() -> None:
    task = asyncio.current_task()
    if task is not None:
        task.uncancel()


async def _await_uncancellable(future: asyncio.Future[Any]) -> None:
    """Wait until *future* is done even if the waiting task is cancelled."""
    while not future.done():
        try:
            await asyncio.wait({future})
        except asyncio.CancelledError:
            _uncancel_current()


def _failure_message(kind: str, error: BaseException | None) -> str:
    if isinstance(error, AudioImportError):
        return str(error) or "Audio import failed."
    if kind == JOB_KIND_LEGACY and error is not None:
        return f"{type(error).__name__}: {error}"
    return "Transcription failed."


async def _monitor(attempt: Attempt, stop_event: threading.Event | None, monitor_stop: asyncio.Event) -> None:
    """Heartbeat the lease and translate durable requests into stop signals.

    Runs until *monitor_stop* is set, which happens only after the attempt's
    execution has really ended — the attempt keeps its lease while it still
    occupies resources, also after a stop/cancel request and even if this
    task is cancelled (e.g. during shutdown).  It is stopped by flag, never
    cancelled in the middle of a database call.
    """
    control = attempt.control
    time_limit = time.monotonic() + JOB_MAX_RUNTIME_SECONDS
    next_beat = time.monotonic() + JOB_HEARTBEAT_SECONDS
    lease_lost = False
    while not monitor_stop.is_set():
        try:
            with contextlib.suppress(TimeoutError):
                await asyncio.wait_for(monitor_stop.wait(), timeout=JOB_CONTROL_POLL_SECONDS)
            if monitor_stop.is_set() or lease_lost:
                continue
            if stop_event is not None and stop_event.is_set():
                control.stop("shutdown")
            job = await db_get_job(attempt.job_id)
            if (
                job is None
                or job["status"] != JOB_STATUS_PROCESSING
                or job["attempts"] != attempt.number
                or job["leaseOwner"] != attempt.worker_id
            ):
                control.stop("lease_lost")
                lease_lost = True
                continue
            if job.get("cancelRequestedAt"):
                control.stop("cancel_requested")
            if time.monotonic() >= time_limit:
                control.stop("time_limit")
            if time.monotonic() >= next_beat:
                if not await db_renew_lease(attempt.job_id, attempt.number, attempt.worker_id, JOB_LEASE_SECONDS):
                    control.stop("lease_lost")
                    lease_lost = True
                    continue
                next_beat = time.monotonic() + JOB_HEARTBEAT_SECONDS
        except asyncio.CancelledError:
            # Keep the lease alive until execution has really ended.
            _uncancel_current()
            control.stop("shutdown")
        except Exception:  # noqa: BLE001 - transient DB errors; the lease bounds the damage
            logger.warning("Job %s monitor tick failed", attempt.job_id, exc_info=True)


# ---------------------------------------------------------------------------
# Executors
# ---------------------------------------------------------------------------


async def execute_audio_import(attempt: Attempt) -> dict[str, Any]:
    job = attempt.job
    job_id = attempt.job_id
    cancel_check = attempt.control.is_set
    work_dir = attempt.attempt_dir
    work_dir.mkdir(parents=True, exist_ok=True)

    clip = normalize_clip(job.get("clipStart"), job.get("clipEnd"))
    if job.get("sourceType") == "youtube":
        await attempt.stage("downloading_audio")
        wav_path = await attempt.run_blocking(
            youtube_audio_service.extract_audio, job.get("filePath") or "", work_dir, cancel_check, clip=clip
        )
    else:
        source_path = Path(job.get("filePath") or "")
        content = source_path.read_bytes() if source_path.is_file() else b""
        await attempt.stage("validating_audio")
        wav_path = await attempt.run_blocking(
            uploaded_audio_service.prepare_upload,
            job.get("fileName") or "audio",
            content,
            work_dir,
            cancel_check,
            clip=clip,
        )

    if job.get("runDemucs"):
        await attempt.stage("separating_stems", "Разделяем инструменты и распознаём партии")
    else:
        await attempt.stage("transcribing_melody")
    result = await attempt.run_blocking(
        check_mix,
        audio_to_midi_service,
        str(wav_path),
        job_id,
        work_dir,
        bool(job.get("runDemucs")),
        cancel_check,
        backend="ensemble"
        if astra_options(job.get("backend"))
        else job["backend"]
        if job.get("backend") in {"piano_transcription", "transkun", "compare", "ensemble"}
        else "auto",
    )
    if astra_options(job.get("backend")):
        await enhance(attempt, wav_path, result)
    await attempt.stage("cleaning_midi")
    output_midi = work_dir / "output.mid"
    source_midi = Path(result.midi_path)
    if source_midi.exists() and source_midi.resolve() != output_midi.resolve():
        shutil.copyfile(source_midi, output_midi)
    elif not output_midi.exists():
        raise AudioImportError("Transcription failed to create a MIDI file.")

    await attempt.stage("building_timeline_track")
    payload = {
        "jobId": job_id,
        "midiUrl": f"/api/files/{job_id}/output.mid",
        "timelineTrack": timeline_track_to_dict(result.timeline_track),
        "analysis": result.analysis,
    }
    (work_dir / "result.json").write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")
    return {"result": json.dumps(payload), "job_path": str(output_midi)}


async def execute_legacy_audio_job(attempt: Attempt) -> dict[str, Any]:
    from workers.audio_analysis.audio_pipeline import create_audio_job, write_job

    job = attempt.job
    work_dir = attempt.attempt_dir
    work_dir.mkdir(parents=True, exist_ok=True)
    output_path = work_dir / "audio-job.json"
    pipeline_job = await attempt.run_blocking(
        functools.partial(
            create_audio_job,
            Path(job.get("filePath") or ""),
            mock_transcription=False,
            run_demucs=bool(job.get("runDemucs")),
            work_dir=work_dir / "work",
            real_transcription=True,
            backend=job.get("backend") or "auto",
            cancel_check=attempt.control.is_set,
        )
    )
    if pipeline_job.status != "ready_for_review":
        raise AudioImportError("No musical events were detected in this audio.")
    await attempt.run_blocking(write_job, pipeline_job, output_path)
    return {
        "job_path": str(output_path),
        "backend": pipeline_job.environment.get("transcriptionBackend", "unknown"),
    }


_EXECUTORS: dict[str, Executor] = {
    JOB_KIND_AUDIO_IMPORT: lambda attempt: execute_audio_import(attempt),
    JOB_KIND_LEGACY: lambda attempt: execute_legacy_audio_job(attempt),
}
