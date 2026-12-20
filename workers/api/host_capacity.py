"""Storage admission and a cross-process transcription slot for the two Mac agents."""

from __future__ import annotations

import asyncio
import os
import shutil
import sys
from collections.abc import AsyncIterator, Callable, Iterator
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path

from workers.api.snapshot_budget import MIB, estimate, leases, protected_database, required_bytes
from workers.audio_analysis.managed_process import JobCancelled


def capacity(path: Path = Path("storage"), reserve: int = 0, *, exact: bool = False) -> dict[str, int | bool]:
    floor = max(0, int(os.getenv("PIANO_DISK_RESERVE_MB", "2048" if sys.platform == "darwin" else "0")))
    while not path.exists() and path != path.parent:
        path = path.parent
    free = shutil.disk_usage(path).free
    basic = os.access(path, os.W_OK) and free >= floor * MIB + reserve
    data: dict[str, int | bool] = {"freeMiB": free // MIB, "reserveMiB": floor, "available": basic}
    minimum = floor * MIB
    db = protected_database()
    if db is not None:
        try:
            minimum = required_bytes(db)
        except OSError:
            data.update(snapshotUnknown=True, importReady=False)
        else:
            data.update(
                snapshotMiB=(minimum + MIB - 1) // MIB,
                snapshotReady=free >= minimum,
                importReady=basic and free >= minimum + reserve,
                fullImportReady=basic and free >= minimum + estimate(),
                afterFullImportMiB=(free - minimum - estimate()) // MIB,
            )
    if exact:
        # Only used inside the server. Round solely for display.
        data["headroom"] = free - max(floor * MIB, minimum) - reserve
        data["usable"] = os.access(path, os.W_OK) and not data.get("snapshotUnknown", False)
    return data


def forecast(path: Path, size: int, job: dict) -> dict:
    """Read active reservations without reserving space for a preview."""
    protected = protected_database() is not None
    with leases(shared_directory() if protected else None, 0) as pending:
        budget = capacity(path, pending, exact=True)
        available = int(budget["headroom"])
        if not budget["usable"]:
            return {"ready": False, "unknown": True}

        def cost(seconds: int) -> int:
            return estimate(size, {**job, "clipStart": 0, "clipEnd": seconds}) if protected else size

        duration = int(job["clipEnd"])
        need = cost(duration)
        # Longest usable whole-second clip, including the original source bytes.
        lo, hi = 0, duration
        while lo < hi:
            mid = (lo + hi + 1) // 2
            if cost(mid) <= available:
                lo = mid
            else:
                hi = mid - 1
        return {
            "ready": need <= available,
            "requiredMiB": (need + MIB - 1) // MIB,
            "afterImportMiB": (available - need) // MIB,
            "missingMiB": (max(0, need - available) + MIB - 1) // MIB,
            "shorterSeconds": lo if 3 <= lo < duration else None,
            "duration": duration,
            **({"snapshotMiB": budget["snapshotMiB"]} if "snapshotMiB" in budget else {}),
        }


@contextmanager
def admission(path: Path, size: int = 0, job: dict | None = None) -> Iterator[bool]:
    """The production database and DEV share one volume. Only the Mac agents
    lease the snapshot margin. Other installations keep their configured floor.
    """
    protected = protected_database() is not None
    amount = estimate(size, job) if protected else size
    with leases(shared_directory() if protected else None, amount) as pending:
        data = capacity(path, amount + pending)
        yield bool(data.get("importReady", data["available"]))


def shared_directory() -> Path | None:
    if os.getenv("APP_ENV") == "test" or os.getenv("JOB_EXECUTOR") != "local":
        return None
    if path := os.getenv("PIANO_CAPACITY_DIR"):
        return Path(path)
    return Path.home() / ".piano-capacity" if sys.platform == "darwin" else None


@asynccontextmanager
async def model_slot(
    stopped: Callable[[], bool], *, directory: Path | None = None, priority: bool | None = None
) -> AsyncIterator[None]:
    """Non-blocking flock keeps the lease monitor responsive. Kernel releases on exit.

    Production takes a shared reservation while waiting for the exclusive slot.
    DEV must find both available at once. A running job is never preempted.
    """
    directory = directory or shared_directory()
    if directory is None:
        yield
        return
    import fcntl

    if priority is None:
        priority = os.getenv("APP_ENV") == "production"
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    with (directory / "priority").open("a") as gate, (directory / "inference").open("a") as slot:
        while True:
            if stopped():
                raise JobCancelled()
            try:
                fcntl.flock(gate, (fcntl.LOCK_SH if priority else fcntl.LOCK_EX) | fcntl.LOCK_NB)
                fcntl.flock(slot, fcntl.LOCK_EX | fcntl.LOCK_NB)
                break
            except BlockingIOError:
                if not priority:
                    fcntl.flock(gate, fcntl.LOCK_UN)
                await asyncio.sleep(0.15 if priority else 0.35)
        fcntl.flock(gate, fcntl.LOCK_UN)
        if stopped():
            raise JobCancelled()
        yield
