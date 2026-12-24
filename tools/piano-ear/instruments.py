"""Every key of the sampled pianos, for the bench.

    .venv/bin/python3 tools/piano-ear/instruments.py OUT_DIR

Writes OUT_DIR/<name>.i16: 88 keys x 3 s, 48 kHz mono int16.  Salamander ships
with the app; the other two are SoundFonts and are skipped when absent.
"""
import json
import struct
import subprocess
import sys
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(sys.argv[1])
SR, LEN = 48000, 144000

def shift(x, ratio):
    pos = np.arange(LEN) * ratio
    return np.interp(pos, np.arange(len(x)), x, right=0.0)

def salamander(layer):
    base = f"{ROOT}/apps/web/assets/piano/salamander-multi"
    notes = json.load(open(f"{base}/manifest.json"))["notes"]
    pcm = {}
    for n in notes:
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", f"{base}/{n['files'][layer]}", "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
        pcm[n["pitch"]] = np.frombuffer(raw, "<f4")
    out = []
    for p in range(21, 109):
        near = min(pcm, key=lambda q: abs(q - p))
        out.append(shift(pcm[near], 2 ** ((p - near) / 12)))
    return np.array(out)

def sf2(path):
    d = open(path, "rb").read()
    chunks = {}
    def walk(a, b):
        while a < b - 8:
            cid, size = d[a:a+4], struct.unpack("<I", d[a+4:a+8])[0]
            if cid in (b"RIFF", b"LIST"): walk(a + 12, a + 8 + size)
            else: chunks[cid] = d[a+8:a+8+size]
            a += 8 + size + (size & 1)
    walk(0, len(d))
    smpl = np.frombuffer(chunks[b"smpl"][:len(chunks[b"smpl"]) // 2 * 2], "<i2").astype(np.float32) / 32768
    phdr = [struct.unpack("<20sHHHIII", chunks[b"phdr"][i:i+38]) for i in range(0, len(chunks[b"phdr"]), 38)]
    pbag = np.frombuffer(chunks[b"pbag"], "<u2").reshape(-1, 2); ibag = np.frombuffer(chunks[b"ibag"], "<u2").reshape(-1, 2)
    pgen = np.frombuffer(chunks[b"pgen"], "<u2").reshape(-1, 2); igen = np.frombuffer(chunks[b"igen"], "<u2").reshape(-1, 2)
    inst = [struct.unpack("<20sH", chunks[b"inst"][i:i+22]) for i in range(0, len(chunks[b"inst"]), 22)]
    shdr = [struct.unpack("<20sIIIIIBbHH", chunks[b"shdr"][i:i+46]) for i in range(0, len(chunks[b"shdr"]), 46)]
    k = next(i for i, h in enumerate(phdr[:-1]) if h[1] == 0 and h[2] == 0)
    s16 = lambda v: v - 65536 if v > 32767 else v
    zones = []
    for b in range(phdr[k][3], phdr[k+1][3]):
        g = {int(a): int(v) for a, v in pgen[pbag[b][0]:pbag[b+1][0]]}
        if 41 not in g: continue
        i = g[41]; glob = {}
        for z in range(inst[i][1], inst[i+1][1]):
            h = {int(a): int(v) for a, v in igen[ibag[z][0]:ibag[z+1][0]]}
            if 53 not in h: glob = h; continue
            m = {**glob, **h}
            if 43 in g:
                lo, hi = max(m.get(43, 0x7f00) & 255, g[43] & 255), min(m.get(43, 0x7f00) >> 8, g[43] >> 8)
            else: lo, hi = m.get(43, 0x7f00) & 255, m.get(43, 0x7f00) >> 8
            vl, vh = m.get(44, 0x7f00) & 255, m.get(44, 0x7f00) >> 8
            if 44 in g: vl, vh = max(vl, g[44] & 255), min(vh, g[44] >> 8)
            zones.append((lo, hi, vl, vh, m))
    out = []
    for p in range(21, 109):
        mix = np.zeros(LEN)
        for lo, hi, vl, vh, m in zones:
            if not (lo <= p <= hi and vl <= 80 <= vh): continue
            s = shdr[m[53]]; x = smpl[s[1]:s[2]]
            root = m.get(58, s[6]); root = s[6] if root > 127 else root
            cents = (p - root) * 100 * (m.get(56, 100) / 100) + s16(m.get(51, 0)) * 100 + s16(m.get(52, 0)) + s[7]
            r = 2 ** (cents / 1200) * s[5] / SR
            pos = np.arange(LEN) * r
            ls, le = s[3] - s[1] + s16(m.get(2, 0)), s[4] - s[1] + s16(m.get(3, 0))
            if m.get(54, 0) & 1 and le > ls + 8:
                pos = np.where(pos >= le, ls + (pos - ls) % (le - ls), pos)
            y = np.interp(pos, np.arange(len(x)), x, right=0.0)
            dec = 2 ** (s16(m.get(36, 0)) / 1200) if 36 in m else 30
            sus = min(m.get(37, 0) / 10, 100)
            y *= 10 ** (-np.minimum(np.arange(LEN) / SR / max(dec, .01) * 100, sus) / 20)
            mix += y * 10 ** (-m.get(48, 0) / 200)
        out.append(mix)
    return np.array(out)

OUT.mkdir(parents=True, exist_ok=True)
SOUNDFONTS = {
    "timgm": Path("/usr/share/sounds/sf2/TimGM6mb.sf2"),
    "neothesia": ROOT / "tools/neothesia/Neothesia.app/Contents/Resources/default.sf2",
}
pianos = {"salamander": lambda: salamander("7"), "salamander_loud": lambda: salamander("11")}
pianos |= {name: (lambda path=path: sf2(path)) for name, path in SOUNDFONTS.items() if path.exists()}
for name, make in pianos.items():
    keys = make()
    (keys / np.abs(keys).max() * 0.9 * 32767).astype("<i2").tofile(OUT / f"{name}.i16")
    print(name)
