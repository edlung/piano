"""Explicit opt-in. Only frozen synthetic fixtures can reach the network."""

import argparse
import asyncio
import json

from .client import execute, keychain
from .fixtures import NAMES
from .protocol import SPECIAL, ceiling, request


async def run(args):
    if not args.send_synthetic:
        print(
            "Offline. Synthetic check, maximum total in USD",
            sum(ceiling(request(mode)) for mode in ("C", *SPECIAL)) / 1_000_000,
        )
        return
    if not keychain():
        print("key_unavailable")
        return
    from .local import infer, model_slot

    passed = True
    for i in range(-1, 36):
        if i == -1:
            modes = ("C", *SPECIAL)
        else:
            if not passed:
                print("Quality stop: synthetic check below 0.5 F1")
                return
            if args.stage == "check" or (i >= 12 and args.stage == "pilot"):
                break
            modes = ("C", "E", "D")
        local = None
        for mode in modes:
            if mode != "C" and mode not in SPECIAL and local is None:
                async with model_slot(lambda: False):
                    local = infer(i)
            row = execute(mode, i, consent=True, candidates=local)
            print(
                json.dumps(
                    dict(
                        case=NAMES[i] if i >= 0 else "check",
                        mode=mode,
                        **{k: v for k, v in row.items() if k != "result"},
                    )
                ),
                flush=True,
            )
            if row["status"] != "ok":
                return
            if i < 0 and mode == "C" and row["metrics"]["100"]["f1"] < 0.5:
                passed = False


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--send-synthetic", action="store_true")
    parser.add_argument("--stage", choices=["check", "pilot", "held"], default="check")
    asyncio.run(run(parser.parse_args()))
