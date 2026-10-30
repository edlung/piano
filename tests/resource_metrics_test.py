"""Duration, RSS and RTF measurement (D6)."""

from __future__ import annotations

import time
import unittest

from workers.audio_analysis.resource_metrics import (
    StageMetrics,
    measure,
    read_peak_rss_bytes,
    read_rss_bytes,
)


class ReadRssTest(unittest.TestCase):
    def test_rss_is_a_plausible_size(self) -> None:
        rss = read_rss_bytes()
        peak = read_peak_rss_bytes()
        self.assertIsNotNone(rss, "this platform exposes RSS")
        self.assertGreater(rss, 1024 * 1024, "a Python process is over a MiB")
        self.assertIsNotNone(peak)
        self.assertGreaterEqual(peak, rss - 1024 * 1024)


class MeasureTest(unittest.TestCase):
    def test_measures_duration_rss_and_rtf(self) -> None:
        with measure("melody", backend="librosa", device="cpu", audio_seconds=4.0) as metrics:
            time.sleep(0.05)

        self.assertEqual(metrics.label, "melody")
        self.assertEqual(metrics.backend, "librosa")
        self.assertEqual(metrics.device, "cpu")
        self.assertGreaterEqual(metrics.seconds, 0.05)
        self.assertLess(metrics.seconds, 5.0)
        self.assertAlmostEqual(metrics.rtf, metrics.seconds / 4.0, places=6)
        self.assertIsNotNone(metrics.rss_after_bytes)
        self.assertIsNotNone(metrics.peak_rss_bytes)
        self.assertIsNotNone(metrics.rss_delta_bytes)
        self.assertFalse(metrics.failed)

    def test_growth_during_the_block_is_visible(self) -> None:
        with measure("allocating", audio_seconds=1.0) as metrics:
            ballast = bytearray(48 * 1024 * 1024)
            ballast[0] = 1
            del ballast

        # The high-water mark has to have moved even though the memory is gone.
        self.assertIsNotNone(metrics.peak_rss_bytes)
        self.assertGreater(metrics.peak_rss_bytes, 40 * 1024 * 1024)

    def test_failure_is_recorded_and_re_raised(self) -> None:
        metrics_seen: list[StageMetrics] = []
        with self.assertRaises(ValueError), measure("broken", backend="basic_pitch") as metrics:
            metrics_seen.append(metrics)
            raise ValueError("model missing")

        recorded = metrics_seen[0]
        self.assertTrue(recorded.failed)
        self.assertGreaterEqual(recorded.seconds, 0.0)
        self.assertIn("failed", recorded.summary())

    def test_no_audio_length_means_no_rtf(self) -> None:
        with measure("probe") as metrics:
            pass

        self.assertIsNone(metrics.rtf)
        self.assertIsNone(metrics.audio_seconds)
        self.assertNotIn("RTF", metrics.summary())

    def test_summary_and_dict_are_reportable(self) -> None:
        with measure("chords", backend="librosa", device="cpu", audio_seconds=10.0) as metrics:
            pass

        summary = metrics.summary()
        self.assertIn("chords", summary)
        self.assertIn("backend=librosa", summary)
        self.assertIn("device=cpu", summary)
        self.assertIn("RTF=", summary)
        self.assertIn("peak RSS=", summary)

        payload = metrics.as_dict()
        self.assertEqual(payload["label"], "chords")
        self.assertEqual(payload["backend"], "librosa")
        self.assertIn("rtf", payload)
        self.assertIn("peak_rss_bytes", payload)


if __name__ == "__main__":
    unittest.main()
