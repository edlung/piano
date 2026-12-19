"""Overlapped reads with disjoint ownership of attacks, in integer milliseconds."""

from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from .plots import RATE

CORE = 16000
MARGIN = 1000


@dataclass(frozen=True)
class Window:
    index: int
    start: int
    end: int
    lo: int
    hi: int


def windows(duration):
    if not 0 < duration <= 600000:
        raise ValueError("duration")
    # No tiny tail pieces. Balance the widths first, then add context.
    count = (duration + CORE - 1) // CORE
    for i in range(count):
        a = round(i * duration / count)
        b = round((i + 1) * duration / count)
        yield Window(i, a, b, max(0, a - MARGIN), min(duration, b + MARGIN))


def read_wave(path: Path):
    import soundfile as sf
    from scipy.signal import resample_poly

    with sf.SoundFile(path) as f:
        sr = f.samplerate
        if not 8000 <= sr <= 96000 or not 1 <= f.channels <= 2 or len(f) > 600 * sr:
            raise ValueError("wave bounds")
        x = f.read(dtype="float32", always_2d=True).mean(axis=1)
    if not len(x) or not np.isfinite(x).all():
        raise ValueError("invalid data")
    if sr != RATE:
        x = resample_poly(x, RATE, sr)
    return x


def harmony(chords):
    import re

    rows = []
    for name, t, end in chords:
        token = re.match(r"^([A-G])([#b]?)(m(?!aj))?", str(name))
        if not token:
            continue
        root = {"C": 0, "D": 2, "E": 4, "F": 5, "G": 7, "A": 9, "B": 11}[token[1]] + {"#": 1, "b": -1, "": 0}[token[2]]
        rows.append([round(t), round(end), root % 12, int(bool(token[3]))])
    return rows


def join(windows, groups):
    # Adjacent windows sometimes disagree by a few ms about a boundary.
    # Only collapse close attacks across windows, never within a single take.
    out: list[list[Any]] = []
    rejected = 0
    for w, group in zip(windows, groups, strict=True):
        boundary = {p: t for p, t, _, _ in out if w.start - t <= 65}
        for p, relative, d, role in sorted(group, key=lambda n: n[1]):
            at = w.lo + relative
            if not w.start <= at < w.end:
                continue
            if p in boundary and at - boundary[p] <= 65:
                rejected += 1
                continue
            out.append([p, at, min(d, w.hi - at), role])
    return out, rejected
