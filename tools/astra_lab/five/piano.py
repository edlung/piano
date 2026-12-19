"""Offline playback assets. These recordings never enter any API payload."""

import io
import json
import subprocess
from functools import lru_cache
from pathlib import Path

import numpy as np

BANK = Path(__file__).resolve().parents[3] / "apps/web/assets/piano/salamander-multi"
COPYRIGHT = "Salamander Grand Piano V3, Alexander Holm, CC BY 3.0, https://archive.org/details/SalamanderGrandPianoV3 — excerpts, resequenced and mixed"


@lru_cache(maxsize=50)
def sample(key, layer):
    import soundfile as sf

    manifest = json.loads((BANK / "manifest.json").read_text())
    note = next(n for n in manifest["notes"] if n["pitch"] == key)
    audio, sr = sf.read(BANK / note["files"][str(layer)], frames=6 * 48000, dtype="float32", always_2d=True)
    if sr != 48000 or audio.shape[1] != 2:
        raise ValueError("Unexpected instrument")
    # Keep the hammer attack while eliminating varying leading sample offsets.
    first = int(np.argmax(np.max(np.abs(audio), axis=1) > 0.006))
    return audio[max(0, first - 180) :]


def encode_mp3(audio, rate, title, bitrate):
    import soundfile as sf

    out = io.BytesIO()
    sf.write(out, audio, rate, format="WAV", subtype="PCM_16")
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-nostdin",
        "-loglevel",
        "error",
        "-f",
        "wav",
        "-i",
        "pipe:0",
        "-c:a",
        "libmp3lame",
        "-b:a",
        bitrate,
        "-metadata",
        "title=" + title,
        "-metadata",
        "comment=" + COPYRIGHT,
        "-f",
        "mp3",
        "pipe:1",
    ]
    return subprocess.run(cmd, input=out.getvalue(), capture_output=True, check=True).stdout


def web_bank():
    for key in range(33, 91, 3):
        for layer in (7, 11):
            audio = sample(key, layer)[: 48000 * 4].mean(axis=1)
            mono = audio[: len(audio) // 2 * 2].reshape((-1, 2)).mean(axis=1)
            yield f"{key}-{layer}", encode_mp3(mono, 24000, f"Piano {key} v{layer}", "64k")


def performance(case, mode="arrange"):
    sr = 48000
    audio = np.zeros((int((case["duration"] + 1400) * 48), 2), dtype=np.float32)
    for pitch, ms, d, _hand, v in case["arrangements"][mode]["notes"]:
        key = max(21, min(108, round(pitch / 3) * 3))
        layer = 3 if v < 34 else 7 if v <= 63 else 11 if v < 98 else 15
        raw = sample(key, layer)
        offset = round(ms * 48)
        speed = 2 ** ((pitch - key) / 12)
        size = min(len(audio) - offset, round(len(raw) / speed), round(d * 48 + sr * 0.65))
        times = np.arange(size)
        decay = np.exp(-np.maximum(0, times / sr - d / 1000) * 9.5)
        vel_gain = (v / 80) ** 0.75
        for channel in range(2):
            y = np.interp(times * speed, np.arange(len(raw)), raw[:, channel])
            audio[offset : offset + size, channel] += y * vel_gain * decay
    peak = float(np.max(np.abs(audio)))
    if not 0.001 < peak < 50:
        raise ValueError("Silent piano")
    return encode_mp3(audio * (0.86 / peak), sr, case["name"] + " · Piano Trainer · " + mode, "192k")
