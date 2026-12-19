"""A four-stage ear test. History contains model estimates for the same item only."""

import json
from functools import partial

from ..client import ROOT
from ..protocol import INT, array, check, record
from .audio import mix
from .listening import EVENTS, FORMAT, TASK, length, read_events, sound
from .score import STUDIES
from .workshop import ARRANGEMENT, payload

CLOCK = record(bpm=INT, beats=INT, tonic=INT, minor=INT, downbeat_ms=INT)
HARMONY = record(chords=array(array(INT)))


def clock(reply):
    check(reply, CLOCK)
    if not (
        20 <= reply["bpm"] <= 300
        and 1 <= reply["beats"] <= 12
        and reply["tonic"] in range(12)
        and reply["minor"] in (0, 1)
        and 0 <= reply["downbeat_ms"] <= 5000
    ):
        raise ValueError("meter")
    return {"result": reply}


def harmony(ms, reply):
    check(reply, HARMONY)
    last = -1
    if not 0 < len(reply["chords"]) <= 60:
        raise ValueError("empty")
    for t, p, m in reply["chords"]:
        if not (last < t < ms and p in range(12) and m in (0, 1)):
            raise ValueError("chord")
        last = t
    return {"result": reply["chords"]}


def heard(ms, reply):
    check(reply, ARRANGEMENT)
    rows = reply["notes"]
    if not rows or any(len(n) != 5 for n in rows):
        raise ValueError("shape")
    for p, t, d, h, v in rows:
        if not (21 <= p <= 108 and 0 <= t < ms and 0 < d <= ms and h in (0, 1) and 1 <= v <= 127):
            raise ValueError("note")
    return {"result": rows}


def role_events(ms, mode, reply):
    output = read_events(ms, reply)
    if any((n[3] == "lead") != (mode == "tune") for n in output["result"]):
        raise ValueError("unexpected part")
    return output


def task(mode, i, history):
    blob = mix(i)
    ms = length(blob)
    intro = (
        f"Listen to the recording. Clip length {ms} ms. All times from absolute file start, "
        "including any initial silence. Use integer pitch classes C=0, C#=1 through B=11, major=0, minor=1. "
    )
    hint = (
        " Previous estimates from the same recording, which may have errors. "
        "Tempo in quarter notes, meter in beats per bar. Chords [onset ms, root class, minor]. "
        "Notes [MIDI pitch, start ms, duration ms, role]. " + json.dumps(history, separators=(",", ":"))
    )
    media = [sound(blob)]
    if mode == "pulse":
        prompt = (
            intro + "Find the quarter note bpm, beats per bar, tonic and mode, and the first downbeat in milliseconds."
        )
        request = payload(prompt, CLOCK, media, limit=1350)
        decode = clock
    elif mode == "chords":
        prompt = (
            intro + "Listen for each harmony. Return chords in order as [onset ms, root class, minor 0 or 1]." + hint
        )
        request = payload(prompt, HARMONY, media, limit=1500)
        decode = partial(harmony, ms)
    elif mode in ("tune", "lower"):
        scope = (
            "Only report the main melody attacks, role 0."
            if mode == "tune"
            else "Only report the bass and additional backing tones. Use roles 1 and 2, omit the lead."
        )
        request = payload(intro + TASK + scope + FORMAT + hint, EVENTS, media)
        decode = partial(role_events, ms, mode)
    elif mode == "ear_arrange":
        prompt = (
            f"Create an intermediate two-hand piano miniature lasting {ms} ms from this musical analysis. "
            "Keep the melody as heard including every pitch, onset, rest and note length. Compose a fresh bass and "
            "flowing accompaniment using your estimated chords. Support the tune, don't double it. "
            "Left hand 36..59, right above it. Shape a phrase with dynamics. At most two simultaneous notes per "
            "hand, no repeated pitches while held. Reach and jumps within 9 semitones. "
            "Return both hands in notes [MIDI pitch, absolute onset ms, duration ms, hand 0 left or 1 right, velocity 1..127]. "
            "Do not shift the start. Use the estimated timing as-is." + hint
        )
        request = payload(prompt, ARRANGEMENT, limit=2900)
        decode = partial(heard, ms)
    else:
        raise ValueError("stage")
    return mode, i, request, decode


def prior(mode, row, ms):
    # Validate the saved answer again before it can become input to a later step.
    value = row["result"]
    if mode == "pulse":
        return clock(value)["result"]
    if mode == "chords":
        return harmony(ms, {"chords": value})["result"]
    roles = {"lead": 0, "bass": 1, "pad": 2}
    entries = [[p, t, d, roles[part]] for p, t, d, part in value]
    role_events(ms, mode, {"events": entries})
    return entries


def stages():
    order = ["pulse", "chords", "tune", "lower", "ear_arrange"]
    for step, mode in enumerate(order):
        ledger = ROOT / "pilot.json"
        rows = json.loads(ledger.read_text()) if ledger.exists() else {}
        for start in range(0, len(STUDIES), 3):
            batch = []
            for i in range(start, start + 3):
                history = {}
                for name in order[:step]:
                    row = rows.get(f"five1/{name}/{i}", {})
                    if row.get("status") == "ok":
                        history[name] = prior(name, row, length(mix(i)))
                if mode == "ear_arrange" and not history.get("tune"):
                    continue
                batch.append(task(mode, i, history))
            if batch:
                yield batch
