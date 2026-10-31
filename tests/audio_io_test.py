"""Block-wise float32 audio reading (D6)."""

from __future__ import annotations

import math
import struct
import unittest
import wave
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

from workers.audio_analysis.audio_io import (
    DEFAULT_BLOCK_FRAMES,
    iter_wav_blocks,
    read_wav_info,
    read_wav_mono_float32,
)


def write_wav(path: Path, samples: list[float], *, sample_rate: int = 8000, channels: int = 1, width: int = 2) -> None:
    """Write interleaved samples in [-1, 1] as PCM of the given width."""
    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(channels)
        wav.setsampwidth(width)
        wav.setframerate(sample_rate)
        if width == 1:
            data = bytes(int(round(value * 127)) + 128 for value in samples)
        elif width == 2:
            data = b"".join(struct.pack("<h", int(round(value * 32767))) for value in samples)
        else:
            data = b"".join(struct.pack("<i", int(round(value * 2147483647))) for value in samples)
        wav.writeframes(data)


class ReadWavTest(unittest.TestCase):
    def test_reads_mono_16_bit_as_float32(self) -> None:
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "tone.wav"
            expected = [math.sin(2 * math.pi * 440 * i / 8000) for i in range(4000)]
            write_wav(path, expected)

            samples, sample_rate = read_wav_mono_float32(path)

            self.assertEqual(sample_rate, 8000)
            self.assertEqual(samples.dtype, np.float32)
            self.assertEqual(samples.shape, (4000,))
            # 16-bit quantisation is the only difference from the source.
            np.testing.assert_allclose(samples, np.array(expected, dtype=np.float32), atol=1e-4)

    def test_block_size_does_not_change_the_result(self) -> None:
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "blocks.wav"
            write_wav(path, [math.sin(i / 50) for i in range(5000)])

            whole, _ = read_wav_mono_float32(path, block_frames=DEFAULT_BLOCK_FRAMES)
            tiny, _ = read_wav_mono_float32(path, block_frames=7)
            one, _ = read_wav_mono_float32(path, block_frames=1)

            np.testing.assert_array_equal(whole, tiny)
            np.testing.assert_array_equal(whole, one)
            # Blocks are what the reader actually yields.
            counted = sum(block.size for block in iter_wav_blocks(path, block_frames=512))
            self.assertEqual(counted, whole.size)
            self.assertGreater(len(list(iter_wav_blocks(path, block_frames=512))), 1)

    def test_downmixes_stereo_by_averaging(self) -> None:
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "stereo.wav"
            # Left is +0.5, right is -0.25 → mono is +0.125.
            write_wav(path, [0.5, -0.25] * 100, channels=2)

            samples, _ = read_wav_mono_float32(path)

            self.assertEqual(samples.shape, (100,))
            np.testing.assert_allclose(samples, np.full(100, 0.125, dtype=np.float32), atol=1e-4)

    def test_supports_8_and_32_bit_pcm(self) -> None:
        with TemporaryDirectory() as tmp:
            for width, tolerance in ((1, 1e-2), (4, 1e-6)):
                path = Path(tmp) / f"pcm{width}.wav"
                expected = [0.0, 0.5, -0.5, 1.0, -1.0]
                write_wav(path, expected, width=width)

                samples, _ = read_wav_mono_float32(path)

                self.assertEqual(samples.dtype, np.float32)
                np.testing.assert_allclose(samples, np.array(expected, dtype=np.float32), atol=tolerance)

    def test_rejects_unsupported_width(self) -> None:
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "odd.wav"
            with wave.open(str(path), "wb") as wav:
                wav.setnchannels(1)
                wav.setsampwidth(3)
                wav.setframerate(8000)
                wav.writeframes(b"\x00" * 30)

            with self.assertRaises(ValueError):
                read_wav_mono_float32(path)

    def test_empty_file_reads_as_empty_array(self) -> None:
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "empty.wav"
            write_wav(path, [])

            samples, sample_rate = read_wav_mono_float32(path)

            self.assertEqual(samples.size, 0)
            self.assertEqual(samples.dtype, np.float32)
            self.assertEqual(sample_rate, 8000)
            self.assertEqual(read_wav_info(path).duration_seconds, 0.0)

    def test_header_is_read_without_the_audio(self) -> None:
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "info.wav"
            write_wav(path, [0.0] * 16000, sample_rate=16000)

            info = read_wav_info(path)

            self.assertEqual(info.frames, 16000)
            self.assertEqual(info.sample_rate, 16000)
            self.assertEqual(info.channels, 1)
            self.assertEqual(info.sample_width, 2)
            self.assertAlmostEqual(info.duration_seconds, 1.0)

    def test_checkpoint_runs_once_per_block(self) -> None:
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "checkpoints.wav"
            write_wav(path, [0.0] * 1000)
            calls = []

            read_wav_mono_float32(path, block_frames=100, checkpoint=lambda: calls.append(1))

            # Ten blocks plus the final empty read.
            self.assertGreaterEqual(len(calls), 10)

    def test_memory_stays_proportional_to_the_audio(self) -> None:
        """A float32 array is ~4 bytes per sample; a Python list is far more."""
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "size.wav"
            write_wav(path, [0.0] * 50_000)

            samples, _ = read_wav_mono_float32(path)

            self.assertEqual(samples.nbytes, 200_000)
            self.assertLess(samples.nbytes, 50_000 * 8)


if __name__ == "__main__":
    unittest.main()
