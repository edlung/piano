"""Run six fixed performances on bundled samples and local models. No cloud API."""

import argparse
import json
import subprocess
import tempfile
import time
from pathlib import Path

from tools.benchmark_piano import measure, render
from workers.audio_analysis.audio_import import AudioToMidiService


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--additional", action="store_true", help="Include the eight 1.8 holdout recordings")
    parser.add_argument("--holdout", action="store_true", help="Include the frozen 1.9 studies")
    args = parser.parse_args()
    scores = json.loads(subprocess.check_output(["node", "tools/astra_songs/studies17.mjs"]))
    if args.additional:
        scores.update(json.loads(subprocess.check_output(["node", "tools/astra_songs/studies18.mjs"])))
    if args.holdout:
        scores.update(json.loads(subprocess.check_output(["node", "tools/astra_songs/studies19.mjs"])))
    with tempfile.TemporaryDirectory(prefix="piano17-") as tmp:
        for name, reference in scores.items():
            work = Path(tmp) / name
            work.mkdir()
            wav = work / "study.wav"
            render(reference, wav)
            start = time.monotonic()
            result = AudioToMidiService().transcribe_to_midi(str(wav), name, work, run_demucs=False, backend="ensemble")
            elapsed = time.monotonic() - start
            for ms in (50, 100):
                data = measure(result, reference, ms / 1000)
                found = data["matched"] + data["extra"]
                hit, count = data["matched"], data["expected"]
                print(
                    name, ms, hit, count, found, round(hit / max(1, found), 4), round(hit / count, 4), round(elapsed, 2)
                )


if __name__ == "__main__":
    main()
