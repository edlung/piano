"""Three complete instrumental songs. No recordings or samples are read."""

import io
import wave
from dataclasses import dataclass
from math import pi

import numpy as np

RATE = 16000


@dataclass(frozen=True)
class Song:
    name: str
    genre: str
    bpm: int
    meter: int
    key: int
    form: str
    harmony: dict
    motifs: dict

    @property
    def seconds(self):
        return round((len(self.form) * 4 * self.meter * 60 / self.bpm) + 1.8, 3)


SONGS = (
    Song(
        "Летний поезд",
        "pop",
        110,
        4,
        0,
        "IABABCDABCCBACZ",
        dict(I="0563", A="0563", B="3650", C="3405", D="1324", Z="3500"),
        dict(I=(0, 2, 4), A=(2, 1, 0, 2, 4), B=(4, 6, 5, 4, 2, 3), C=(7, 6, 4, 5, 3), D=(3, 2, 3, 4, 2), Z=(4, 2, 0)),
    ),
    Song(
        "Старая пристань",
        "swing",
        124,
        4,
        -2,
        "IABACABADCDCABAAZ",
        dict(I="0514", A="0514", B="3314", C="2564", D="1450", Z="1410"),
        dict(I=(2, 4, 6), A=(4, 2, 3, 2, 1), B=(1, 3, 5, 4), C=(5, 7, 4, 2, 1), D=(3, 4, 3, 0), Z=(4, 2, 0)),
    ),
    Song(
        "Письма с моря",
        "waltz",
        94,
        3,
        2,
        "IABABCDCCABCDABZ",
        dict(I="0514", A="0534", B="2564", C="3405", D="1354", Z="3400"),
        dict(I=(0, 4, 7), A=(0, 2, 4, 3), B=(5, 4, 3, 1), C=(4, 6, 7, 5), D=(3, 1, 0, 2), Z=(4, 1, 0)),
    ),
)


def degree(n, base):
    octv, step = divmod(n, 7)
    return base + octv * 12 + (0, 2, 4, 5, 7, 9, 11)[step]


def compose(i):
    song = SONGS[i]
    spb = 60 / song.bpm
    base = 60 + song.key
    notes = []
    drums = []
    sections = []

    def add(pitch, beat, duration, role, gain):
        t = round(400 + beat * spb * 1000)
        d = max(60, round(duration * spb * 1000))
        notes.append([pitch, t, d, role, gain])

    for block, section in enumerate(song.form):
        sections.append([section, round(400 + block * 4 * song.meter * spb * 1000)])
        for k, symbol in enumerate(song.harmony[section]):
            at = (4 * block + k) * song.meter
            root = int(symbol)
            bass = degree(root, base - 24)
            if bass < 35:
                bass += 12
            cadence = section == "Z" and k == 3
            accent = 1.14 if section in "BC" else 0.85 if section in "IZ" else 1
            for j in range(1 if cadence else (4 if i == 1 else 2 if i == 0 else 1)):
                p = (bass, degree(root + 2, base - 24), degree(root + 4, base - 24), bass + 2)[j] if i == 1 else bass
                add(
                    p, at + j * (2 if i == 0 else 1), song.meter * 0.94 if cadence else (1.52, 0.86, 2.6)[i], "bass", 64
                )
            attacks = [0] if cadence else ((0, 2.5) if i == 0 else (0.67, 2.67) if i == 1 else (1, 2))
            for j in attacks:
                for rank in (2, 4):
                    p = degree(root + rank, base - 12)
                    while p < 53:
                        p += 12
                    while p > 65:
                        p -= 12
                    add(p, at + j, 2.55 if cadence else (1.12, 0.68, 0.72)[i], "pad", 43 if rank == 2 else 39)
            pattern = song.motifs[section]
            timings = ([0, 0.75, 1.5, 2.5, 3.25], [0, 2 / 3, 1.5, 2, 8 / 3], [0, 1, 1.5, 2])[i]
            if k == 3 or section in "IZ":
                timings = (0, 1, 2) if not cadence else (0,)
            elif (block + k) % 4 == 2:
                timings = timings[1:]
            for j, offset in enumerate(timings):
                n = pattern[(j + k + (block % 3 if section == "D" else 0)) % len(pattern)]
                if not j and k in (0, 2):
                    n = (root + 2) % 7
                if cadence:
                    n = 0
                if block > len(song.form) - 4 and section == "B" and j == 2:
                    n += 2
                end = timings[j + 1] if j + 1 < len(timings) else song.meter
                add(
                    degree(n, base + 12),
                    at + offset,
                    (end - offset) * (0.8 if i == 1 else 0.94),
                    "lead",
                    round((85 - 4 * (j % 3)) * accent),
                )
            if not cadence and i != 2:
                for j in range(4):
                    drums.append((int((0.4 + (at + j) * spb) * RATE), j % 2))
                    drums.append((int((0.4 + (at + j + (0.5 if not i else 2 / 3)) * spb) * RATE), 2))
    return sorted(notes, key=lambda n: (n[1], n[0])), drums, sections


def render(i):
    rng = np.random.default_rng(1660 + i)
    notes, drums, _ = compose(i)
    signal = np.zeros(round(SONGS[i].seconds * RATE), dtype=np.float32)
    for pitch, ms, d, role, vel in notes:
        t = np.arange(d * 16) / RATE
        f = 440 * 2 ** ((pitch - 69) / 12)
        phi = 2 * pi * f * t
        if role == "lead" and i in (0, 1):
            phi += 0.47 * np.sin(2 * pi * t * (4.7 + i * 0.4)) * np.minimum(1, t * 4)
        timbre = {
            "lead": ((1, 0.28, 0.15, 0.08), (1, 0.49, 0.14, 0.2, 0.09), (1, 0.32, 0.18, 0.05))[i],
            "bass": (1, 0.45, 0.11),
            "pad": (1, 0.29, 0.2),
        }[role]
        tau = (0.65, 0.92, 2.2)[i] if role == "lead" else 1.3
        env = np.exp(-t * tau) * np.minimum(1, t / 0.008) * np.minimum(1, (d / 1000 - t) / 0.055)
        tone = sum(a * np.sin(phi * (n + 1)) for n, a in enumerate(timbre))
        onset = ms * 16
        signal[onset : onset + len(t)] += tone * env * (vel / 345 if role != "pad" else vel / 520)
    for start, part in drums:
        t = np.arange(2880) / RATE
        noise = rng.normal(size=len(t))
        hit = [np.sin(2 * pi * (98 * t - 133 * t * t)) * 0.24, noise * 0.085, noise * 0.032][part]
        signal[start : start + len(t)] += hit * np.exp(-t * (24 if part == 0 else 42))
    for delay, gain in ((0.043, 0.095), (0.119, 0.046), (0.173, 0.035)):
        shift = int(delay * RATE)
        signal[shift:] += gain * signal[:-shift]
    return signal * (0.87 / max(abs(signal.min()), abs(signal.max())))


def wav(i):
    samples = render(i)
    stream = io.BytesIO()
    with wave.open(stream, "wb") as f:
        f.setparams((1, 2, RATE, 0, "NONE", ""))
        f.writeframes((samples * 32767).astype("<i2").tobytes())
    return stream.getvalue()
