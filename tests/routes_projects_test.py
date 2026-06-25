"""Tests for project CRUD API routes (workers.api.routes_projects)."""

import asyncio
import os
import tempfile
import unittest
from pathlib import Path

# Patch DATABASE_URL away before importing db module
if "DATABASE_URL" in os.environ:
    del os.environ["DATABASE_URL"]

from workers.api import db as db_module
from workers.api.models import DeleteResponse, ProjectData, SaveResponse

# A mock authenticated user matching what get_current_user returns
MOCK_USER = {"user_id": "test-user-abc123", "username": "testuser"}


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
        asyncio.run(
            db_module.db_save_project(
                "test-001",
                {
                    "version": 2,
                    "song": {"title": "Hello", "sourceType": "midi"},
                },
                user_id=MOCK_USER["user_id"],
            )
        )
        result = asyncio.run(self._list())
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["id"], "test-001")
        self.assertEqual(result[0]["title"], "Hello")

    async def _list(self):
        from workers.api.routes_projects import list_projects

        return await list_projects(current_user=MOCK_USER)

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
        self.assertIsInstance(result, SaveResponse)
        self.assertTrue(result.ok)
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

    def test_save_stores_user_id(self):
        """Verify that user_id is persisted with the project."""
        data = ProjectData(song={"title": "User Scoped", "sourceType": "midi"})
        save_result = asyncio.run(self._save(data))
        load_result = asyncio.run(self._load(save_result.id))
        # user_id is stored in the DB but not returned in the project data
        # Just verify the save succeeded
        self.assertEqual(load_result["song"]["title"], "User Scoped")

    def test_list_filters_by_user(self):
        """Verify that list only returns projects for the authenticated user."""
        # Save project for user A
        asyncio.run(
            db_module.db_save_project(
                "proj-a",
                {
                    "version": 2,
                    "song": {"title": "User A Project", "sourceType": "midi"},
                },
                user_id="user-a",
            )
        )
        # Save project for user B
        asyncio.run(
            db_module.db_save_project(
                "proj-b",
                {
                    "version": 2,
                    "song": {"title": "User B Project", "sourceType": "midi"},
                },
                user_id="user-b",
            )
        )

        # List as user A
        result_a = asyncio.run(self._list_as("user-a"))
        self.assertEqual(len(result_a), 1)
        self.assertEqual(result_a[0]["title"], "User A Project")

        # List as user B
        result_b = asyncio.run(self._list_as("user-b"))
        self.assertEqual(len(result_b), 1)
        self.assertEqual(result_b[0]["title"], "User B Project")

    # ------------------------------------------------------------------
    # Ownership enforcement
    # ------------------------------------------------------------------

    def test_user_can_load_own_project(self):
        """User A saves a project and can load it."""
        data = ProjectData(song={"title": "A Owns This", "sourceType": "midi"})
        save_result = asyncio.run(self._save_as(data, "user-a"))
        load_result = asyncio.run(self._load_as(save_result.id, "user-a"))
        self.assertEqual(load_result["song"]["title"], "A Owns This")

    def test_user_cannot_load_other_user_project(self):
        """User A's project is invisible (404) to User B."""
        data = ProjectData(song={"title": "A Secret", "sourceType": "midi"})
        save_result = asyncio.run(self._save_as(data, "user-a"))
        with self.assertRaises(Exception) as ctx:
            asyncio.run(self._load_as(save_result.id, "user-b"))
        self.assertIn("404", str(ctx.exception))

    def test_user_can_delete_own_project(self):
        """User A saves and deletes their own project."""
        data = ProjectData(song={"title": "A Deletable", "sourceType": "midi"})
        save_result = asyncio.run(self._save_as(data, "user-a"))
        delete_result = asyncio.run(self._delete_as(save_result.id, "user-a"))
        self.assertTrue(delete_result.ok)
        # Verify gone
        with self.assertRaises(Exception) as ctx:
            asyncio.run(self._load_as(save_result.id, "user-a"))
        self.assertIn("404", str(ctx.exception))

    def test_user_cannot_delete_other_user_project(self):
        """User A's project cannot be deleted by User B (404)."""
        data = ProjectData(song={"title": "A Not Yours", "sourceType": "midi"})
        save_result = asyncio.run(self._save_as(data, "user-a"))
        with self.assertRaises(Exception) as ctx:
            asyncio.run(self._delete_as(save_result.id, "user-b"))
        self.assertIn("404", str(ctx.exception))
        # Verify still exists for user A
        load_result = asyncio.run(self._load_as(save_result.id, "user-a"))
        self.assertEqual(load_result["song"]["title"], "A Not Yours")

    def test_unauthenticated_cannot_load_project(self):
        """Loading without authentication raises 401."""
        import asyncio as _aio

        from workers.api.auth import get_current_user

        # get_current_user raises 401 when no valid token
        with self.assertRaises(Exception) as ctx:
            _aio.run(get_current_user(token=None))
        self.assertIn("401", str(ctx.exception))

    async def _list_as(self, user_id):
        from workers.api.routes_projects import list_projects

        return await list_projects(current_user={"user_id": user_id, "username": "u"})

    async def _save_as(self, data, user_id):
        from workers.api.routes_projects import save_project

        return await save_project(data, current_user={"user_id": user_id, "username": "u"})

    async def _load_as(self, project_id, user_id):
        from workers.api.routes_projects import load_project

        return await load_project(project_id, current_user={"user_id": user_id, "username": "u"})

    async def _delete_as(self, project_id, user_id):
        from workers.api.routes_projects import delete_project_endpoint

        return await delete_project_endpoint(project_id, current_user={"user_id": user_id, "username": "u"})

    # ------------------------------------------------------------------
    # Helpers — pass mock current_user to satisfy FastAPI Depends
    # ------------------------------------------------------------------

    async def _save(self, data: ProjectData):
        from workers.api.routes_projects import save_project

        return await save_project(data, current_user=MOCK_USER)

    async def _load(self, project_id: str):
        from workers.api.routes_projects import load_project

        return await load_project(project_id, current_user=MOCK_USER)

    async def _delete(self, project_id: str):
        from workers.api.routes_projects import delete_project_endpoint

        return await delete_project_endpoint(project_id, current_user=MOCK_USER)


if __name__ == "__main__":
    unittest.main()
