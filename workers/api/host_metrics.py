"""Lightweight, cached system readings. Never return raw command output."""

import json
import os
import re
import subprocess
import sys
import threading
import time
from typing import Any

_lock = threading.Lock()
_expires = 0.0
_cached: dict[str, Any] = {}


def memory(text: str, total: int) -> dict[str, int]:
    header = re.search(r"page size of (\d+)", text)
    pages = dict(re.findall(r"^Pages (free|inactive|speculative):\s*(\d+)", text, re.M))
    if not header or len(pages) != 3:
        return {}
    available = int(header[1]) * sum(map(int, pages.values()))
    return {"totalMiB": total >> 20, "availableMiB": min(total, available) >> 20}


def snapshot() -> dict[str, Any]:
    global _expires, _cached
    if sys.platform != "darwin":
        return {}
    with _lock:
        if _expires > time.monotonic():
            return _cached.copy()
        result: dict[str, Any] = {}
        try:
            total = os.sysconf("SC_PHYS_PAGES") * os.sysconf("SC_PAGE_SIZE")
            stat = subprocess.check_output(["/usr/bin/vm_stat"], timeout=1, text=True)
            result.update(memory(stat, total))
        except (ValueError, OSError, subprocess.SubprocessError):
            pass
        try:
            raw = subprocess.check_output(
                [sys.executable, "-m", "workers.api.temperature"], text=True, stderr=subprocess.DEVNULL, timeout=2
            )
            data = json.loads(raw)
            if isinstance(data, dict):
                result.update({k: data[k] for k in ("thermal", "cpu", "pmu") if isinstance(data.get(k), (float, int))})
        except (OSError, ValueError, subprocess.SubprocessError):
            pass
        _cached, _expires = result, time.monotonic() + 8
        return result.copy()
