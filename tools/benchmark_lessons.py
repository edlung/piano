"""Local, reproducible timing and accuracy checks. Uses only bundled samples and installed weights."""

import argparse
import json
import os
import resource
import statistics
import sys
import tempfile
import time
from contextlib import ExitStack
from pathlib import Path
from unittest.mock import patch

import numpy as np
import soundfile as sf

from tools.benchmark_piano import CASES, measure, render
from workers.audio_analysis import song_transcriber as song
from workers.audio_analysis.audio_import import AudioToMidiService

MIXED = [
    (0.2 + 0.5 * i, p, 0.25 if i % 2 else 0.41)
    for i, p in enumerate([60, 60, 63, 66, 69, 69, 72, 69, 63, 60, 57, 54, 51, 48, 54, 57])
] + [(0.2 + i, 48 + i % 3 * 3, 0.75) for i in range(6)]
# Fixed holdout. Do not use these references to tune thresholds.
HELD = {
    "rapid": [(0.4 + 0.26 * i, 60, 0.16) for i in range(12)],
    "sustain": [(0.25 + i * 0.6, p, 1.9) for i, p in enumerate((48, 60, 63, 69, 51, 60, 66, 72, 54, 69))],
    "soft": CASES["melody"],
    "noise": MIXED,
    "tempo": [(0.3 + i * 0.8 if i < 5 else 4.3 + (i - 5) * 0.36, 60 + 3 * (i % 4), 0.26) for i in range(14)],
}


def fixture(name, folder):
    path = folder / "reference.wav"
    base = ({**CASES, "mixed": MIXED, **HELD}).get(name, MIXED)
    render(base, path)
    data, sr = sf.read(path)
    if name == "soft":
        data[2 * sr : 6 * sr] *= 0.08
    elif name == "noise":
        data += np.random.default_rng(49).normal(0, 0.008, len(data))
    elif name == "long":
        # Put attacks immediately before and after the primary model's 90 s seam.
        data = np.tile(data, 11)
        base = [(s + 9 * i, p, d) for i in range(11) for s, p, d in base]
        data = np.roll(data, int(sr * 0.52))
        base = [(s + 0.52, p, d) for s, p, d in base]
        data[89 * sr : 90 * sr] = data[sr : 2 * sr]
        base = [r for r in base if not 89 <= r[0] < 90] + [(s + 88, p, d) for s, p, d in base if 1 <= s < 2]
        base.sort()
    if name in ("noise", "long", "soft"):
        sf.write(path, data, sr)
    return path, base, len(data) / sr


def run(name, repeat):
    with tempfile.TemporaryDirectory(prefix="piano-timing-") as tmp, ExitStack() as stack:
        folder = Path(tmp)
        path, ref, duration = fixture(name, folder)
        clocks = {"prepare": 0.0}

        def watch(method, kind):
            fn = getattr(song, method)

            def timed(*args, **kwargs):
                start = time.monotonic()
                value = fn(*args, **kwargs)
                key = kind or args[2].backend
                clocks[key] = clocks.get(key, 0.0) + time.monotonic() - start
                return value

            stack.enter_context(patch.object(song, method, timed))

        for method in ("import_audio", "separate_audio", "analyze_song"):
            watch(method, "prepare")
        watch("extract_melody", None)
        start = time.monotonic()
        result = AudioToMidiService().transcribe_to_midi(str(path), name, folder, run_demucs=False, backend="ensemble")
        elapsed = time.monotonic() - start
        clocks["other"] = elapsed - sum(clocks.values())
        stats = measure(result, ref)
        stats.pop("unmatched")
        rss = resource.getrusage(resource.RUSAGE_CHILDREN).ru_maxrss
        return dict(
            case=name,
            run=repeat,
            threads=os.environ.get("AUDIO_MODEL_THREADS", "4"),
            seconds=round(elapsed, 3),
            per_minute=round(elapsed * 60 / duration, 2),
            max_child_mib=round(rss / (1048576 if sys.platform == "darwin" else 1024)),
            **{k: round(v, 3) for k, v in clocks.items()},
            **stats,
        )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--suite", choices=["all", "timing", "held"], default="all")
    args = parser.parse_args()
    if args.suite != "held":
        print(json.dumps(run("mixed", 0)))
        for name in ("mixed", "long"):
            rows = []
            for i in range(1, 4):
                row = run(name, i)
                rows.append(row["per_minute"])
                print(json.dumps(row))
            print(json.dumps(dict(case=name, median=statistics.median(rows))))
    if args.suite != "timing":
        for name in [*CASES, "mixed", *HELD]:
            print(json.dumps(run(name, 1)))


if __name__ == "__main__":
    main()
