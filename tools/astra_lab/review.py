"""Offline score cards and blinded MIDI trials. Never uploads recordings."""

import argparse
import json
import random
import statistics
from pathlib import Path

import mido

from .client import ROOT
from .edition import DEMO, events, trial
from .fixtures import GROUPS, NAMES, score
from .measure import metrics
from .phrase import render
from .protocol import REVISION


def summarize(rows, start, stop):
    out = {}
    for group in ("all", *GROUPS):
        indices = [i for i in range(start, stop) if group in ("all", GROUPS[i % 4])]
        selected = [rows[NAMES[i]] for i in indices if NAMES[i] in rows]
        if not selected:
            continue
        meta = {"cases": len(selected), "ok": sum(r["status"] == "ok" for r in selected)}
        meta["seconds"] = round(sum(r.get("elapsed", r.get("seconds", 0)) for r in selected), 2)
        meta["reservedUSD"] = sum(r.get("reserved", 0) for r in selected) / 1000000
        for threshold in ("50", "100"):
            data = [r["metrics"][threshold] for r in selected if "metrics" in r]
            if not data:
                continue

            def total(field, values=data):
                return sum(v[field] for v in values)

            hit = total("hits")
            t = {
                "hits": hit,
                "ref": total("ref"),
                "pred": total("pred"),
                "octaves": total("octaves"),
                "precision": round(hit / max(1, total("pred")), 4),
                "recall": round(hit / max(1, total("ref")), 4),
                "f1": round(2 * hit / max(1, total("pred") + total("ref")), 4),
            }
            for field in ("medianMs", "releaseMs"):
                observed = [r[field] for r in data if r[field] is not None]
                t[field] = statistics.median(observed) if observed else None
            for role in ("lead", "bass", "pad"):
                t[role] = [
                    total(role),
                    sum(
                        1
                        for i in indices
                        if "metrics" in rows.get(NAMES[i], {})
                        for event in score(i)[0]
                        if event[3] == role
                    ),
                ]
            meta[threshold] = t
        out[group] = meta
    return out


def midi(path, events):
    # 1000 ticks per second for exact millisecond round-trips, common dynamics.
    out = mido.MidiFile(type=1, ticks_per_beat=600)
    meta = mido.MidiTrack()
    meta.append(mido.MetaMessage("set_tempo", tempo=600000, time=0))
    out.tracks.append(meta)
    for side in (0, 1):
        track = mido.MidiTrack()
        track.name = ("Right Hand", "Left Hand")[side]
        messages = []
        for p, t, length, role, *_ in events:
            if side != int(role in ("left", "bass")):
                continue
            messages.extend([(t, 1, p), (t + length, 0, p)])
        prev = 0
        for time, on, n in sorted(messages):
            track.append(
                mido.Message(
                    "note_on" if on else "note_off", note=n, velocity=75 if on else 0, channel=side, time=time - prev
                )
            )
            prev = time
        out.tracks.append(track)
    out.save(str(path))


def review(folder):
    methods = {}
    for mode in ("A", "B"):
        path = folder / (mode + ".jsonl")
        rows = [json.loads(line) for line in path.read_text().splitlines()]
        if [r["case"] for r in rows] != NAMES:
            raise ValueError("Incomplete local run")
        methods[mode] = {r["case"]: r for r in rows}
    ledger = ROOT / "pilot.json"
    receipts = json.loads(ledger.read_text()) if ledger.is_file() else {}
    for mode in "CDE":
        methods[mode] = {
            name: receipts[f"{REVISION}/{mode}/{i}"]
            for i, name in enumerate(NAMES)
            if f"{REVISION}/{mode}/{i}" in receipts
        }
        for i, name in enumerate(NAMES):
            if name in methods[mode] and "metrics" not in methods[mode][name]:
                methods[mode][name]["metrics"] = metrics(i, [])
    report = {
        mode: {"pilot": summarize(data, 0, 12), "held": summarize(data, 12, 36)} for mode, data in methods.items()
    }
    (folder / "metrics.json").write_text(json.dumps(report, indent=2) + "\n")
    patch = receipts.get(f"{REVISION}/edit/-1", {})
    if patch.get("status") == "ok":
        candidate = trial(patch["result"])
        midi(folder / "before.mid", events(DEMO))
        midi(folder / "proposal.mid", events(candidate))
    phrase = receipts.get(f"{REVISION}/phrase/-1", {})
    if phrase.get("status") == "ok":
        before, after = render(phrase["result"])
        midi(folder / "phrase-before.mid", before)
        midi(folder / "phrase-after.mid", after)
    blind = folder / "blind"
    blind.mkdir(mode=0o700)
    key = {}
    for i, name in enumerate(NAMES):
        profiles = [mode for mode, data in methods.items() if data.get(name, {}).get("status") == "ok"]
        random.SystemRandom().shuffle(profiles)
        for j, mode in enumerate(profiles):
            row = methods[mode][name]
            dest = f"{i:02d}-{j}.mid"
            key[dest] = mode
            midi(blind / dest, row.get("events", row.get("result")))
    (folder / "blind-key.json").write_text(json.dumps(key))
    print(len(key), "synthetic MIDI files, answer key outside playback folder")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    review(parser.parse_args().folder)
