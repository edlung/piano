"""Separate D/E qualification. Failing audio-only recognition does not test editing."""

import argparse
import asyncio
import json

from .client import execute, keychain
from .fixtures import NAMES
from .measure import metrics


def qualifies(reference, candidate):
    if candidate["status"] != "ok":
        return False
    result = candidate["metrics"]["100"]["f1"]
    return result >= max(0.5, reference["100"]["f1"] - 0.05)


async def run(send_synthetic):
    if not send_synthetic:
        print("Offline. Local synthetic candidates only. Shared $5 limit.")
        return
    if not keychain():
        print("key_unavailable")
        return
    from .local import infer, model_slot

    modes = ["E", "D"]
    for i in range(-1, 12):
        if not modes:
            break
        async with model_slot(lambda: False):
            local = infer(i)
        if not local[0]:
            print("No local notes", i)
            break
        ref = metrics(i, local[0])
        print(json.dumps(dict(case=NAMES[i] if i >= 0 else "check", local=ref["100"])), flush=True)
        for mode in modes.copy():
            row = execute(mode, i, consent=True, candidates=local)
            passed = qualifies(ref, row)
            print(
                json.dumps(
                    dict(
                        mode=mode,
                        status=row["status"],
                        passed=passed,
                        scores=row.get("metrics", {}).get("100"),
                        reserved=row.get("reserved"),
                    )
                ),
                flush=True,
            )
            if row["status"] not in ("ok", "invalid"):
                return
            if row["status"] != "ok" or (i == -1 and not passed):
                modes.remove(mode)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--send-synthetic", action="store_true")
    asyncio.run(run(parser.parse_args().send_synthetic))
