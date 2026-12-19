"""Full-song continuation. Only originally composed files, no CLI file uploads."""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np

from tools.astra_lab import client
from tools.astra_lab.protocol import ceiling
from workers.astra.analysis import harmony, join, windows
from workers.astra.contract import arranger, vision

from .songs import SONGS, wav

# Entire experiment, including earlier phases. The final allowance was rounded down.
CAP = min(50_000_000, 15_903_920 + 34_090_000)
STYLES = ("flow", "pulse", "sparse")


def ledger():
    return json.loads((client.ROOT / "pilot.json").read_text())


def key(i, mode, j):
    return f"song16/{i}/{mode}/{j}"


def batches(secret, jobs):
    for start in range(0, len(jobs), 3):
        batch = jobs[start : start + 3]
        if not secret:
            print("dry", batch[0][0], sum(ceiling(row[1]) for row in batch) / 1e6)
            continue
        result = client._batch(secret, client.ROOT, batch, CAP)
        for op, row in result.items():
            print(op, row["status"], row.get("seconds"), row.get("reserved"), flush=True)
        if any(r["status"] not in ("ok", "invalid") for r in result.values()):
            raise SystemExit("transport stop")


def run(enabled, mode, source):
    secret = None
    if enabled:
        if not any(k.startswith("five1/") for k in ledger()):
            raise SystemExit("previous budget required")
        secret = client.keychain()
        if not secret:
            raise SystemExit("key unavailable")
    for i, s in enumerate(SONGS):
        data = wav(i)
        x = np.frombuffer(data[44:], dtype="<i2").astype(float) / 32768
        chunks = list(windows(round(s.seconds * 1000)))
        if mode == "vision":
            jobs = [(key(i, mode, w.index), *vision(x, w)) for w in chunks]
        else:
            rows = ledger()
            if hashlib.sha256(data).digest() != hashlib.sha256((source / f"{i}.wav").read_bytes()).digest():
                raise SystemExit("different audio")
            local = json.loads((source / f"{i}.local.json").read_text())
            groups = []
            for w in chunks:
                row = rows[key(i, "vision", w.index)]
                if row["status"] == "ok":
                    groups.append(row["result"])
                else:
                    groups.append([[p, t - w.lo, d, r] for p, t, d, r in local["events"] if w.lo <= t < w.hi])
            notes, _ = join(chunks, groups)
            jobs = [
                (key(i, mode, w.index), *arranger(notes, w, local["tempo"], STYLES[i], 1, 9, harmony(local["chords"])))
                for w in chunks
            ]
        batches(secret, jobs)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--send-synthetic", action="store_true")
    parser.add_argument("--stage", choices=("vision", "arrange"), default="vision")
    parser.add_argument("--local", type=Path)
    args = parser.parse_args()
    run(args.send_synthetic, args.stage, args.local)
