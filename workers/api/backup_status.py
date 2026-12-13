"""Read only the public health fields of the production Mac's local backup."""

import json
import time
from pathlib import Path


def snapshot_status(root: Path) -> dict | None:
    if root != Path.home() / "piano-trainer":
        return None
    try:
        data = json.loads((root.parent / ".piano-snapshots/status.json").read_bytes())
        state = data["state"]
        if state not in ("ok", "low-space", "queue-active", "failed"):
            raise ValueError
        last = int(data.get("last") or 0)
        if state == "ok" and not 0 <= time.time() - last <= 36 * 3600:
            state = "stale"
        return {"state": state, "last": last, "retained": int(data.get("retained", 0))}
    except (ValueError, KeyError, TypeError, OSError, OverflowError):
        return {"state": "unavailable"}
