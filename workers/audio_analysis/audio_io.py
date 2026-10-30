"""Audio reading in blocks, as float32 (D6).

The pipeline used to read a whole WAV file into memory and then build a Python
``list[float]`` one sample at a time.  For a three-minute 22 kHz mono file that
is four million Python floats — tens of megabytes of object overhead and a
pure-Python loop per sample — before any analysis starts.

This module reads the same files in fixed-size blocks and keeps the audio in a
single ``float32`` array: the same numbers, a fraction of the memory, and a
cancellation checkpoint per block so a long read stays interruptible.
"""

from __future__ import annotations

import wave
from collections.abc import Callable, Iterator
from pathlib import Path

import numpy as np

__all__ = [
    "DEFAULT_BLOCK_FRAMES",
    "SUPPORTED_SAMPLE_WIDTHS",
    "WavInfo",
    "iter_wav_blocks",
    "read_wav_info",
    "read_wav_mono_float32",
]

#: Frames per block: ~64k frames is ~128 KiB at 16-bit mono.
DEFAULT_BLOCK_FRAMES = 1 << 16

#: Sample widths the decoder understands (8, 16 and 32 bit PCM).
SUPPORTED_SAMPLE_WIDTHS = (1, 2, 4)

_DTYPES = {2: "<i2", 4: "<i4"}


class WavInfo:
    """What a WAV header says, without reading the audio."""

    __slots__ = ("channels", "frames", "sample_rate", "sample_width")

    def __init__(self, *, frames: int, sample_rate: int, channels: int, sample_width: int) -> None:
        self.frames = frames
        self.sample_rate = sample_rate
        self.channels = channels
        self.sample_width = sample_width

    @property
    def duration_seconds(self) -> float:
        return self.frames / self.sample_rate if self.sample_rate else 0.0

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return (
            f"WavInfo(frames={self.frames}, sample_rate={self.sample_rate}, "
            f"channels={self.channels}, sample_width={self.sample_width})"
        )


def read_wav_info(path: Path | str) -> WavInfo:
    """Read the header only — no PCM is loaded."""
    with wave.open(str(path), "rb") as wav:
        return WavInfo(
            frames=wav.getnframes(),
            sample_rate=wav.getframerate(),
            channels=wav.getnchannels(),
            sample_width=wav.getsampwidth(),
        )


def _decode_block(raw: bytes, *, channels: int, sample_width: int) -> np.ndarray:
    """One block of interleaved PCM to mono float32 in [-1, 1]."""
    if sample_width == 1:
        # 8-bit PCM is unsigned with a 128 offset.
        block = np.frombuffer(raw, dtype=np.uint8).astype(np.float32) - 128.0
        scale = 128.0
    else:
        block = np.frombuffer(raw, dtype=_DTYPES[sample_width]).astype(np.float32)
        scale = float(2 ** (sample_width * 8 - 1))

    if channels > 1:
        usable = (block.size // channels) * channels
        block = block[:usable].reshape(-1, channels).mean(axis=1)

    return (block / scale).astype(np.float32, copy=False)


def iter_wav_blocks(
    path: Path | str,
    *,
    block_frames: int = DEFAULT_BLOCK_FRAMES,
    checkpoint: Callable[[], None] | None = None,
) -> Iterator[np.ndarray]:
    """Yield mono float32 blocks of a WAV file, one block at a time.

    The whole file is never held as bytes and never as Python floats.
    """
    frames_per_block = max(1, int(block_frames))
    with wave.open(str(path), "rb") as wav:
        channels = wav.getnchannels()
        sample_width = wav.getsampwidth()
        if sample_width not in SUPPORTED_SAMPLE_WIDTHS:
            raise ValueError(f"Unsupported WAV sample width: {sample_width}")
        while True:
            if checkpoint is not None:
                checkpoint()
            raw = wav.readframes(frames_per_block)
            if not raw:
                return
            yield _decode_block(raw, channels=channels, sample_width=sample_width)


def read_wav_mono_float32(
    path: Path | str,
    *,
    block_frames: int = DEFAULT_BLOCK_FRAMES,
    checkpoint: Callable[[], None] | None = None,
) -> tuple[np.ndarray, int]:
    """Read a WAV file as one mono float32 array, decoding it in blocks.

    :returns: ``(samples, sample_rate)``; an empty array for an empty file.
    """
    info = read_wav_info(path)
    if info.sample_width not in SUPPORTED_SAMPLE_WIDTHS:
        raise ValueError(f"Unsupported WAV sample width: {info.sample_width}")

    # The frame count in the header is the expected size; a truncated file
    # yields fewer and is trimmed at the end.
    out = np.zeros(max(0, info.frames), dtype=np.float32)
    written = 0
    for block in iter_wav_blocks(path, block_frames=block_frames, checkpoint=checkpoint):
        end = written + block.size
        if end > out.size:
            out = np.resize(out, end)
        out[written:end] = block
        written = end

    return out[:written], info.sample_rate
