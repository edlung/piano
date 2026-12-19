"""Owner-only experiment. No input paths, user recordings or custom prompts."""

import argparse
import json
from pathlib import Path

from .. import client
from ..protocol import ceiling
from .workshop import arranger, read_arrangement

CAP = 50_000_000
PREFIX = "five1"


def plan(stage):
    if stage == "arrange":
        yield [("arrange", 0, arranger(0), read_arrangement)]
        for start in range(1, 13, 3):
            yield [("arrange", i, arranger(i), read_arrangement) for i in range(start, start + 3)]
    else:
        from .listening import experiments

        yield from experiments(stage)


def run(stage, enabled=False):
    path = client.ROOT / "pilot.json"
    if enabled:
        if not path.is_file() or Path.cwd() != Path.home() / "piano-trainer-dev":
            raise SystemExit("DEV ledger required")
        if not any(k.startswith("v1/") for k in json.loads(path.read_text())):
            raise SystemExit("Prior receipts required")
        secret = client.keychain()
        if not secret:
            raise SystemExit("key_unavailable")
    for batch in plan(stage):
        jobs = [(f"{PREFIX}/{name}/{i}", request, read) for name, i, request, read in batch]
        if not enabled:
            print("Offline", jobs[0][0], sum(ceiling(p) for _, p, _ in jobs) / 1e6)
            continue
        receipts = client._batch(secret, client.ROOT, jobs, CAP)
        for key, row in receipts.items():
            print(
                key,
                row["status"],
                row.get("http"),
                row.get("seconds"),
                row.get("reserved"),
                bool(row.get("cached")),
                flush=True,
            )
        if any(r["status"] not in ("ok", "invalid") for r in receipts.values()):
            raise SystemExit("Transport or budget stop")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--stage",
        choices=("arrange", "listen", "pipeline", "mix", "separate", "transfer", "transfer_chart"),
        default="arrange",
    )
    parser.add_argument("--send-synthetic", action="store_true")
    args = parser.parse_args()
    run(args.stage, args.send_synthetic)
