"""Tests for project CRUD API routes (workers.api.routes_projects)."""

import os
import tempfile
import unittest
from pathlib import Path

import asyncio


# Patch DATABASE_URL away before importing db module
if "DATABASE_URL" in os.environ:
    del os.environ["DATABASE_URL"]

from workers.api import db as db_module
from workers.api.routes_projects import router
from workers.api.models import ProjectData, SaveResponse, DeleteResponse


class ProjectRoutesTests(unittest.TestCase):
    """Test the project routes with an isolated SQLite database."""

    @classmethod
    def setUpClass(cls):
        cls._tmpdir = tempfile.TemporaryDirectory(prefix="piano_routes_test_")
        cls._sqlite_path = Path(cls._tmpdir.name) / "test_routes.db"
        cls._orig_sqlite_path = db_module.SQLITE_PATH
        db_module.SQLITE_PATH = cls._sqlite_path

    @classmethod
    def tearDownClass(cls):
        db_module.SQLITE_PATH = cls._orig_sqlite_path
        cls._tmpdir.cleanup()

    def setUp(self):
        if self._sqlite_path.exists():
            self._sqlite_path.unlink()
        asyncio.run(db_module.init_db())

    # ------------------------------------------------------------------
    # list_projects
    # ------------------------------------------------------------------

    def test_list_empty(self):
        result = asyncio.run(self._list())
        self.assertEqual(result, [])

    def test_list_after_save(self):
        asyncio.run(db_module.db_save_project("test-001", {
            "version": 2,
            "song": {"title": "Hello", "sourceType": "midi"},
        }))
        result = asyncio.run(self._list())
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["id"], "test-001")
        self.assertEqual(result[0]["title"], "Hello")

    async def _list(self):
        return await router.routes[0].endpoint()

    # ------------------------------------------------------------------
    # save_project (via route handler logic)
    # ------------------------------------------------------------------

    def test_save_creates_id(self):
        """Test that save_project generates a project ID from title + timestamp."""
        data = ProjectData(
            version=2,
            song={"title": "My Test Song", "sourceType": "midi"},
        )
        result = asyncio.run(self._save(data))
        # Result is a SaveResponse Pydantic model
        self.assertIsInstance(result, SaveResponse)
        self.assertTrue(result.ok)
        # ID preserves case: "My Test Song" → "My-Test-Song"
        self.assertIn("My-Test-Song-", result.id)
        self.assertTrue(len(result.id) > 10)

    def test_save_untitled_project(self):
        """Test that a project without a song gets an ID."""
        data = ProjectData(version=2, song={"title": "", "sourceType": "midi"})
        result = asyncio.run(self._save(data))
        self.assertIsInstance(result, SaveResponse)
        self.assertTrue(result.ok)
        self.assertIn("project-", result.id)

    def test_save_and_load(self):
        data = ProjectData(
            version=2,
            song={"title": "Loadable", "sourceType": "audio", "format": "wav"},
            arrangement={"rightHand": [{"pitch": 64, "startBeat": 0, "durationBeats": 1}]},
        )
        save_result = asyncio.run(self._save(data))
        project_id = save_result.id
        load_result = asyncio.run(self._load(project_id))
        self.assertEqual(load_result["id"], project_id)
        self.assertEqual(load_result["song"]["title"], "Loadable")
        self.assertEqual(load_result["arrangement"]["rightHand"][0]["pitch"], 64)

    def test_load_nonexistent(self):
        """Loading a non-existent project should raise 404."""
        with self.assertRaises(Exception) as ctx:
            asyncio.run(self._load("nonexistent"))
        self.assertIn("404", str(ctx.exception))

    def test_delete_project(self):
        data = ProjectData(song={"title": "Deletable", "sourceType": "midi"})
        save_result = asyncio.run(self._save(data))
        project_id = save_result.id
        delete_result = asyncio.run(self._delete(project_id))
        self.assertIsInstance(delete_result, DeleteResponse)
        self.assertTrue(delete_result.ok)
        self.assertEqual(delete_result.id, project_id)

        # Verify it's gone
        with self.assertRaises(Exception) as ctx:
            asyncio.run(self._load(project_id))
        self.assertIn("404", str(ctx.exception))

    def test_delete_nonexistent(self):
        with self.assertRaises(Exception) as ctx:
            asyncio.run(self._delete("nonexistent"))
        self.assertIn("404", str(ctx.exception))

    def test_save_project_with_audio_job(self):
        data = ProjectData(
            version=2,
            song={"title": "With Job", "sourceType": "audio"},
            audioJob={
                "source": {"fileName": "test.mp3"},
                "artifacts": {"normalizedAudio": "/path/to/normalized.wav"},
                "status": "ready_for_review",
            },
        )
        save_result = asyncio.run(self._save(data))
        load_result = asyncio.run(self._load(save_result.id))
        self.assertEqual(load_result["audioJob"]["source"]["fileName"], "test.mp3")
        self.assertEqual(load_result["audioJob"]["status"], "ready_for_review")

    # ------------------------------------------------------------------
    # Helpers that directly invoke the route handler functions
    # ------------------------------------------------------------------

    async def _save(self, data: ProjectData):
        from workers.api.routes_projects import save_project
        return await save_project(data)

    async def _load(self, project_id: str):
        from workers.api.routes_projects import load_project
        return await load_project(project_id)

    async def _delete(self, project_id: str):
        from workers.api.routes_projects import delete_project_endpoint
        return await delete_project_endpoint(project_id)


if __name__ == "__main__":
    unittest.main()
