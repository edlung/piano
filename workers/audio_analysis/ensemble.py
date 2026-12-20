"""Conservative two-pass piano consensus and a reversible seconds/beat map."""

from __future__ import annotations

from bisect import bisect_right
from pathlib import Path
from statistics import median
from typing import Any

from workers.audio_analysis.performance_analysis import separate_hands


def silent_tail(path: str) -> float | None:
    """Start (seconds) of at least 200 ms of digital silence, never a quiet decay."""
    try:
        import numpy as np
        import soundfile as sf

        with sf.SoundFile(path) as audio:
            end = len(audio)
            # Bound both reads and allocation even for long stereo recordings.
            block = min(audio.samplerate, 65536)
            for _ in range(8):
                if end <= 0 or block <= 0:
                    break
                first = max(0, end - block)
                audio.seek(first)
                samples = audio.read(end - first, dtype="float64", always_2d=True)
                if len(samples) != end - first:
                    return None
                active = np.flatnonzero(np.any(samples != 0, axis=1))
                if len(active):
                    edge = first + int(active[-1]) + 1
                    return edge / audio.samplerate if len(audio) - edge >= audio.samplerate / 5 else None
                end = first
    except (OSError, RuntimeError, ValueError, ImportError):
        return None
    return None


def octave_shadows(notes: list[Any], single: set, bpm: float) -> set:
    """Flag likely overtones only in corroborated, simultaneous piano chords.

    A two-note octave alone is never evidence of an error. Require a shared
    release with the bass in a dense voicing or two independently confirmed
    octaves below a quieter, shorter third. All exclusions remain reversible.
    """
    shadows = set()
    span = bpm * 0.075 / 60
    ordered = sorted(notes, key=lambda n: n.start)
    # Bounded lookups even on a dense performance.
    agreed: dict[int, list[Any]] = {}
    for note in ordered:
        if note.id not in single:
            agreed.setdefault(note.pitch, []).append(note)
    starts = {key: [a.start for a in group] for key, group in agreed.items()}

    def near(pitch: int, at: float):
        if pitch in starts:
            i = bisect_right(starts[pitch], at + span) - 1
            if i >= 0 and starts[pitch][i] >= at - span:
                return agreed[pitch][i]
        return None

    for n in ordered:
        if n.id not in single or n.duration < 2 * span:
            continue
        low = near(n.pitch - 12, n.start)
        if low is None or n.velocity > low.velocity + 3:
            continue
        bass = near(n.pitch - 24, n.start)
        if (
            bass
            and n.velocity < min(bass.velocity, low.velocity)
            and low.duration <= n.duration < bass.duration
            and n.start + n.duration <= bass.start + bass.duration
        ):
            shadows.add(n.id)
            continue
        end = n.start + n.duration
        if abs(end - low.start - low.duration) > span:
            continue
        upper = [near(n.pitch + step, n.start) for step in range(1, 4)]
        if not any(u and u.velocity >= n.velocity + 8 and abs(end - u.start - u.duration) <= span for u in upper):
            continue
        if any(near(key, n.start) for key in range(low.pitch + 1, n.pitch)):
            shadows.add(n.id)
    return shadows


def recurring_octaves(notes: list[Any], single: set, bpm: float) -> set:
    """Look for a repeated upper partial tied to a corroborated chord.

    Never act on a bare octave, a staggered attack, an isolated chord or
    a clearly independent sustained voice. The source stays in filteredPrimary.
    """
    if not single or bpm <= 0:
        return set()
    confirmed: dict[int, list[Any]] = {}
    for n in sorted(notes, key=lambda item: item.start):
        if n.id not in single:
            confirmed.setdefault(n.pitch, []).append(n)
    times = {k: [n.start for n in v] for k, v in confirmed.items()}
    tolerance = 0.04 * bpm / 60

    def aligned(pitch: int, at: float):
        offsets = times.get(pitch, [])
        pos = bisect_right(offsets, at + tolerance) - 1
        if pos >= 0 and abs(offsets[pos] - at) <= tolerance:
            return confirmed[pitch][pos]
        return None

    groups: dict[int, list[Any]] = {}
    for n in notes:
        if n.id not in single or aligned(n.pitch, n.start):
            continue
        low = aligned(n.pitch - 12, n.start)
        if not low or abs(n.velocity - low.velocity) > 6:
            continue
        if n.duration > 2.5 * low.duration + tolerance or n.duration < tolerance:
            continue
        # Wide two-hand voicings can have a distant bass, or a stronger
        # neighbouring melody above an octave of the bass. For the latter,
        # require a brief third and matching release of bass and partial.
        witnesses = (n.pitch - k for k in range(1, 33) if k not in (12, 24))
        covered = any(aligned(p, n.start) for p in witnesses)
        if not covered and abs(n.duration - low.duration) <= 2 * tolerance:
            upper = (aligned(n.pitch + k, n.start) for k in range(1, 5))
            covered = any(u and u.velocity >= n.velocity + 5 and u.duration < n.duration for u in upper)
        if not covered:
            continue
        groups.setdefault(n.pitch, []).append(n)
    result: set[str] = set()
    for group in groups.values():
        if max(n.start for n in group) - min(n.start for n in group) >= bpm / 60:
            result.update(n.id for n in group)
    return result


def consensus(track: Any, merge: bool, note_type: Any, *, silent_from: float | None = None) -> None:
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
    # Both timelines still use the primary model's linear beat clock here.
    # Never use the rounded display waveform to infer silence.
    limit = float("inf") if silent_from is None else silent_from * track.analysis["tempo"] / 60
    late = {n.id for n in track.notes if n.id in single and n.start >= limit}
    if late:
        info["silentTail"] = sorted(late)
    shadows = octave_shadows(track.notes, single, track.analysis["tempo"])
    echoes = recurring_octaves(track.notes, single, track.analysis["tempo"])
    if echoes:
        info["recurringOctaves"] = sorted(echoes)
        shadows |= echoes
    if shadows:
        info["octaveShadows"] = sorted(shadows)
        for key in shadows:
            risk[key] = max(75, risk[key])
    rejected = suspect | late | shadows
    kept = [n for n in track.notes if n.id not in rejected]
    if not kept:
        kept = list(track.notes)
    removed = len(track.notes) - len(kept)
    if removed:
        # A merged take must still let the player audition and restore a
        # quiet octave or fifth. Keep the attack, not the original audio.
        retained = {n.id for n in kept}
        info["filteredPrimary"] = [
            dict(id=n.id, pitch=n.pitch, start=n.start, duration=n.duration, velocity=n.velocity, hand=n.hand)
            for n in track.notes
            if n.id not in retained
        ]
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
        spans = occupied.setdefault(item["pitch"], [])
        start = item["start"]
        if start >= limit:
            continue
        index = bisect_right(spans, (start, float("inf")))
        if index and spans[index - 1][1] > start:
            continue
        if index < len(spans) and spans[index][0] < start + item["duration"]:
            continue
        spans.insert(index, (start, start + item["duration"]))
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
    comparison = data.get("comparison", {})
    for key in ("alternateOnly", "filteredPrimary"):
        for entry in comparison.get(key, []):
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
