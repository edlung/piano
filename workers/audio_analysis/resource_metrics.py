"""Per-backend duration, RSS and RTF measurement (D6).

The decision says the resource cost of heavy work is determined per backend and
per device, not fixed by a guess: "Duration, RSS и RTF определяются отдельно по
backend и CPU/GPU".  This module is the measurement, and it is deliberately
small:

* wall-clock duration of a measured block;
* resident set size before and after it, plus the process high-water mark, so a
  model that allocates and frees still shows what it needed;
* real-time factor — processing seconds per second of audio, which is the
  number that says whether a backend can keep up at all.

Nothing here enforces a limit.  Admission control decides what may run (see
``workers/api/job_runner``); these numbers are what such a decision needs, and
without them any memory budget would be invented rather than measured.
"""

from __future__ import annotations

import contextlib
import os
import time
from collections.abc import Iterator
from dataclasses import asdict, dataclass, field
from typing import Any

__all__ = ["StageMetrics", "measure", "read_peak_rss_bytes", "read_rss_bytes"]

_STATUS_PATH = "/proc/self/status"


def _read_proc_status_kb(key: str) -> int | None:
    try:
        with open(_STATUS_PATH, encoding="ascii") as handle:
            for line in handle:
                if line.startswith(key):
                    return int(line.split()[1]) * 1024
    except (OSError, ValueError, IndexError):
        return None
    return None


def read_rss_bytes() -> int | None:
    """Resident set size of this process right now, or None if unavailable."""
    value = _read_proc_status_kb("VmRSS:")
    if value is not None:
        return value
    try:
        import resource

        # ru_maxrss is a high-water mark, not the current size, but on a
        # platform without /proc it is the only number available.
        usage = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    except (ImportError, OSError):
        return None
    return int(usage) * (1 if os.uname().sysname == "Darwin" else 1024)


def read_peak_rss_bytes() -> int | None:
    """High-water mark of this process's resident set size."""
    value = _read_proc_status_kb("VmHWM:")
    if value is not None:
        return value
    try:
        import resource

        usage = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    except (ImportError, OSError):
        return None
    return int(usage) * (1 if os.uname().sysname == "Darwin" else 1024)


def _children_peak_rss_bytes() -> int | None:
    """High-water mark of reaped child processes (ffmpeg, demucs, …)."""
    try:
        import resource

        usage = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
    except (ImportError, OSError):
        return None
    return int(usage) * (1 if os.uname().sysname == "Darwin" else 1024)


@dataclass
class StageMetrics:
    """What one measured block of work cost."""

    label: str
    backend: str | None = None
    device: str | None = None
    audio_seconds: float | None = None
    seconds: float = 0.0
    rtf: float | None = None
    rss_before_bytes: int | None = None
    rss_after_bytes: int | None = None
    rss_delta_bytes: int | None = None
    peak_rss_bytes: int | None = None
    children_peak_rss_bytes: int | None = None
    failed: bool = False
    extra: dict[str, Any] = field(default_factory=dict)

    def as_dict(self) -> dict[str, Any]:
        return asdict(self)

    def summary(self) -> str:
        """One line for a stage note: what it took, in plain numbers."""
        parts = [f"{self.label}: {self.seconds:.2f} s"]
        if self.backend:
            parts.append(f"backend={self.backend}")
        if self.device:
            parts.append(f"device={self.device}")
        if self.rtf is not None:
            parts.append(f"RTF={self.rtf:.2f}")
        if self.peak_rss_bytes is not None:
            parts.append(f"peak RSS={self.peak_rss_bytes / (1024 * 1024):.0f} MiB")
        if self.rss_delta_bytes is not None:
            parts.append(f"ΔRSS={self.rss_delta_bytes / (1024 * 1024):+.0f} MiB")
        if self.failed:
            parts.append("failed")
        return " · ".join(parts)


@contextlib.contextmanager
def measure(
    label: str,
    *,
    backend: str | None = None,
    device: str | None = None,
    audio_seconds: float | None = None,
) -> Iterator[StageMetrics]:
    """Measure a block of work.

    The metrics object is yielded immediately and filled in on exit, so the
    caller can attach it to a job stage before the work starts and read the
    numbers afterwards — including when the work raised.

    >>> with measure("melody", backend="librosa", audio_seconds=30) as m:
    ...     pass
    >>> m.seconds >= 0
    True
    """
    metrics = StageMetrics(
        label=label,
        backend=backend,
        device=device,
        audio_seconds=audio_seconds,
        rss_before_bytes=read_rss_bytes(),
    )
    started = time.perf_counter()
    try:
        yield metrics
    except BaseException:
        metrics.failed = True
        raise
    finally:
        metrics.seconds = time.perf_counter() - started
        metrics.rss_after_bytes = read_rss_bytes()
        metrics.peak_rss_bytes = read_peak_rss_bytes()
        metrics.children_peak_rss_bytes = _children_peak_rss_bytes()
        if metrics.rss_before_bytes is not None and metrics.rss_after_bytes is not None:
            metrics.rss_delta_bytes = metrics.rss_after_bytes - metrics.rss_before_bytes
        if metrics.audio_seconds and metrics.audio_seconds > 0:
            metrics.rtf = metrics.seconds / metrics.audio_seconds
