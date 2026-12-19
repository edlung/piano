"""Derive a bounded PNG only from decoded samples, never from file metadata."""

import io
import threading

import numpy as np

RATE = 16000
_PLOT_LOCK = threading.Lock()


def diagram(samples):
    with _PLOT_LOCK:
        return _chart(samples)


def _chart(samples):
    from matplotlib.backends.backend_agg import FigureCanvasAgg
    from matplotlib.figure import Figure
    from scipy.signal import stft

    if len(samples) < 3072:
        samples = np.pad(samples, (0, 3072 - len(samples)))
    if len(samples) > RATE * 24:
        raise ValueError("Unbounded window")
    freq, time, stft_data = stft(samples, fs=RATE, nperseg=3072, noverlap=2816, nfft=8192)
    pitch = np.arange(21, 109)
    positions = 440 * 2.0 ** ((pitch - 69) / 12)
    bins = np.argmin(abs(positions[:, None] - freq), axis=1)
    power = abs(stft_data[bins])
    db = 20 * np.log10(np.maximum(power, 1e-8) / max(power.max(), 1e-8))
    chroma = np.array([np.max(db[pitch % 12 == n], axis=0) for n in range(12)])
    fig = Figure(figsize=(14, 8.8), dpi=100, layout="constrained")
    FigureCanvasAgg(fig)
    ax, bx = fig.subplots(2, 1, gridspec_kw={"height_ratios": [3, 1]})
    for axes, values, bottom, top, title in [
        (ax, db, 20.5, 108.5, "Spectrogram by MIDI pitch (A4 = 440 Hz)"),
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
    ax.set_yticks(np.arange(22, 109, 2))
    ax.set_yticks(np.arange(21, 109), minor=True)
    bx.set_yticks(range(12), labels=["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"])
    buf = io.BytesIO()
    fig.savefig(buf, format="png")
    fig.clear()
    return buf.getvalue()
