"""Owned-process supervisor for managed job subprocesses (stdlib only).

Started by :func:`workers.audio_analysis.managed_process.run_managed` as the
leader of a fresh session/process group::

    python -I process_supervisor.py <lifeline-fd> <grace-seconds> -- <command...>

Responsibilities — the job-owned resource boundary:

* becomes a child *subreaper* (Linux), so descendants orphaned by the command
  are re-parented here instead of escaping to init;
* runs the command in its own process group and waits for it;
* on SIGTERM from the parent (cancellation/timeout), on parent death (the
  lifeline pipe reaches EOF — also after SIGKILL of the API/Celery worker) and
  after the command exits normally, terminates every *live* process it owns
  (same process group, plus any descendants that changed group), politely
  first and with SIGKILL after the grace period;
* reaps everything it owns, so finished members never linger as zombies.

Liveness ignores zombies (state ``Z``/``X``): an exited process holds no CPU or
memory, only an exit status awaiting its reaper.

Exit status: the command's return code, ``128 + signal`` when the command was
killed by a signal, or 125 when the supervisor itself could not run it.
"""

from __future__ import annotations

import contextlib
import os
import select
import signal
import subprocess
import sys
import time

PR_SET_CHILD_SUBREAPER = 36
POLL_SECONDS = 0.05
KILL_WAIT_SECONDS = 10.0


def _become_subreaper() -> None:
    with contextlib.suppress(Exception):
        import ctypes

        libc = ctypes.CDLL(None, use_errno=True)
        libc.prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0)


def _proc_table() -> dict[int, tuple[str, int, int]]:
    """pid -> (state, ppid, pgrp) for every visible process (Linux /proc)."""
    table: dict[int, tuple[str, int, int]] = {}
    if not sys.platform.startswith("linux"):
        # ps appears in its own snapshot. Exclude this already-reaped helper
        # or every liveness check would discover another phantom child.
        with subprocess.Popen(["ps", "-axo", "pid=,ppid=,pgid=,stat="], stdout=subprocess.PIPE, text=True) as helper:
            stdout, _ = helper.communicate()
        for line in stdout.splitlines():
            pid, ppid, pgid, state = line.split()
            if int(pid) != helper.pid:
                table[int(pid)] = (state[0], int(ppid), int(pgid))
        return table
    for entry in os.listdir("/proc"):
        if not entry.isdigit():
            continue
        try:
            with open(f"/proc/{entry}/stat", "rb") as handle:
                raw = handle.read().decode("utf-8", "replace")
        except OSError:
            continue
        fields = raw[raw.rfind(")") + 2 :].split()
        if len(fields) < 3:
            continue
        table[int(entry)] = (fields[0], int(fields[1]), int(fields[2]))
    return table


def owned_live_pids(root: int) -> set[int]:
    """Live (non-zombie) processes owned by *root*: its group or its subtree."""
    table = _proc_table()
    owned = {pid for pid, (_, _, pgrp) in table.items() if pgrp == root}
    # Descendants that moved to another group/session are still owned.
    frontier = [root]
    while frontier:
        parent = frontier.pop()
        for pid, (_, ppid, _) in table.items():
            if ppid == parent and pid not in owned:
                owned.add(pid)
                frontier.append(pid)
    owned.discard(root)
    return {pid for pid in owned if table.get(pid, ("X",))[0] not in ("Z", "X")}


def _reap_all() -> dict[int, int]:
    """Reap every exited child (including adopted orphans); pid -> status."""
    reaped: dict[int, int] = {}
    while True:
        try:
            pid, status = os.waitpid(-1, os.WNOHANG)
        except ChildProcessError:
            return reaped
        if pid == 0:
            return reaped
        reaped[pid] = status


def _signal_all(pids: set[int], signum: int) -> None:
    for pid in pids:
        with contextlib.suppress(ProcessLookupError, PermissionError):
            os.kill(pid, signum)


def terminate_owned(root: int, grace: float, reaped: dict[int, int]) -> None:
    """Stop every owned live process: SIGTERM, wait *grace*, then SIGKILL."""
    live = owned_live_pids(root)
    if not live:
        reaped.update(_reap_all())
        return
    _signal_all(live, signal.SIGTERM)
    deadline = time.monotonic() + grace
    while time.monotonic() < deadline:
        reaped.update(_reap_all())
        live = owned_live_pids(root)
        if not live:
            return
        time.sleep(POLL_SECONDS)
    deadline = time.monotonic() + KILL_WAIT_SECONDS
    while time.monotonic() < deadline:
        live = owned_live_pids(root)
        if not live:
            break
        _signal_all(live, signal.SIGKILL)
        reaped.update(_reap_all())
        time.sleep(POLL_SECONDS)
    reaped.update(_reap_all())


def main(argv: list[str]) -> int:
    if len(argv) < 4 or argv[2] != "--":
        print("usage: process_supervisor.py <lifeline-fd> <grace> -- <command...>", file=sys.stderr)
        return 125
    lifeline = int(argv[0])
    grace = float(argv[1])
    command = argv[3:]
    me = os.getpid()

    stop_requested = False

    def on_stop(signum, frame):  # noqa: ARG001
        nonlocal stop_requested
        stop_requested = True

    signal.signal(signal.SIGTERM, on_stop)
    signal.signal(signal.SIGINT, on_stop)
    _become_subreaper()

    try:
        child = subprocess.Popen(command, stdin=subprocess.DEVNULL)
    except OSError as exc:
        print(f"managed command failed to start: {exc}", file=sys.stderr)
        return 127 if isinstance(exc, FileNotFoundError) else 125

    reaped: dict[int, int] = {}
    exit_status: int | None = None
    while True:
        reaped.update(_reap_all())
        if child.pid in reaped:
            exit_status = reaped[child.pid]
            break
        if stop_requested:
            break
        readable, _, _ = select.select([lifeline], [], [], POLL_SECONDS)
        if readable and not os.read(lifeline, 1):
            break  # parent died: lifeline EOF

    # Whatever happened, nothing owned may outlive the supervisor.
    terminate_owned(me, grace, reaped)
    if exit_status is None:
        exit_status = reaped.get(child.pid)
    if exit_status is None:
        return 128 + signal.SIGTERM
    if os.WIFSIGNALED(exit_status):
        return 128 + os.WTERMSIG(exit_status)
    return os.WEXITSTATUS(exit_status)


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
