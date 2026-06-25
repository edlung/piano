"""Tests for the database layer (workers.api.db).

These tests use SQLite (the default when DATABASE_URL is not set to postgres).
"""

import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock


# Ensure we are NOT using PostgreSQL for these tests
@mock.patch.dict(os.environ, {}, clear=True)
def _clear_db_url():
    pass


_clear_db_url()

# Now import after patching — but the module already read DATABASE_URL at import time.
# We need to reload or mock. Instead, we patch the module-level functions that
# check _use_postgres.

from workers.api import db as db_module  # noqa: E402


class DatabaseSQLiteTests(unittest.TestCase):
    """Test the database layer with SQLite using a temporary file."""

    @classmethod
    def setUpClass(cls):
        # Force SQLite path to a temp file
        cls._tmpdir = tempfile.TemporaryDirectory(prefix="piano_test_")
        cls._sqlite_path = Path(cls._tmpdir.name) / "test_piano.db"

        # Patch the module-level SQLITE_PATH
        cls._orig_sqlite_path = db_module.SQLITE_PATH
        db_module.SQLITE_PATH = cls._sqlite_path

        # Force DATABASE_URL to be empty so _use_postgres returns False
        cls._orig_db_url = os.environ.get("DATABASE_URL", "")
        if "DATABASE_URL" in os.environ:
            del os.environ["DATABASE_URL"]

    @classmethod
    def tearDownClass(cls):
        db_module.SQLITE_PATH = cls._orig_sqlite_path
        if cls._orig_db_url:
            os.environ["DATABASE_URL"] = cls._orig_db_url
        cls._tmpdir.cleanup()

    def setUp(self):
        # Clean DB before each test
        if self._sqlite_path.exists():
            self._sqlite_path.unlink()

    # ------------------------------------------------------------------
    # _use_postgres helper
    # ------------------------------------------------------------------

    def test_use_postgres_returns_false_without_url(self):
        self.assertFalse(db_module._use_postgres())

    def test_use_postgres_detects_postgres_url(self):
        with mock.patch.object(db_module, "DATABASE_URL", "postgresql://localhost/test"):
            self.assertTrue(db_module._use_postgres())

    def test_use_postgres_rejects_non_postgres(self):
        with mock.patch.object(db_module, "DATABASE_URL", "sqlite:///test.db"):
            self.assertFalse(db_module._use_postgres())

    # ------------------------------------------------------------------
    # init / health
    # ------------------------------------------------------------------

    async def _async_test_init_and_health(self):
        await db_module.init_db()
        self.assertTrue(self._sqlite_path.exists(), "SQLite file created after init")

        health = await db_module.db_health()
        self.assertEqual(health["status"], "ok")
        self.assertEqual(health["backend"], "sqlite")

    def test_init_and_health(self):
        import asyncio

        asyncio.run(self._async_test_init_and_health())

    # ------------------------------------------------------------------
    # Project CRUD
    # ------------------------------------------------------------------

    async def _async_test_project_crud(self):
        await db_module.init_db()

        # --- List empty ---
        projects = await db_module.db_list_projects()
        self.assertEqual(len(projects), 0)

        # --- Save ---
        project_data = {
            "version": 2,
            "song": {"title": "My Song", "sourceType": "midi"},
            "arrangement": {"rightHand": [{"pitch": 60}]},
        }
        await db_module.db_save_project("my-song-001", project_data)

        # --- List ---
        projects = await db_module.db_list_projects()
        self.assertEqual(len(projects), 1)
        self.assertEqual(projects[0]["id"], "my-song-001")
        self.assertEqual(projects[0]["title"], "My Song")
        self.assertEqual(projects[0]["sourceType"], "midi")
        self.assertIn("savedAt", projects[0])

        # --- Load ---
        loaded = await db_module.db_load_project("my-song-001")
        self.assertIsNotNone(loaded)
        self.assertEqual(loaded["id"], "my-song-001")
        self.assertEqual(loaded["song"]["title"], "My Song")
        self.assertEqual(loaded["arrangement"]["rightHand"][0]["pitch"], 60)

        # --- Load non-existent ---
        loaded = await db_module.db_load_project("nonexistent")
        self.assertIsNone(loaded)

        # --- Update existing ---
        updated_data = {
            "version": 2,
            "song": {"title": "My Updated Song", "sourceType": "audio"},
            "arrangement": {},
        }
        await db_module.db_save_project("my-song-001", updated_data)

        loaded = await db_module.db_load_project("my-song-001")
        self.assertEqual(loaded["song"]["title"], "My Updated Song")
        self.assertEqual(loaded["song"]["sourceType"], "audio")

        # --- Delete ---
        deleted = await db_module.db_delete_project("my-song-001")
        self.assertTrue(deleted)

        # --- Delete non-existent ---
        deleted = await db_module.db_delete_project("nonexistent")
        self.assertFalse(deleted)

        # --- List after delete ---
        projects = await db_module.db_list_projects()
        self.assertEqual(len(projects), 0)

    def test_project_crud(self):
        import asyncio

        asyncio.run(self._async_test_project_crud())

    # ------------------------------------------------------------------
    # Multiple projects
    # ------------------------------------------------------------------

    async def _async_test_multiple_projects(self):
        await db_module.init_db()

        await db_module.db_save_project("proj-1", {"version": 2, "song": {"title": "A", "sourceType": "midi"}})
        await db_module.db_save_project("proj-2", {"version": 2, "song": {"title": "B", "sourceType": "audio"}})
        await db_module.db_save_project("proj-3", {"version": 2, "song": {"title": "C", "sourceType": "midi"}})

        projects = await db_module.db_list_projects()
        self.assertEqual(len(projects), 3)

        # Should be ordered by updated_at DESC
        ids = [p["id"] for p in projects]
        self.assertIn("proj-1", ids)
        self.assertIn("proj-2", ids)
        self.assertIn("proj-3", ids)

    def test_multiple_projects(self):
        import asyncio

        asyncio.run(self._async_test_multiple_projects())

    # ------------------------------------------------------------------
    # Audio job CRUD
    # ------------------------------------------------------------------

    async def _async_test_audio_job_crud(self):
        await db_module.init_db()

        # --- Save ---
        await db_module.db_save_audio_job(
            job_id="audio-job-1",
            file_name="test.wav",
            file_path="/tmp/test.wav",
            job_path="/tmp/test.job.json",
            backend="librosa",
            status="pending",
            task_id="celery-task-1",
        )

        # --- Get ---
        job = await db_module.db_get_audio_job("audio-job-1")
        self.assertIsNotNone(job)
        self.assertEqual(job["id"], "audio-job-1")
        self.assertEqual(job["fileName"], "test.wav")
        self.assertEqual(job["filePath"], "/tmp/test.wav")
        self.assertEqual(job["status"], "pending")
        self.assertEqual(job["backend"], "librosa")
        self.assertEqual(job["taskId"], "celery-task-1")

        # --- Get non-existent ---
        job = await db_module.db_get_audio_job("nonexistent")
        self.assertIsNone(job)

        # --- Update status ---
        await db_module.db_update_audio_job("audio-job-1", status="processing")
        job = await db_module.db_get_audio_job("audio-job-1")
        self.assertEqual(job["status"], "processing")

        # --- Update multiple fields ---
        await db_module.db_update_audio_job(
            "audio-job-1",
            status="complete",
            job_path="/tmp/test.job-done.json",
            error=None,
        )
        job = await db_module.db_get_audio_job("audio-job-1")
        self.assertEqual(job["status"], "complete")
        self.assertEqual(job["jobPath"], "/tmp/test.job-done.json")

        # --- Update error ---
        await db_module.db_update_audio_job("audio-job-1", status="failed", error="Something broke")
        job = await db_module.db_get_audio_job("audio-job-1")
        self.assertEqual(job["status"], "failed")
        self.assertEqual(job["error"], "Something broke")

    def test_audio_job_crud(self):
        import asyncio

        asyncio.run(self._async_test_audio_job_crud())

    # ------------------------------------------------------------------
    # Audio job: missing fields / defaults
    # ------------------------------------------------------------------

    async def _async_test_audio_job_defaults(self):
        await db_module.init_db()

        await db_module.db_save_audio_job(
            job_id="minimal",
            file_name="min.wav",
            file_path="/tmp/min.wav",
            job_path="/tmp/min.json",
            backend="auto",
            status="pending",
            task_id="",
        )

        job = await db_module.db_get_audio_job("minimal")
        self.assertEqual(job["taskId"], "")
        self.assertEqual(job["error"], "")
        self.assertEqual(job["backend"], "auto")

    def test_audio_job_defaults(self):
        import asyncio

        asyncio.run(self._async_test_audio_job_defaults())

    # ------------------------------------------------------------------
    # No-update edge case
    # ------------------------------------------------------------------

    async def _async_test_update_no_fields(self):
        await db_module.init_db()
        await db_module.db_save_audio_job(
            job_id="noup",
            file_name="x.wav",
            file_path="/x",
            job_path="/x.json",
            backend="auto",
            status="pending",
        )
        # Update with no fields set
        await db_module.db_update_audio_job("noup")
        job = await db_module.db_get_audio_job("noup")
        self.assertEqual(job["status"], "pending")  # unchanged

    def test_update_no_fields(self):
        import asyncio

        asyncio.run(self._async_test_update_no_fields())

    # ------------------------------------------------------------------
    # Disconnection / close
    # ------------------------------------------------------------------

    async def _async_test_close_db(self):
        await db_module.init_db()
        # close_db is a no-op for SQLite (no pool), should not raise
        await db_module.close_db()

    def test_close_db(self):
        import asyncio

        asyncio.run(self._async_test_close_db())


if __name__ == "__main__":
    unittest.main()
