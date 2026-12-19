"""An end-to-end control for Arranger. Input is frozen *measured* local analysis."""

import hashlib
import json
from functools import partial
from pathlib import Path

from ..client import ROOT
from .audio import mix
from .listening import ROLES, length, read_events, recognition
from .multipass import heard
from .workshop import ARRANGEMENT, payload

DIGEST = "e56e00f78817acdee17fc49bccb23bad963e3363826b8196daac31383598a870"


def local():
    raw = Path(__file__).with_name("reference-local.json").read_bytes()
    if hashlib.sha256(raw).hexdigest() != DIGEST:
        raise ValueError("Unverified test data")
    return json.loads(raw)


def versions(mode, observations):
    for start in range(0, len(observations), 3):
        batch = []
        for row in observations[start : start + 3]:
            i = row["i"]
            ms = length(mix(i))
            text = (
                f"Create an intermediate two-hand piano miniature lasting {ms} ms from automatic musical analysis. "
                "The estimates contain errors. Choose the primary melody, keep its pitches, attacks, rests and lengths. "
                "Compose a fresh left-hand bass and flowing accompaniment. No doubling of the tune. "
                "Left pitches 36..59, right above. Use dynamics. Max two simultaneous notes per hand including holds. "
                "No duplicate pitches while held. Reach and jumps within 9 semitones. Do not shift the start. "
                "Output all notes [MIDI pitch, absolute onset ms, duration ms, hand 0 left or 1 right, velocity 1..127]. "
                "Estimated tempo in quarter notes per minute, notes [pitch, attack ms, length ms, suggested role], "
                "chords [name,start ms,end ms]. "
                + json.dumps({k: row[k] for k in ("tempo", "events", "chords")}, separators=(",", ":"))
            )
            batch.append((mode, i, payload(text, ARRANGEMENT, limit=2900), partial(heard, ms)))
        yield batch


def controls():
    measurements = local()
    yield from versions("local_arrange", measurements)
    ledger = ROOT / "pilot.json"
    rows = json.loads(ledger.read_text()) if ledger.exists() else {}
    alternate = []
    for row in measurements:
        i = row["i"]
        source = rows.get(f"five1/vision/{i}", {}).get("result")
        if not source:
            continue
        events = {"events": [[p, t, d, ROLES.index(h)] for p, t, d, h in source]}
        validated = read_events(length(mix(i)), events)["result"]
        alternate.append(dict(row, events=validated))
    yield from versions("vision_arrange", alternate)
    for a in range(0, len(measurements), 3):
        yield [recognition("chart", i) for i in range(a, a + 3)]
