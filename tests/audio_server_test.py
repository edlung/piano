"""Tests for workers.audio_analysis.audio_server.

Covers standalone functions not already tested in audio_pipeline_test.py.
The handler class methods require a running HTTP server for integration tests.
"""

import tempfile
import unittest
from pathlib import Path

from workers.audio_analysis.audio_server import (
    AudioAnalysisHandler,
    safe_upload_name,
    truthy,
    unique_path,
)


class TruthyTests(unittest.TestCase):
    """Test the truthy helper function."""

    def test_true_strings(self):
        for value in ("1", "true", "True", "TRUE", "yes", "Yes", "YES", "on", "On", "ON"):
            with self.subTest(value=value):
                self.assertTrue(truthy(value), f"'{value}' should be truthy")

    def test_false_strings(self):
        for value in (
            "0",
            "false",
            "False",
            "FALSE",
            "no",
            "No",
            "NO",
            "off",
            "Off",
            "OFF",
            "",
            "maybe",
            "2",
            "disabled",
        ):
            with self.subTest(value=value):
                self.assertFalse(truthy(value), f"'{value}' should be falsy")

    def test_non_string_inputs(self):
        self.assertTrue(truthy(1), "int 1 is truthy")
        self.assertTrue(truthy(True), "bool True is truthy")
        self.assertFalse(truthy(0), "int 0 is falsy")
        self.assertFalse(truthy(False), "bool False is falsy")
        self.assertFalse(truthy(None), "None is falsy")


class SafeUploadNameTests(unittest.TestCase):
    """Additional edge case tests for safe_upload_name beyond what's in audio_pipeline_test."""

    def test_preserves_alphanumeric(self):
        self.assertEqual(safe_upload_name("song.mp3"), "song.mp3")

    def test_replaces_spaces(self):
        self.assertEqual(safe_upload_name("my song.wav"), "my-song.wav")

    def test_removes_special_chars(self):
        # Each special char becomes a hyphen individually
        self.assertEqual(safe_upload_name("song!@#$.mp3"), "song----.mp3")

    def test_empty_string(self):
        self.assertEqual(safe_upload_name(""), "audio.mp3")

    def test_only_special_chars(self):
        self.assertEqual(safe_upload_name("!!!@@@"), "audio.mp3")

    def test_path_traversal_stripped(self):
        # safe_upload_name takes only the basename via Path(filename).name
        self.assertEqual(safe_upload_name("../../../etc/passwd"), "passwd")

    def test_unicode_filename(self):
        result = safe_upload_name("песня.mp3")
        self.assertTrue(result.endswith(".mp3"))


class UniquePathTests(unittest.TestCase):
    """Additional edge case tests for unique_path."""

    def test_returns_same_path_when_not_exists(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            path = Path(tmpdir) / "newfile.txt"
            result = unique_path(path)
            self.assertEqual(result, path)

    def test_creates_indexed_path_when_exists(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            path = Path(tmpdir) / "existing.txt"
            path.write_text("hello")
            result = unique_path(path)
            self.assertEqual(result.parent, path.parent)
            self.assertEqual(result.stem, "existing-1")
            self.assertEqual(result.suffix, ".txt")

    def test_increments_index(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            path = Path(tmpdir) / "file.txt"
            path.write_text("orig")
            (Path(tmpdir) / "file-1.txt").write_text("one")
            result = unique_path(path)
            self.assertEqual(result.stem, "file-2")

    def test_skips_gaps(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            path = Path(tmpdir) / "file.txt"
            path.write_text("orig")
            (Path(tmpdir) / "file-1.txt").write_text("one")
            (Path(tmpdir) / "file-2.txt").write_text("two")
            (Path(tmpdir) / "file-3.txt").write_text("three")
            result = unique_path(path)
            self.assertEqual(result.stem, "file-4")


class HandlerClassTests(unittest.TestCase):
    """Verify AudioAnalysisHandler class structure and default config."""

    def test_default_upload_dir(self):
        self.assertEqual(
            AudioAnalysisHandler.upload_dir,
            Path("storage/uploads"),
        )

    def test_default_output_dir(self):
        self.assertEqual(
            AudioAnalysisHandler.output_dir,
            Path("storage/generated"),
        )

    def test_default_projects_dir(self):
        self.assertEqual(
            AudioAnalysisHandler.projects_dir,
            Path("storage/projects"),
        )

    def test_class_is_subclass_of_handler(self):
        from http.server import SimpleHTTPRequestHandler

        self.assertTrue(issubclass(AudioAnalysisHandler, SimpleHTTPRequestHandler))

    def test_has_expected_methods(self):
        methods = [
            "do_POST",
            "do_GET",
            "do_DELETE",
            "do_OPTIONS",
            "handle_audio_job_upload",
            "handle_project_list",
            "handle_project_save",
            "handle_project_load",
            "handle_project_delete",
            "write_json",
            "_wrap",
        ]
        for method_name in methods:
            self.assertTrue(
                hasattr(AudioAnalysisHandler, method_name),
                f"Handler has method {method_name}",
            )
            self.assertTrue(
                callable(getattr(AudioAnalysisHandler, method_name)),
                f"Handler.{method_name} is callable",
            )

    def test_class_attributes_are_assignable(self):
        """Verify upload/output dirs can be overridden per-instance (used by run_server)."""
        custom = type(
            "CustomHandler",
            (AudioAnalysisHandler,),
            {"upload_dir": Path("/custom/upload"), "output_dir": Path("/custom/output")},
        )
        self.assertEqual(custom.upload_dir, Path("/custom/upload"))
        self.assertEqual(custom.output_dir, Path("/custom/output"))


if __name__ == "__main__":
    unittest.main()
