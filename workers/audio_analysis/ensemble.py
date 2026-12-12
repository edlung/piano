"""Conservative two-pass piano consensus and a reversible seconds/beat map."""

from __future__ import annotations

from bisect import bisect_right
from pathlib import Path
from statistics import median
from typing import Any

from workers.audio_analysis.performance_analysis import separate_hands


def consensus(track: Any, merge: bool, note_type: Any) -> None:
    info = track.analysis["comparison"]
    suspect = set(info["suspect"])
    single = set(info["primaryOnly"])
    risk = {}
    # Ranking scores, not probabilities calibrated against a labelled corpus.
    for note in track.notes:
        score = 10 if note.id not in single else 78 if note.id in suspect else 40
        risk[note.id] = min(95, score + (8 if note.duration < 0.16 else 0) + (6 if note.velocity < 35 else 0))
    track.analysis["errorRisk"] = risk
    if not merge:
        return
    kept = [n for n in track.notes if n.id not in suspect]
    if not kept:
        kept = list(track.notes)
    removed = len(track.notes) - len(kept)
    extra = 0
    # Ignore a second detection halfway through an already held key.
    occupied: dict[int, list[tuple[float, float]]] = {}
    for note in kept:
        occupied.setdefault(note.pitch, []).append((note.start, note.start + note.duration))
    for spans in occupied.values():
        spans.sort()
    for i, item in enumerate(info["alternateOnly"]):
        if item["velocity"] < 32 or item["duration"] < 0.14:
            continue
        spans = occupied.get(item["pitch"], [])
        start = item["start"]
        index = bisect_right(spans, (start, float("inf")))
        if index and spans[index - 1][1] > start:
            continue
        if index < len(spans) and spans[index][0] < start + item["duration"]:
            continue
        identifier = f"{track.id}-transkun-{i}"
        kept.append(note_type(id=identifier, **item))
        risk[identifier] = 45
        item["addedId"] = identifier
        extra += 1
    track.notes = sorted(kept, key=lambda n: (n.start, n.pitch))
    separate_hands(track.notes, track.analysis["tempo"])
    info["merged"] = {"removed": removed, "added": extra}


def infer_tempo(attacks: list[float], base: float) -> list[tuple[float, float]]:
    """Require several consistent intervals before changing the beat period."""
    grid = [(0.0, base)]
    if not 30 <= base <= 240:
        return grid
    times: list[float] = []
    for t in sorted(attacks):
        if not times or t - times[-1] > 0.075:
            times.append(t)
    # Scaled quarter notes. Resist pauses, tremolos and switches between
    # eighths and quarters. Sparse or irregular playing keeps the global tempo.
    for i in range(0, len(times) - 8, 8):
        values = []
        for j in range(i, i + 8):
            gap = times[j + 1] - times[j]
            fraction = min((0.25, 0.5, 1, 2, 4), key=lambda v: abs(gap * base / 60 - v) / v)
            candidate = 60 * fraction / gap
            if 0.76 * base <= candidate <= 1.28 * base:
                values.append(candidate)
        if len(values) < 6:
            continue
        bpm = round(median(values), 2)
        if sum(abs(v / bpm - 1) < 0.065 for v in values) < 6 or abs(bpm / grid[-1][1] - 1) < 0.055:
            continue
        at = times[i] if i else 0.0
        if at == 0:
            grid[0] = (0.0, bpm)
        else:
            grid.append((at, bpm))
    return grid if len(grid) > 1 else [(0.0, base)]


def apply_tempo(track: Any) -> None:
    data = track.analysis
    bpm = data["tempo"]
    grid = infer_tempo([n.start * 60 / bpm for n in track.notes], bpm)
    if len(grid) < 2:
        return
    seconds = [x for x, _ in grid]
    beats = [0.0]
    for i, (at, _) in enumerate(grid[1:]):
        beats.append(beats[-1] + (at - seconds[i]) * grid[i][1] / 60)

    def convert(raw: float) -> float:
        sec = raw * 60 / bpm
        j = max(0, bisect_right(seconds, sec) - 1)
        return round(beats[j] + (sec - seconds[j]) * grid[j][1] / 60, 6)

    data["tempoEvents"] = [{"beat": round(beat, 6), "bpm": tempo} for beat, (_, tempo) in zip(beats, grid, strict=True)]
    for note in track.notes:
        end = convert(note.start + note.duration)
        note.start = convert(note.start)
        note.duration = round(end - note.start, 6)
    for entry in data.get("comparison", {}).get("alternateOnly", []):
        end = convert(entry["start"] + entry["duration"])
        entry["start"] = convert(entry["start"])
        entry["duration"] = round(end - entry["start"], 6)
    for pedal in data.get("pedal", []):
        pedal["beat"] = convert(pedal["beat"])
    data["durationBeats"] = convert(data["durationBeats"])


def write_timeline(track: Any, path: str) -> None:
    """Export the final merged / tempo-mapped timeline on both piano channels."""
    import mido

    tpb = 480
    midi = mido.MidiFile(type=1, ticks_per_beat=tpb)

    def emit(name: str, events: list) -> None:
        part = midi.add_track(name)
        previous = 0
        for tick, _, message in sorted(events, key=lambda row: row[:2]):
            part.append(message.copy(time=tick - previous))
            previous = tick

    tempo = track.analysis.get("tempoEvents") or [{"beat": 0, "bpm": track.analysis["tempo"]}]
    emit(
        "Tempo",
        [(round(p["beat"] * tpb), 0, mido.MetaMessage("set_tempo", tempo=mido.bpm2tempo(p["bpm"]))) for p in tempo],
    )
    for channel, hand in enumerate(("right", "left")):
        events = [
            (round(e["beat"] * tpb), 1, mido.Message("control_change", channel=channel, control=64, value=e["value"]))
            for e in track.analysis["pedal"]
        ]
        for n in track.notes:
            if n.hand != hand:
                continue
            start = round(n.start * tpb)
            end = max(start + 1, round((n.start + n.duration) * tpb))
            events.append((start, 2, mido.Message("note_on", channel=channel, note=n.pitch, velocity=n.velocity)))
            events.append((end, 0, mido.Message("note_off", channel=channel, note=n.pitch, velocity=0)))
        emit(hand.capitalize(), events)
    midi.save(str(Path(path)))
