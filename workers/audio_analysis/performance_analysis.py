"""Keep CC64, propose hand assignments, and align two independent piano passes."""

from __future__ import annotations

from bisect import bisect_left
from collections import defaultdict
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path
from typing import Any

import numpy as np

_capture: ContextVar[list[tuple[float, int]] | None] = ContextVar("sustain", default=None)


@contextmanager
def capture_pedal() -> Iterator[list[tuple[float, int]]]:
    events: list[tuple[float, int]] = []
    token = _capture.set(events)
    try:
        yield events
    finally:
        _capture.reset(token)


def collect_pedal(midi: Any) -> None:
    events = _capture.get()
    if events is None:
        return
    for instrument in midi.instruments:
        if not instrument.is_drum:
            events.extend((point.time, point.value) for point in instrument.control_changes if point.number == 64)


def pedal_curve(events: list[tuple[float, int]], duration: float, bpm: float) -> list[dict]:
    curve = []
    down = False
    for at, value in sorted(set(events)):
        if at < 0 or at >= duration or (value >= 64) == down:
            continue
        down = not down
        curve.append({"beat": round(at * bpm / 60, 6), "value": 127 if down else 0})
    if down:
        curve.append({"beat": round(duration * bpm / 60, 6), "value": 0})
    return curve


def envelope(path: str, bins: int = 480) -> list[int]:
    """Bound memory by the requested resolution and never publish the audio file."""
    if not Path(path).is_file():
        return []
    try:
        import soundfile as sf

        with sf.SoundFile(path) as stream:
            step = max(1, (len(stream) + bins - 1) // bins)
            levels = [
                float(np.max(np.abs(block))) for block in stream.blocks(blocksize=step, dtype="float32") if len(block)
            ]
        peak = max([0.0001, *levels])
        return [round(100 * level / peak) for level in levels]
    except (OSError, RuntimeError, ValueError, ImportError):
        return []


def separate_hands(notes: list[Any], bpm: float) -> None:
    """Use chord gaps and nearby hand positions instead of a constant C4 boundary."""
    anchors = [48.0, 72.0]
    last = -10.0
    start = 0
    while start < len(notes):
        at = notes[start].start * 60 / bpm
        end = start + 1
        while end < len(notes) and notes[end].start * 60 / bpm - at < 0.055:
            end += 1
        if at - last > 1.6:
            anchors = [48.0, 72.0]
        group = sorted(notes[start:end], key=lambda n: n.pitch)
        if len(group) > 16:
            start = end
            continue

        def cost(split: int, group=group, anchors=anchors) -> float:
            score = 0.0
            for side, part in enumerate((group[:split], group[split:])):
                if not part:
                    continue
                low, high = part[0].pitch, part[-1].pitch
                score += 5 * max(0, high - low - 12) + 10 * max(0, len(part) - 5)
                score += abs((low + high) / 2 - anchors[side]) * 0.42
                score += max(0, high - 66 if side == 0 else 53 - low) * 1.4
            if 0 < split < len(group):
                score += 4 - min(12, group[split].pitch - group[split - 1].pitch) * 0.7
            return score

        split = min(range(len(group) + 1), key=cost)
        for side, part in enumerate((group[:split], group[split:])):
            if not part:
                continue
            anchors[side] = 0.3 * anchors[side] + 0.7 * (part[0].pitch + part[-1].pitch) / 2
            for note in part:
                note.hand = "right" if side else "left"
        last = at
        start = end


def compare(primary: Any, alternate: Any) -> dict:
    """One-to-one pitch/onset matches. Never discard an actual played octave."""
    bpm = primary.analysis["tempo"]
    rate = alternate.analysis["tempo"]
    by_pitch: dict[int, list[tuple[float, int]]] = defaultdict(list)
    for i, n in enumerate(alternate.notes):
        by_pitch[n.pitch].append((n.start * 60 / rate, i))
    used: set[int] = set()
    primary_only = []
    suspect = []
    previous: dict[int, tuple[float, int]] = {}
    for note in primary.notes:
        at = note.start * 60 / bpm
        candidates = by_pitch[note.pitch]
        i = bisect_left(candidates, (at - 0.100001, -1))
        matches = []
        while i < len(candidates) and candidates[i][0] <= at + 0.100001:
            time, index = candidates[i]
            if index not in used:
                matches.append((abs(time - at), index))
            i += 1
        if matches:
            used.add(min(matches)[1])
        else:
            primary_only.append(note.id)
            for distance in (7, 12, 19, 24):
                onset, volume = previous.get(note.pitch - distance, (-1, 0))
                if 0 <= at - onset <= 0.065 and note.velocity < volume * 0.94:
                    suspect.append(note.id)
                    break
        previous[note.pitch] = (at, note.velocity)
    return {
        "matched": len(used),
        "primaryOnly": primary_only,
        "suspect": suspect,
        "alternateOnly": [
            {
                "pitch": n.pitch,
                "start": round(n.start * bpm / rate, 6),
                "duration": round(n.duration * bpm / rate, 6),
                "velocity": n.velocity,
                "hand": n.hand,
            }
            for i, n in enumerate(alternate.notes)
            if i not in used
        ],
    }
