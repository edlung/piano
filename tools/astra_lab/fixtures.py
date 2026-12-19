"""Frozen fixture family. No filenames, samples, tracks or prompts from users."""

import io
import random
import wave

import numpy as np

RATE = 16000
GROUPS = ("solo", "voice", "band", "dense")
NAMES = [f"{GROUPS[i % 4]}-{i:02}" for i in range(36)]


def score(i):
    if type(i) is not int or not -1 <= i < 36:
        raise ValueError("Unknown fixture")
    rng = random.Random(15000 + i)
    notes = []
    base = 41 + rng.randrange(6)
    clock = 0.25
    for bar in range(4 if i == -1 else 10):
        pitch = base + rng.choice([0, 5, 7, 9])
        chord = [pitch, pitch + (3 if pitch - base == 9 else 4), pitch + 7]
        step = 0.6 if i < 12 else rng.uniform(0.54, 0.67)
        notes.append([pitch, round(clock * 1000), round(3.45 * step * 1000), "bass"])
        for j in range(3 if i % 4 == 3 and i >= 0 else 2):
            if i >= 12 and bar % 5 == 3 and j == 0:
                continue
            offset = ([0, 1.5, 3] if i >= 12 and bar % 2 else [0, 2, 3])[j]
            length = step * (0.85 if j == 2 else (1.3 if j == 0 else 0.9))
            notes.append([rng.choice(chord) + 24, round((clock + offset * step) * 1000), round(length * 1000), "lead"])
        if i >= 0 and i % 4:
            for p in chord[1:]:
                notes.append([p + 12, round((clock + 0.06) * 1000), round(3.65 * step * 1000), "pad"])
        clock += step * 4
    return notes, round((clock + 0.25) * 1000)


def wav(i, stem="mix", performance=False):
    notes, ms = score(i)
    x = np.zeros(ms * 16)
    for pitch, start, duration, role in notes:
        if stem not in ("mix", role):
            continue
        t = np.arange(duration * 16) / RATE
        hz = 440 * 2 ** ((pitch - 69) / 12)
        phase = 2 * np.pi * hz * t
        if i >= 0 and i % 4 in (1, 3) and role == "lead" and (i < 12 or start < 12500):
            phase += 0.45 * np.sin(2 * np.pi * 5.5 * t)
        voice = np.sin(phase) + 0.32 * np.sin(2 * phase) + 0.14 * np.sin(3 * phase)
        fade = np.minimum(np.minimum(t / 0.009, (duration / 1000 - t) / 0.07), 1)
        shape = np.exp(-t * (2.3 if i < 0 or i % 4 == 0 else 0.45 if role == "lead" else 0.7))
        gain = {"lead": 0.31, "bass": 0.39 if performance else 0.18, "pad": 0.08}[role]
        x[16 * start : 16 * (start + duration)] += gain * voice * fade * shape
    buf = io.BytesIO()
    with wave.open(buf, "wb") as out:
        out.setparams((1, 2, RATE, 0, "NONE", ""))
        out.writeframes((np.clip(x, -0.99, 0.99) * 32767).astype("<i2").tobytes())
    return buf.getvalue()
