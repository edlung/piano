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

    def test_health_notices_what_is_wrong_and_changes_nothing(self):
        import asyncio
        import sqlite3

        def ask():
            with self.assertLogs("piano.db", level="ERROR"):
                return asyncio.run(db_module.db_health())

        failed = {"status": "error", "backend": "sqlite"}
        self.assertEqual(ask(), failed, "no file")
        self.assertFalse(self._sqlite_path.exists(), "the check does not create a database")

        sqlite3.connect(self._sqlite_path).close()
        self._sqlite_path.touch()
        self.assertEqual(ask(), failed, "an empty database has no tables")

        self._sqlite_path.write_bytes(b"not a database " * 400)
        self.assertEqual(ask(), failed, "a damaged file")

    def test_health_does_not_wait_for_a_database_held_by_someone_else(self):
        import asyncio
        import sqlite3
        import time

        asyncio.run(db_module.init_db())
        holder = sqlite3.connect(self._sqlite_path, isolation_level=None)
        self.addCleanup(holder.close)
        holder.execute("BEGIN EXCLUSIVE")
        started = time.monotonic()
        with mock.patch.object(db_module, "HEALTH_TIMEOUT", 0.2), self.assertLogs("piano.db", level="ERROR"):
            health = asyncio.run(db_module.db_health())
        self.assertEqual(health["status"], "error")
        self.assertLess(time.monotonic() - started, 3)
        holder.execute("ROLLBACK")
        self.assertEqual(asyncio.run(db_module.db_health())["status"], "ok")

    # ------------------------------------------------------------------
    # Project CRUD
    # ------------------------------------------------------------------

    async def _async_test_project_crud(self):
        await db_module.init_db()

        # --- List empty ---
        projects = await db_module.db_list_projects()
        self.assertEqual(len(projects), 0)

        # --- Create ---
        project_data = {
            "version": 2,
            "song": {"title": "My Song", "sourceType": "midi"},
            "arrangement": {"rightHand": [{"pitch": 60}]},
        }
        self.assertTrue(await db_module.db_create_project("my-song-001", project_data, "user-a"))

        # --- Create with an existing id fails (no upsert/hijack) ---
        self.assertFalse(
            await db_module.db_create_project(
                "my-song-001",
                {"song": {"title": "Hijacked", "sourceType": "midi"}},
                "user-b",
            )
        )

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

        # --- Owner-guarded update ---
        updated_data = {
            "version": 2,
            "song": {"title": "My Updated Song", "sourceType": "audio"},
            "arrangement": {},
        }
        self.assertEqual(await db_module.db_update_project("my-song-001", updated_data, "user-a"), "updated")
        loaded = await db_module.db_get_project_for_user("my-song-001", "user-a")
        self.assertEqual(loaded["song"]["title"], "My Updated Song")

        # --- Non-owner update is rejected ---
        self.assertEqual(
            await db_module.db_update_project(
                "my-song-001",
                {"song": {"title": "Stolen", "sourceType": "midi"}},
                "user-b",
            ),
            "missing",
        )
        loaded = await db_module.db_load_project("my-song-001")
        self.assertEqual(loaded["song"]["title"], "My Updated Song")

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

        await db_module.db_create_project(
            "proj-1", {"version": 2, "song": {"title": "A", "sourceType": "midi"}}, "user-a"
        )
        await db_module.db_create_project(
            "proj-2", {"version": 2, "song": {"title": "B", "sourceType": "audio"}}, "user-a"
        )
        await db_module.db_create_project(
            "proj-3", {"version": 2, "song": {"title": "C", "sourceType": "midi"}}, "user-b"
        )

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

        # --- Create (legacy contract) ---
        outcome = await db_module.db_create_job(
            "audio-job-1",
            kind="audio_job",
            owner_user_id="user-a",
            file_name="test.wav",
            file_path="/tmp/test.wav",
            backend="librosa",
        )
        self.assertEqual(outcome, "created")
        self.assertEqual(await db_module.db_create_job("audio-job-1", kind="audio_job"), "duplicate")

        # --- Legacy read adapter keeps the original vocabulary ---
        job = await db_module.db_get_audio_job("audio-job-1")
        self.assertEqual(job["fileName"], "test.wav")
        self.assertEqual(job["filePath"], "/tmp/test.wav")
        self.assertEqual(job["status"], "pending")
        self.assertEqual(job["backend"], "librosa")
        self.assertIsNone(await db_module.db_get_audio_job("nonexistent"))

        # --- Claim, then fenced completion ---
        outcome, attempt = await db_module.db_claim_job("audio-job-1", "worker-1", 60)
        self.assertEqual((outcome, attempt), ("claimed", 1))
        self.assertEqual((await db_module.db_get_audio_job("audio-job-1"))["status"], "processing")
        self.assertTrue(
            await db_module.db_fenced_finish("audio-job-1", 1, "worker-1", "completed", job_path="/tmp/done.json")
        )
        job = await db_module.db_get_audio_job("audio-job-1")
        self.assertEqual(job["status"], "complete")
        self.assertEqual(job["jobPath"], "/tmp/done.json")

        # --- A terminal job can no longer change ---
        self.assertFalse(await db_module.db_fenced_finish("audio-job-1", 1, "worker-1", "failed", error="late"))
        self.assertFalse(await db_module.db_transition_job("audio-job-1", {"completed", "queued"}, "failed"))
        self.assertEqual((await db_module.db_get_audio_job("audio-job-1"))["status"], "complete")

        # --- Legacy adapter never exposes audio-import jobs ---
        await db_module.db_create_job("modern", kind="audio_import")
        self.assertIsNone(await db_module.db_get_audio_job("modern"))

    def test_audio_job_crud(self):
        import asyncio

        asyncio.run(self._async_test_audio_job_crud())

    # ------------------------------------------------------------------
    # Lifecycle columns may not be written through the generic update
    # ------------------------------------------------------------------

    async def _async_test_generic_update_cannot_touch_lifecycle(self):
        await db_module.init_db()
        await db_module.db_create_job("noup", kind="audio_job")
        for column in ("status", "attempts", "lease_owner", "lease_expires_at"):
            with self.assertRaises(ValueError):
                await db_module.db_update_job("noup", **{column: "x"})
        self.assertTrue(await db_module.db_update_job("noup", task_id="t-1"))
        job = await db_module.db_get_job("noup")
        self.assertEqual(job["status"], "queued")
        self.assertEqual(job["taskId"], "t-1")

    def test_generic_update_cannot_touch_lifecycle(self):
        import asyncio

        asyncio.run(self._async_test_generic_update_cannot_touch_lifecycle())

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
