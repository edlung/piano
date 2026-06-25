"""Tests for audio job API routes (workers.api.routes_audio).

Tests the _truthy helper and route handler signatures.
Integration tests with FastAPI TestClient are in audio_import_test.py.
"""

import unittest

from workers.api.routes_audio import _truthy


class TruthyTests(unittest.TestCase):
    def test_true_values(self):
        for value in ("1", "true", "True", "TRUE", "yes", "Yes", "YES", "on", "On", "ON"):
            with self.subTest(value=value):
                self.assertTrue(_truthy(value), f"'{value}' should be truthy")

    def test_false_values(self):
        for value in ("0", "false", "False", "FALSE", "no", "No", "NO", "off", "Off", "OFF", "", "maybe", "2"):
            with self.subTest(value=value):
                self.assertFalse(_truthy(value), f"'{value}' should be falsy")


class SuffixValidationTests(unittest.TestCase):
    """Verify SUPPORTED_SUFFIXES is importable and contains expected formats."""

    def test_supported_suffixes_importable(self):
        from workers.audio_analysis.audio_pipeline import SUPPORTED_SUFFIXES

        self.assertIsInstance(SUPPORTED_SUFFIXES, set)
        self.assertIn(".wav", SUPPORTED_SUFFIXES)
        self.assertIn(".mp3", SUPPORTED_SUFFIXES)


if __name__ == "__main__":
    unittest.main()
