"""Onset, release and role metrics. Match each played key at most once."""

import statistics

from .fixtures import score


def metrics(i, events):
    ref, _ = score(i)
    summary = {}
    for tol in (50, 100):
        free = set(range(len(events)))
        counts = dict.fromkeys(("lead", "bass", "pad"), 0)
        missed = []
        onset = []
        release = []
        for pitch, at, length, role in ref:
            nearest = min(((abs(events[j][1] - at), j) for j in free if events[j][0] == pitch), default=None)
            if nearest and nearest[0] <= tol:
                delta, j = nearest
                free.remove(j)
                counts[role] += 1
                onset.append(delta)
                release.append(abs(events[j][1] + events[j][2] - at - length))
            else:
                missed.append((pitch, at))
        octaves = 0
        for pitch, at in missed:
            hit = next(
                (j for j in sorted(free) if abs(events[j][0] - pitch) == 12 and abs(events[j][1] - at) <= tol), None
            )
            if hit is not None:
                free.remove(hit)
                octaves += 1
        n = len(onset)
        summary[str(tol)] = {
            **counts,
            "hits": n,
            "pred": len(events),
            "ref": len(ref),
            "precision": round(n / max(1, len(events)), 4),
            "recall": round(n / len(ref), 4),
            "f1": round(2 * n / (len(ref) + len(events)), 4),
            "medianMs": statistics.median(onset) if n else None,
            "releaseMs": statistics.median(release) if release else None,
            "octaves": octaves,
        }
    return summary
