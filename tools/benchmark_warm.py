"""DEV only. Compare isolated CLI inference and repeated inference on identical local samples."""

import argparse
import json
import os
import resource
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import mido

from tools.benchmark_lessons import fixture
from workers.audio_analysis.neural_inference import load_inference


def events(path):
    midi = mido.MidiFile(path)
    elapsed = 0.0
    hits = []
    for message in midi:
        elapsed += message.time
        if message.type in ("note_on", "note_off", "control_change"):
            hits.append((round(elapsed * 1000), *message.bytes()))
    if not hits:
        raise RuntimeError("Empty MIDI")
    return hits


def bench(backend):
    with tempfile.TemporaryDirectory(prefix="piano-reuse-") as folder:
        root = Path(folder)
        fixtures = {}
        for kind in ("mixed", "long"):
            (root / kind).mkdir()
            path, _, duration = fixture(kind, root / kind)
            fixtures[kind] = (str(path), duration)
        target = str(root / "out.mid")
        results = {}
        for kind, (path, _) in fixtures.items():
            isolated = []
            for _ in range(3):
                start = time.perf_counter()
                subprocess.run(
                    [sys.executable, "-m", "workers.audio_analysis.neural_inference", backend, path, target],
                    check=True,
                    timeout=600,
                )
                isolated.append(time.perf_counter() - start)
                expected = events(target)
            results[kind] = isolated, expected
        start = time.perf_counter()
        run = load_inference(backend)
        load = time.perf_counter() - start
        run(fixtures["mixed"][0], target)
        for kind, (path, duration) in fixtures.items():
            isolated, expected = results[kind]
            warm = []
            equal = True
            for _ in range(3):
                start = time.perf_counter()
                run(path, target)
                warm.append(time.perf_counter() - start)
                equal &= events(target) == expected
            cold_time = statistics.median(isolated)
            warm_time = statistics.median(warm)
            mib = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / (1048576 if sys.platform == "darwin" else 1024)
            print(
                json.dumps(
                    dict(
                        backend=backend,
                        clip=duration,
                        isolated=isolated,
                        warm=warm,
                        load=round(load, 3),
                        cold_median=round(cold_time, 3),
                        warm_median=round(warm_time, 3),
                        saved_pct=round(100 * (1 - warm_time / cold_time), 1),
                        peak_mib=round(mib),
                        same_events=equal,
                    )
                ),
                flush=True,
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("backend", choices=["piano_transcription", "transkun"])
    os.environ.update(AUDIO_MODEL_DEVICE="cpu", AUDIO_MODEL_THREADS="4")
    bench(parser.parse_args().backend)
