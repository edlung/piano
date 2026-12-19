"""Only the fixed synthetic example scores. No user-supplied paths or prompts."""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path

from tools.astra_lab import client
from workers.astra.phrase import Phrase, arrange

from .trial import batches, ledger

EXAMPLES = Path(__file__).resolve().parents[2] / "workers/astra/examples"


def fixed():
    inputs = subprocess.check_output(["node", str(Path(__file__).with_suffix(".mjs"))])
    for row in json.loads(inputs):
        phrase = Phrase.model_validate(row["phrase"])
        digest = hashlib.sha256(phrase.model_dump_json().encode()).hexdigest()[:16]
        yield row["id"], phrase, f"phrase16/{row['id']}/{phrase.action}/{digest}"


def run(send, save, repair=False):
    cases = list(fixed())
    if len(cases) != 15:
        raise RuntimeError("example set changed")
    if save:
        rows = ledger()
        for song in ("pop", "swing", "waltz"):
            edits = []
            for name, phrase, key in cases:
                if name != song:
                    continue
                if rows[key]["status"] == "invalid":
                    key += "/strict"
                plan = rows[key]["result"]
                edits.append(dict(phrase=phrase.model_dump(), plan=plan))
            (EXAMPLES / song / "edits.json").write_text(json.dumps(edits, separators=(",", ":")) + "\n")
        return
    secret = None
    if send:
        rows = ledger()
        if sum(k.startswith(("open16/", "song16/")) for k in rows) != 134:
            raise SystemExit("previous ledger missing")
        secret = client.keychain()
        if not secret:
            raise SystemExit("no access")
    if repair:
        if not send:
            raise SystemExit("explicit --send-synthetic required")
        cases = [
            (name, p, k + "/strict")
            for name, p, k in cases
            if rows.get(k, {}).get("status") == "invalid" and k + "/strict" not in rows
        ]
    batches(secret, [(key, *arrange(phrase)) for _, phrase, key in cases])


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--send-synthetic", action="store_true")
    modes.add_argument("--export", action="store_true")
    parser.add_argument("--repair-invalid", action="store_true")
    args = parser.parse_args()
    run(args.send_synthetic, args.export, args.repair_invalid)
