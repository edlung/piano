"""Tests for Pydantic models in workers.api.models."""

import unittest

from workers.api.models import (
    AudioJobResponse,
    DeleteResponse,
    ErrorResponse,
    ProjectData,
    ProjectSummary,
    SaveResponse,
)


class ProjectDataTests(unittest.TestCase):
    def test_defaults(self):
        p = ProjectData()
        self.assertEqual(p.version, 2)
        self.assertIsNone(p.savedAt)
        self.assertIsNone(p.song)
        self.assertIsNone(p.arrangement)
        self.assertIsNone(p.harmony)
        self.assertIsNone(p.progress)
        self.assertIsNone(p.audioJob)

    def test_accepts_full_payload(self):
        p = ProjectData(
            version=2,
            savedAt="2025-06-01T12:00:00Z",
            song={"title": "Test", "sourceType": "midi"},
            arrangement={"rightHand": [], "leftHand": []},
            harmony={"key": None, "chords": []},
            progress={"version": 1, "chunks": {}},
            audioJob={"source": {}, "status": "ready"},
        )
        self.assertEqual(p.song["title"], "Test")
        self.assertEqual(p.arrangement["rightHand"], [])
        self.assertEqual(p.harmony["chords"], [])
        self.assertEqual(p.audioJob["status"], "ready")

    def test_accepts_empty_song_fields(self):
        p = ProjectData(song={"title": "", "sourceType": "audio"})
        self.assertEqual(p.song["title"], "")
        self.assertEqual(p.song["sourceType"], "audio")

    def test_model_dump(self):
        p = ProjectData(song={"title": "Dump"}, savedAt="2025-01-01T00:00:00Z")
        d = p.model_dump()
        self.assertEqual(d["version"], 2)
        self.assertEqual(d["song"]["title"], "Dump")
        self.assertEqual(d["savedAt"], "2025-01-01T00:00:00Z")


class ProjectSummaryTests(unittest.TestCase):
    def test_defaults(self):
        ps = ProjectSummary(id="abc", title="Test")
        self.assertEqual(ps.id, "abc")
        self.assertEqual(ps.title, "Test")
        self.assertEqual(ps.savedAt, "")
        self.assertEqual(ps.sourceType, "midi")

    def test_custom_values(self):
        ps = ProjectSummary(
            id="custom-id",
            title="Custom",
            savedAt="2025-06-01",
            sourceType="audio",
        )
        self.assertEqual(ps.sourceType, "audio")
        self.assertEqual(ps.savedAt, "2025-06-01")


class SaveResponseTests(unittest.TestCase):
    def test_ok(self):
        sr = SaveResponse(ok=True, id="proj-1")
        self.assertTrue(sr.ok)
        self.assertEqual(sr.id, "proj-1")

    def test_not_ok(self):
        sr = SaveResponse(ok=False, id="failed")
        self.assertFalse(sr.ok)


class DeleteResponseTests(unittest.TestCase):
    def test_ok(self):
        dr = DeleteResponse(ok=True, id="deleted")
        self.assertTrue(dr.ok)
        self.assertEqual(dr.id, "deleted")


class ErrorResponseTests(unittest.TestCase):
    def test_error(self):
        er = ErrorResponse(error="Something went wrong")
        self.assertFalse(er.ok)
        self.assertEqual(er.error, "Something went wrong")

    def test_default_ok_is_false(self):
        er = ErrorResponse(error="msg")
        self.assertFalse(er.ok)


class AudioJobResponseTests(unittest.TestCase):
    def test_minimal(self):
        aj = AudioJobResponse(ok=True, job={"status": "pending"}, jobPath="/tmp/job.json", inputPath="/tmp/in.wav")
        self.assertTrue(aj.ok)
        self.assertEqual(aj.job["status"], "pending")
        self.assertEqual(aj.jobPath, "/tmp/job.json")
        self.assertEqual(aj.inputPath, "/tmp/in.wav")
        self.assertEqual(aj.backend, "unknown")

    def test_custom_backend(self):
        aj = AudioJobResponse(ok=True, job={}, jobPath="", inputPath="", backend="librosa")
        self.assertEqual(aj.backend, "librosa")


if __name__ == "__main__":
    unittest.main()
