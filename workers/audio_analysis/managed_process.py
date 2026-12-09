"""Cooperative cancellation and owned, managed subprocesses for long audio jobs.

A job installs a cancellation check with :func:`cancellation_scope`; pipeline
stages call :func:`checkpoint` between stages and inside long loops.  The check
travels through a context variable, so deep DSP helpers need no extra
parameters.  Runners install the scope inside the worker thread explicitly.

Managed subprocesses (:func:`run_managed`) run under
``process_supervisor.py``, which leads a fresh process group, adopts orphaned
descendants (Linux subreaper) and holds a *lifeline* pipe to this process:

* output goes to temporary files, so no pipe can fill up and block the child;
* an explicit monotonic timeout is honoured;
* cancellation, timeout, normal command exit and even a SIGKILL of this
  (API/Celery) process all end with every job-owned descendant stopped —
  SIGTERM first, SIGKILL after the grace period — and reaped;
* only the owned group/subtree is signalled, never the calling worker.

``run_managed`` returns or raises only after the owned group has no live
(non-zombie) member and the supervisor has been reaped.

An individual non-interruptible call inside *this* process (for example one
model inference) may finish before cancellation is observed; later stages
never start after it.
"""

from __future__ import annotations

import contextlib
import os
import signal
import subprocess
import sys
import tempfile
import time
from collections.abc import Callable, Iterator
from contextvars import ContextVar
from pathlib import Path

from workers.audio_analysis.process_supervisor import owned_live_pids

CancelCheck = Callable[[], bool]

_current_check: ContextVar[CancelCheck | None] = ContextVar("piano_job_cancel_check", default=None)

SUPERVISOR = Path(__file__).with_name("process_supervisor.py")
# Bytes of stdout/stderr kept for error messages.
OUTPUT_TAIL_BYTES = 64 * 1024
TERMINATE_GRACE_SECONDS = float(os.getenv("MANAGED_TERMINATE_GRACE_SECONDS", "5"))
# Extra time the supervisor gets for SIGKILL escalation and reaping.
SUPERVISOR_EXIT_MARGIN_SECONDS = 15.0
POLL_SECONDS = 0.1


class JobCancelled(RuntimeError):
    """Raised when a running job observes a cancellation/stop request."""


@contextlib.contextmanager
def cancellation_scope(check: CancelCheck | None) -> Iterator[None]:
    """Install *check* as the current job's cancellation check."""
    token = _current_check.set(check)
    try:
        yield
    finally:
        _current_check.reset(token)


def current_cancel_check() -> CancelCheck | None:
    return _current_check.get()


def checkpoint(check: CancelCheck | None = None) -> None:
    """Raise :class:`JobCancelled` if the active (or given) check reports a stop."""
    active = check if check is not None else _current_check.get()
    if active is not None and active():
        raise JobCancelled("Job cancelled.")


def run_managed(
    command: list[str],
    *,
    cancel_check: CancelCheck | None = None,
    timeout: float | None = None,
) -> subprocess.CompletedProcess[str]:
    """Run *command* to completion under cancellation and timeout control.

    Raises ``subprocess.CalledProcessError`` on non-zero exit,
    ``subprocess.TimeoutExpired`` on timeout and :class:`JobCancelled` when the
    cancellation check fires — in every case only after the owned process
    group is empty.
    """
    check = cancel_check if cancel_check is not None else _current_check.get()
    checkpoint(check)
    deadline = time.monotonic() + timeout if timeout is not None else None

    lifeline_read, lifeline_write = os.pipe()  # both ends close-on-exec
    try:
        with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
            try:
                supervisor = subprocess.Popen(
                    [
                        sys.executable,
                        "-I",
                        str(SUPERVISOR),
                        str(lifeline_read),
                        str(TERMINATE_GRACE_SECONDS),
                        "--",
                        *command,
                    ],
                    stdout=out,
                    stderr=err,
                    stdin=subprocess.DEVNULL,
                    pass_fds=(lifeline_read,),
                    start_new_session=True,
                )
            finally:
                os.close(lifeline_read)
            outcome: BaseException | None = None
            try:
                while not _exited(supervisor):
                    if check is not None and check():
                        outcome = JobCancelled("Job cancelled.")
                        break
                    if deadline is not None and time.monotonic() >= deadline:
                        outcome = subprocess.TimeoutExpired(command, timeout or 0.0)
                        break
                    time.sleep(POLL_SECONDS)
            except BaseException as exc:  # e.g. KeyboardInterrupt in the caller
                outcome = exc
            if outcome is not None:
                _stop_group(supervisor)
            _finish_group(supervisor)
            returncode = supervisor.wait()  # reap the owned leader explicitly
            if outcome is not None:
                raise outcome
            stdout = _tail(out)
            stderr = _tail(err)
    finally:
        os.close(lifeline_write)

    if returncode == 127 and "managed command failed to start" in stderr:
        raise FileNotFoundError(command[0])
    if returncode != 0:
        raise subprocess.CalledProcessError(_to_popen_code(returncode), command, stdout, stderr)
    return subprocess.CompletedProcess(command, 0, stdout, stderr)


def _exited(supervisor: subprocess.Popen) -> bool:
    """Check exit without reaping on Linux; retain Popen status on macOS."""
    if not hasattr(os, "waitid"):
        return supervisor.poll() is not None
    result = os.waitid(os.P_PID, supervisor.pid, os.WEXITED | os.WNOHANG | os.WNOWAIT)
    return result is not None


def _stop_group(supervisor: subprocess.Popen) -> None:
    """Ask the owned group to stop; the supervisor escalates and reaps."""
    with contextlib.suppress(ProcessLookupError, PermissionError):
        os.killpg(supervisor.pid, signal.SIGTERM)


def _finish_group(supervisor: subprocess.Popen) -> None:
    """Wait for the supervisor, then verify that nothing owned is still live.

    The supervisor normally leaves the group empty.  If it is stuck or was
    killed, the remaining owned processes are killed here, scoped to the
    group/subtree rooted at the (still unreaped) supervisor pid.
    """
    deadline = time.monotonic() + TERMINATE_GRACE_SECONDS + SUPERVISOR_EXIT_MARGIN_SECONDS
    while not _exited(supervisor) and time.monotonic() < deadline:
        time.sleep(POLL_SECONDS)
    if not _exited(supervisor):
        with contextlib.suppress(ProcessLookupError, PermissionError):
            os.killpg(supervisor.pid, signal.SIGKILL)
    kill_deadline = time.monotonic() + SUPERVISOR_EXIT_MARGIN_SECONDS
    while time.monotonic() < kill_deadline:
        live = owned_live_pids(supervisor.pid) if sys.platform.startswith("linux") else set()
        if not live:
            break
        for pid in live:
            with contextlib.suppress(ProcessLookupError, PermissionError):
                os.kill(pid, signal.SIGKILL)
        time.sleep(POLL_SECONDS)


def _to_popen_code(code: int) -> int:
    return -(code - 128) if code > 128 else code


def _tail(handle) -> str:
    handle.flush()
    size = handle.seek(0, os.SEEK_END)
    handle.seek(max(0, size - OUTPUT_TAIL_BYTES))
    return handle.read().decode("utf-8", errors="replace")
