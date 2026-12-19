"""Use the better qualifying D/E pilot for the independent 24 synthetic excerpts."""

import argparse
import hashlib
import json
from pathlib import Path

from .client import ROOT, execute
from .fixtures import NAMES
from .measure import metrics
from .protocol import REVISION

# These are frozen events and chords from B (local.infer) with estimated beat
# grids from the same waveform via analyze_song. No reference notes are included.
DIGEST = "54be66e17f6debfba8aac5d94763608c5490665b3b68cb802d24c59446d034c1"


def frozen():
    data = Path(__file__).with_name("hypotheses.json").read_bytes()
    if hashlib.sha256(data).hexdigest() != DIGEST:
        raise ValueError("Unknown hypotheses")
    return json.loads(data)


def preferred(receipts, candidates):
    def pooled(rows):
        return 2 * sum(r["hits"] for r in rows) / sum(r["ref"] + r["pred"] for r in rows)

    baseline = [metrics(i, row[0])["100"] for i, row in enumerate(candidates[:12])]
    best = None
    for mode in ("D", "E"):
        rows = [receipts.get(f"{REVISION}/{mode}/{i}", {}) for i in range(12)]
        if any(row.get("status") != "ok" for row in rows):
            continue
        results = [row["metrics"]["100"] for row in rows]
        wins = sum(r["f1"] > b["f1"] for r, b in zip(results, baseline, strict=True))
        # In a near tie retain the variant that does not send audio.
        better = best is None or pooled(results) > best[0] + 0.01
        if better and wins >= 7 and pooled(results) >= pooled(baseline) + 0.01:
            best = (pooled(results), mode)
    return best[1] if best else None


def run(send_synthetic):
    if not send_synthetic:
        print("Offline. Only the selected pilot can be extended. Shared $5 limit.")
        return
    ledger = ROOT / "pilot.json"
    candidates = frozen()
    receipts = json.loads(ledger.read_text()) if ledger.is_file() else {}
    mode = preferred(receipts, candidates)
    if mode is None:
        print("No qualifying pilot")
        return
    for i in range(12, len(NAMES)):
        row = execute(mode, i, consent=True, candidates=candidates[i])
        print(
            json.dumps(
                dict(
                    case=NAMES[i],
                    mode=mode,
                    status=row["status"],
                    scores=row.get("metrics", {}).get("100"),
                    reserved=row.get("reserved"),
                )
            ),
            flush=True,
        )
        if row["status"] not in ("ok", "invalid"):
            break


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--send-synthetic", action="store_true")
    run(parser.parse_args().send_synthetic)
