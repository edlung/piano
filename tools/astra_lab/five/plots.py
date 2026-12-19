"""Only the audible waveform feeds these two diagrams."""

import io

import numpy as np

from .audio import RATE, mix


def graph(i, *, transfer=False):
    from matplotlib.backends.backend_agg import FigureCanvasAgg
    from matplotlib.figure import Figure
    from scipy.signal import stft

    from ..fixtures import wav

    blob = wav(i) if transfer else mix(i)
    samples = np.frombuffer(blob[44:], dtype="<i2").astype(float) / 32768
    freq, time, stft_data = stft(samples, fs=RATE, nperseg=3072, noverlap=2816, nfft=8192)
    pitch = np.arange(30, 91)
    positions = 440 * 2.0 ** ((pitch - 69) / 12)
    bins = np.argmin(abs(positions[:, None] - freq), axis=1)
    power = abs(stft_data[bins])
    db = 20 * np.log10(np.maximum(power, 1e-8) / max(power.max(), 1e-8))
    chroma = np.array([np.max(db[pitch % 12 == n], axis=0) for n in range(12)])
    fig = Figure(figsize=(14, 8.8), dpi=100, layout="constrained")
    FigureCanvasAgg(fig)
    ax, bx = fig.subplots(2, 1, gridspec_kw={"height_ratios": [3, 1]})
    for axes, values, bottom, top, title in [
        (ax, db, 29.5, 90.5, "Spectrogram by MIDI pitch (A4 = 440 Hz)"),
        (bx, chroma, -0.5, 11.5, "Chromagram (pitch classes)"),
    ]:
        axes.imshow(
            values,
            origin="lower",
            aspect="auto",
            cmap="magma",
            vmin=-29,
            vmax=0,
            interpolation="nearest",
            extent=[0, time[-1] * 1000, bottom, top],
        )
        axes.set_xticks(np.arange(0, time[-1] * 1000, 500))
        axes.set_xlabel("Time from file start (ms)")
        axes.set_title(title, loc="left")
        axes.grid(axis="x", alpha=0.32)
    ax.set_yticks(np.arange(30, 91, 2))
    ax.set_yticks(np.arange(30, 91), minor=True)
    bx.set_yticks(range(12), labels=["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"])
    buf = io.BytesIO()
    fig.savefig(buf, format="png")
    fig.clear()
    return buf.getvalue()
