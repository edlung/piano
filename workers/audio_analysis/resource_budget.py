"""Memory-aware admission control (D6).

``resource_metrics.py`` measures what one stage actually cost; this module is
what reads those measurements back and lets them lower
``JOB_MAX_PROCESSING`` — the global cap on concurrently processing jobs — so
that a box's real memory, not a guess, decides how many heavy jobs may run at
once. It never raises the operator's configured cap, and it never invents a
number: before any job has been measured, or on a platform with no memory
figure available, admission is exactly the count-based check it always was.

Each completed job's heaviest stage (the worst of its own peak RSS and its
children's, across every stage — melody, bass, chords, Demucs, …) is appended
to a small rolling history per backend, persisted to a JSON file so the
figure survives a restart and is shared by every worker process on the box.
"""

from __future__ import annotations

import json
import logging
import os
from pathlib import Path

logger = logging.getLogger("piano.resource_budget")

__all__ = [
    "STATS_PATH",
    "record_job_cost",
    "learned_peak_rss_bytes",
    "memory_budget_bytes",
    "effective_max_processing",
]

# Overridable by tests the same way db.py's SQLITE_PATH is: assign a fresh
# path before the test, restore it after.
STATS_PATH = Path("storage/resource_budget.json")

# Samples kept per backend.  Bounded so one backend that ran long ago, or
# briefly misbehaved, does not keep shaping admission forever; recent enough
# to reflect the box's current models and load.
_HISTORY_LIMIT = 20

_MEMINFO_PATH = "/proc/meminfo"

# Headroom for the rest of the process (the web server, the DB connection
# pool) and the OS — a budget sized at 100 % of RAM would admit jobs that
# individually fit but collectively swap the box to a crawl.
_DEFAULT_BUDGET_FRACTION = 0.6


def _read_meminfo_total_bytes() -> int | None:
    try:
        with open(_MEMINFO_PATH, encoding="ascii") as handle:
            for line in handle:
                if line.startswith("MemTotal:"):
                    return int(line.split()[1]) * 1024
    except (OSError, ValueError, IndexError):
        return None
    return None


def memory_budget_bytes() -> int | None:
    """How much total RSS the processing pool may use.

    ``AUDIO_JOBS_MEMORY_BUDGET_BYTES``, when set, always wins — an operator
    who knows the box's real constraints (a container limit /proc/meminfo
    cannot see, memory shared with other services) overrides the guess below
    it. Otherwise a fraction of total system memory, read once from
    /proc/meminfo. ``None`` — never a made-up number — when neither source is
    available, e.g. a platform without /proc.
    """
    configured = os.getenv("AUDIO_JOBS_MEMORY_BUDGET_BYTES")
    if configured:
        try:
            return int(configured)
        except ValueError:
            logger.warning("AUDIO_JOBS_MEMORY_BUDGET_BYTES=%r is not an integer; ignoring", configured)
    total = _read_meminfo_total_bytes()
    if total is None:
        return None
    return int(total * _DEFAULT_BUDGET_FRACTION)


def _load() -> dict[str, list[int]]:
    try:
        with open(STATS_PATH, encoding="utf-8") as handle:
            data = json.load(handle)
    except (OSError, ValueError):
        return {}
    if not isinstance(data, dict):
        return {}
    stats: dict[str, list[int]] = {}
    for backend, samples in data.items():
        if not isinstance(backend, str) or not isinstance(samples, list):
            continue
        stats[backend] = [int(value) for value in samples if isinstance(value, (int, float)) and value > 0]
    return stats


def _save(stats: dict[str, list[int]]) -> None:
    try:
        STATS_PATH.parent.mkdir(parents=True, exist_ok=True)
        STATS_PATH.write_text(json.dumps(stats), encoding="utf-8")
    except OSError:
        # Admission falls back to the count-based check; losing one sample
        # of history is not worth failing the job over.
        logger.warning("could not persist resource budget stats to %s", STATS_PATH, exc_info=True)


def record_job_cost(backend: str | None, peak_rss_bytes: int | None) -> None:
    """Remember what one job actually cost, for future admission decisions.

    Best-effort and silent on failure: a job's own outcome never depends on
    whether this write succeeds.
    """
    if not backend or not peak_rss_bytes or peak_rss_bytes <= 0:
        return
    stats = _load()
    samples = stats.setdefault(backend, [])
    samples.append(int(peak_rss_bytes))
    del samples[:-_HISTORY_LIMIT]
    _save(stats)


def learned_peak_rss_bytes() -> int | None:
    """The heaviest a job has actually measured recently, across all backends.

    The worst case rather than one backend's own figure: which backend the
    *next* queued job will pick is not decided until it runs, so admission
    has to plan for whichever backend has been most expensive lately.
    Returns ``None`` until at least one job has been measured.
    """
    stats = _load()
    samples = [value for values in stats.values() for value in values]
    if not samples:
        return None
    return max(samples)


def effective_max_processing(configured_max: int) -> int:
    """How many jobs may process at once, right now.

    Starts from *configured_max* (the operator's ceiling, i.e.
    ``JOB_MAX_PROCESSING``) and only ever lowers it, never raises it, and
    only once both a memory budget and a measured typical cost exist. Before
    any job has been measured, or without a memory figure, this returns
    *configured_max* unchanged — an unmeasured number is not a basis for a
    stricter limit than the operator already asked for.
    """
    if configured_max <= 1:
        return configured_max
    budget = memory_budget_bytes()
    typical = learned_peak_rss_bytes()
    if not budget or not typical:
        return configured_max
    derived = max(1, budget // typical)
    return min(configured_max, derived)
