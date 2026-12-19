"""One-to-one pitch and onset matching, without shifting either recording."""

from collections import Counter
from statistics import median

from .score import ROOTS, tones


def match(reference, notes, tolerance=100):
    # Same-pitch reference attacks are unisons or more than 200 ms apart.
    # Pair the closest eligible attack, never consume the same answer twice.
    free = set(range(len(notes)))
    hits = Counter()
    miss = []
    times = []
    ends = []
    for p, t, d, role in sorted(reference, key=lambda n: n[1]):
        error, j = min(((abs(notes[j][1] - t), j) for j in free if notes[j][0] == p), default=(tolerance + 1, -1))
        if error > tolerance:
            miss.append((p, t))
        else:
            free.remove(j)
            hits[role] += 1
            times.append(error)
            ends.append(abs(notes[j][1] + notes[j][2] - t - d))
    octave = 0
    for p, t in miss:
        j = next((j for j in sorted(free) if abs(notes[j][0] - p) == 12 and abs(notes[j][1] - t) <= tolerance), None)
        if j is not None:
            octave += 1
            free.remove(j)
    result = summary(hits.total(), len(reference), len(notes))
    result.update({k: hits[k] for k in ("lead", "bass", "pad")})
    result.update(octave=octave, onset_ms=median(times) if times else None, release_ms=median(ends) if ends else None)
    return result


def octave_candidates(events):
    """Potential harmonics, using only estimated roles, pitch and onset."""
    return [
        i
        for i, (p, t, d, role) in enumerate(events)
        if role == "pad" and any(h == "bass" and q + 12 == p and abs(s - t) <= 60 for q, s, _, h in events)
    ]


def review(reference, sources):
    results = {}
    for method in ("vision", "chart"):
        notes = sources[method]
        flags = octave_candidates(notes)
        preview = [n for i, n in enumerate(notes) if i not in flags]
        results[method] = dict(indices=flags, preview=match(reference, preview))
    return results


def keypresses(events):
    """An alternate piano-only view of simultaneous unisons from different voices."""
    by_time = {}
    for event in events:
        key = tuple(event[:2])
        if key not in by_time or event[2] > by_time[key][2]:
            by_time[key] = event
    return list(by_time.values())


def summary(ok, reference, output):
    return dict(
        hits=ok,
        reference=reference,
        output=output,
        precision=round(ok / max(1, output), 5),
        recall=round(ok / max(1, reference), 5),
        f1=round(2 * ok / max(1, reference + output), 5),
    )


def pool(rows):
    totals = Counter()
    for row in rows:
        totals.update({k: row[k] for k in ("hits", "reference", "output", "lead", "bass", "pad", "octave")})
    return {**totals, **summary(totals["hits"], totals["reference"], totals["output"])}


def harmony_score(s, clock, chords):
    # At each bar centre use the most recently estimated chord.
    correct = 0
    for bar, symbol in enumerate(s.chords):
        time = s.ms((bar + 0.5) * s.bar)
        candidates = [c for c in chords if c[0] <= time]
        if candidates and candidates[-1][1:] == [ROOTS[symbol[0]], int(symbol.endswith("m"))]:
            correct += 1
    return dict(
        chords=correct,
        tempo=abs(clock.get("bpm", 0) - s.bpm) <= 3,
        meter=clock.get("beats") == s.meter,
        key=clock.get("tonic") == ROOTS[s.key[0]] and clock.get("minor") == int(s.key.endswith("m")),
    )


def arrangement_score(s, notes):
    # Coordinates in real seconds are shared with the recordings.
    melody = [[p, s.ms(t), round(d * s.step), "lead"] for p, t, d in s.lead()]
    left = sorted([n for n in notes if not n[3]], key=lambda n: (n[1], n[0]))
    right = [n for n in notes if n[3]]
    correct = 0
    for p, t, *_ in left:
        k = max(0, min(len(s.chords) - 1, int((t - 200 + 0.5) / (s.step * s.bar))))
        correct += p % 12 in tones(s.chords[k])
    result = match(melody, right)
    return {
        "lead": result["hits"],
        "rh": len(right),
        "lh": len(left),
        "expected": len(melody),
        "exact": len(melody) == len(right)
        and all(
            a[0] == b[0] and abs(a[1] - b[1]) <= 1 and abs(a[2] - b[2]) <= 1
            for a, b in zip(sorted(melody), sorted(right), strict=True)
        ),
        "in_chord": correct,
        "jump": max([abs(n[0] - m[0]) for n, m in zip(left, left[1:], strict=False)] or [0]),
    }
