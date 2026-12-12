"""Storage admission and a cross-process transcription slot for the two Mac agents."""

from __future__ import annotations

import asyncio
import os
import shutil
import sys
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from pathlib import Path

from workers.audio_analysis.managed_process import JobCancelled


def capacity(path: Path = Path("storage"), reserve: int = 0) -> dict[str, int | bool]:
    floor = max(0, int(os.getenv("PIANO_DISK_RESERVE_MB", "2048" if sys.platform == "darwin" else "0")))
    while not path.exists() and path != path.parent:
        path = path.parent
    free = shutil.disk_usage(path).free
    return {
        "freeMiB": free // (1024 * 1024),
        "reserveMiB": floor,
        "available": os.access(path, os.W_OK) and free >= (floor * 1024 * 1024 + reserve),
    }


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
