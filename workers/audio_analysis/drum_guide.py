"""Onset times from a separated drum track, never piano pitches."""

from pathlib import Path

from .managed_process import checkpoint


def drum_attacks(path: Path) -> list[int]:
    """10 ms energy envelope with a local noise floor and 90 ms refractory time."""
    import numpy as np
    import soundfile as sf
    from scipy.ndimage import median_filter
    from scipy.signal import find_peaks

    frames = []
    with sf.SoundFile(path) as audio:
        hop = round(audio.samplerate / 100)
        if not 80 <= hop <= 960 or not 1 <= audio.channels <= 2 or len(audio) > 601 * audio.samplerate:
            return []
        for block in audio.blocks(blocksize=hop * 500, dtype="float32", always_2d=True):
            checkpoint()
            n = len(block) // hop
            if n:
                power = np.square(block[: n * hop]).reshape(n, -1).mean(axis=1)
                frames.extend(np.sqrt(power))
    x = np.asarray(frames)
    if not len(x) or not np.isfinite(x).all() or x.max() < 0.001:
        return []
    novelty = np.maximum(0, np.diff(x, prepend=0))
    floor = median_filter(novelty, 41)
    peaks, _ = find_peaks(novelty, height=np.maximum(floor * 4, x.max() * 0.035), distance=9)
    return (peaks * 10).tolist()
