"""Budget shared by the verified snapshot and both Mac import processes."""

from __future__ import annotations

import os
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

MIB = 1024**2
FLOOR = 5 * 1024**3
TREES = ("audio-import", "uploads", "generated")
DISK_HINT = (
    "Мало места для обработки и проверенной копии. Выберите короткий отрывок, "
    "откройте MIDI или отложите импорт. Занятия и экспорт доступны."
)


def protected_database() -> Path | None:
    if os.getenv("APP_ENV") == "test":
        return None
    root = Path.home() / "piano-trainer"
    if Path.cwd() not in (root, root.with_name("piano-trainer-dev")):
        return None
    return root / "storage" / "piano.db"


def required_bytes(db: Path, floor: int = FLOOR) -> int:
    total = db.stat().st_size
    for directory in TREES:
        for p in (db.parent / directory).rglob("*"):
            if not p.is_symlink() and p.is_file():
                total += p.stat().st_size
    wal = db.with_name(db.name + "-wal")
    if wal.exists():
        total += wal.stat().st_size
    return floor + 2 * total + 128 * MIB


def estimate(source_bytes: int = 0, job: dict | None = None) -> int:
    """The source is charged once on intake. The runner sees it already on disk."""
    job = job or {}
    seconds = 600.0
    if job.get("clipEnd") is not None:
        seconds = min(seconds, max(1.0, float(job["clipEnd"]) - float(job.get("clipStart") or 0)))
    if job.get("sourceType") == "youtube":
        source_bytes += 100 * MIB
    # 16 kHz mono PCM + MIDI, notes, analysis and SQLite. Account for both
    # staging and restore copies. The separation pass also produces stereo stems.
    stems = 44100 * 4 * 5 if job.get("runDemucs") else 0
    persistent = source_bytes + 16 * MIB + int(seconds * (32000 + 32768 + stems))
    work = 32 * MIB + int(seconds * (176400 + stems))
    return 3 * persistent + work


@contextmanager
def leases(directory: Path | None, amount: int) -> Iterator[int]:
    """Publish a reservation before checking free space. Each active writer
    counts every other lease. The kernel drops the lock even on process death.
    """
    if directory is None:
        yield 0
        return
    import fcntl
    import tempfile

    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=directory, prefix=".pending-") as token:
        fcntl.flock(token, fcntl.LOCK_EX)
        token.write(str(amount).encode("ascii"))
        token.flush()
        path = directory / ("disk-" + Path(token.name).name)
        os.link(token.name, path)
        try:
            reserved = 0
            for other in directory.glob("disk-.pending-*"):
                if other == path:
                    continue
                try:
                    with other.open("rb") as handle:
                        try:
                            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
                        except BlockingIOError:
                            reserved += int(handle.read())
                except FileNotFoundError:
                    continue
            yield reserved
        finally:
            path.unlink(missing_ok=True)
