"""Synthesis only. The unlabelled waveform is the input to every listening system."""

import io
import wave
from functools import lru_cache

import numpy as np

from .score import study, tones

RATE = 16000


def parts(i):
    """Pitch, onset ms, duration ms, role. Drums are untuned noise and never scored."""
    s = study(i)
    out = []

    def add(p, t, d, role):
        start = s.ms(t)
        out.append([p, start, round(s.step * d), role])

    for p, t, d in s.lead():
        add(p, t, d * 0.91, "lead")
    for j, ch in enumerate(s.chords):
        root, third, fifth = tones(ch)
        base = 36 + root
        if base < 39:
            base += 12
        a = j * s.bar
        if s.style in ("piano", "voice"):
            add(base, a, s.bar * 0.87, "bass")
        else:
            add(base, a, 5.2, "bass")
            add(base + 7 if i % 2 else base, a + 8, s.bar - 8.5, "bass")
        if s.style != "piano":
            for p in (third, fifth):
                register = 48 + p if p > 6 else 60 + p
                start = 4 if s.style == "band" else 0
                add(register, a + start, s.bar - start - 1.0, "pad")
                if s.style == "dense":
                    out[-1][2] = round(6.7 * s.step)
                    add(register, a + 8, 6.7, "pad")
    return sorted(out, key=lambda e: (e[1], e[0]))


def encode(x):
    out = io.BytesIO()
    with wave.open(out, "wb") as f:
        f.setparams((1, 2, RATE, 0, "NONE", ""))
        f.writeframes((np.clip(x, -0.999, 0.999) * 32767).astype("<i2").tobytes())
    return out.getvalue()


@lru_cache(maxsize=4)
def tracks(i):
    s = study(i)
    streams = {role: np.zeros(s.duration * 16) for role in ("lead", "bass", "pad", "drum")}
    for p, start, d, role in parts(i):
        t = np.arange(16 * d) / RATE
        pitch = 440 * 2 ** ((p - 69) / 12)
        phi = 2 * np.pi * t * pitch
        if role == "lead" and s.style in ("voice", "dense"):
            phi += 0.59 * np.sin(2 * np.pi * 5.15 * t) * np.minimum(1, t * 5)
        weights = {"lead": [1, 0.27, 0.16, 0.09], "pad": [1, 0.27, 0.11], "bass": [1, 0.48, 0.19]}[role]
        voice = sum(g * np.sin(phi * (n + 1)) for n, g in enumerate(weights))
        tau = 2.5 if s.style == "piano" else (0.49 if role == "lead" else 0.8)
        env = np.minimum(1, np.minimum(t / 0.012, (d / 1000 - t) / 0.068)) * np.exp(-tau * t)
        level = {"lead": 0.27, "pad": 0.078, "bass": 0.206}[role]
        at = round(start * 16)
        streams[role][at : at + len(t)] += level * voice * env
    if s.style in ("dense", "band"):
        rng = np.random.default_rng(i + 7400)
        for tick in range(0, s.length, 2):
            at = 16 * s.ms(tick)
            t = np.arange(1200) / RATE
            drum = rng.normal(0, 0.08, len(t)) * np.exp(-65 * t)
            if tick % 4 == 0:
                drum += 0.23 * np.sin(2 * np.pi * t * (103 - 511 * t)) * np.exp(-31 * t)
            streams["drum"][at : at + len(t)] += drum
    return streams


def mix(i):
    return encode(sum(tracks(i).values()))


def separated(i):
    """Run the installed macOS separator on the generated mixture only."""
    import asyncio
    import tempfile
    from pathlib import Path

    import soundfile as sf
    from scipy.signal import resample_poly

    from workers.api.host_capacity import admission, model_slot
    from workers.audio_analysis.local_stems import separate

    async def run():
        async with model_slot(lambda: False):
            with (
                admission(Path("storage"), job={"clipEnd": 12, "runDemucs": True}) as ok,
                tempfile.TemporaryDirectory() as tmp,
            ):
                if not ok:
                    raise RuntimeError("storage")
                root = Path(tmp)
                source = root / "fixture.wav"
                source.write_bytes(mix(i))
                paths = separate(source, root)
                result = []
                for part in ("vocals", "bass", "other"):
                    signal, sr = sf.read(paths[part], always_2d=True)
                    y = resample_poly(signal.mean(axis=1), RATE, sr)[: study(i).duration * 16]
                    peak = float(np.max(np.abs(y)))
                    result.append(encode(y * min(4, 0.88 / max(peak, 1e-6))))
                return result

    return asyncio.run(run())
