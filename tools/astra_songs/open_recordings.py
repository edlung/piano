"""Evaluation restricted to the three verified openly available recordings.
The server never imports this module. Only charts and note data leave DEV.
"""

import argparse
import hashlib
import json
from pathlib import Path

from tools.astra_lab import client
from workers.astra.analysis import harmony, read_wave, windows
from workers.astra.contract import arranger, vision
from workers.astra.pipeline import merge

from .trial import batches, ledger

# Canonical WAVs in the report, decoded at 16 kHz and stripped of metadata.
ALBUM = {
    "blues": ("bb550307d4c8287e1a763b8911f207f065640218bed69bb083bebf1b93e2971c", "sparse"),
    "funk": ("c0af4e183858a21d54790948c75e03b8a740f75bfcf319e3701cc672bc3c9597", "pulse"),
    "release": ("30fc93b7a2398f4c3658e707450638e03f7b0dc38f0c332a229dd5c27ffc734b", "flow"),
}


def load(folder, song):
    path = folder / (song + ".wav")
    if hashlib.sha256(path.read_bytes()).hexdigest() != ALBUM[song][0]:
        raise ValueError("Unapproved recording")
    return read_wave(path)


def run(folder, stage, consent):
    secret = None
    if consent:
        if sum(k.startswith("song16/") for k in ledger()) != 52:
            raise SystemExit("Previous receipts required")
        secret = client.keychain()
        if not secret:
            raise SystemExit("No DEV access")
    for song, (_, style) in ALBUM.items():
        x = load(folder, song)
        chunks = list(windows(round(len(x) / 16)))
        if stage == "left":
            data = ledger()
            local = json.loads((folder / (song + ".local.json")).read_text())
            heard = {w.index: data[f"open16/{song}/chart/{w.index}"].get("result", []) for w in chunks}
            notes = merge(chunks, local, heard)[0]
        for start in range(0, len(chunks), 3):
            segment = []
            for w in chunks[start : start + 3]:
                if stage == "chart":
                    payload, decode = vision(x, w)
                else:
                    payload, decode = arranger(notes, w, local["tempo"], style, 1, 9, harmony(local["chords"]))
                kinds = [v["type"] for v in payload["input"][0]["content"]]
                if kinds != (["input_text", "input_image"] if stage == "chart" else ["input_text"]):
                    raise ValueError("Unexpected media")
                segment.append((f"open16/{song}/{stage}/{w.index}", payload, decode))
            batches(secret, segment)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--send-approved-graphs-and-notes", action="store_true")
    parser.add_argument("--stage", choices=("chart", "left"), required=True)
    parser.add_argument("--local", type=Path, required=True)
    args = parser.parse_args()
    run(args.local / "open", args.stage, args.send_approved_graphs_and_notes)
