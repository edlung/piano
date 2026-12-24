"""Tests for project CRUD API routes (workers.api.routes_projects)."""

import asyncio
import os
import tempfile
import unittest
from contextlib import asynccontextmanager
from pathlib import Path

# Patch DATABASE_URL away before importing db module
if "DATABASE_URL" in os.environ:
    del os.environ["DATABASE_URL"]

from fastapi import HTTPException

from workers.api import db as db_module
from workers.api.models import DeleteResponse, ProjectData, SaveResponse

MOCK_USER = {"user_id": "test-user-abc123", "username": "testuser"}


class FakePGConnection:
    """Records SQL/args for the PostgreSQL branch without a live server."""

    def __init__(self):
        self.queries = []

    async def execute(self, sql, *args):
        self.queries.append((sql, args))
        if "INSERT INTO projects" in sql:
            return "INSERT 0 1"
        if "UPDATE projects" in sql:
            return "UPDATE 1"
        if "DELETE FROM projects" in sql:
            return "DELETE 1"
        return "OK"

    async def fetch(self, sql, *args):
        self.queries.append((sql, args))
        return []

    async def fetchrow(self, sql, *args):
        self.queries.append((sql, args))
        return None


@asynccontextmanager
async def _fake_pg_connection():
    conn = FakePGConnection()
    db_module._last_conn = conn
    yield conn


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
            db_module.db_create_project(
                "test-001",
                {"version": 2, "song": {"title": "Hello", "sourceType": "midi"}},
                MOCK_USER["user_id"],
            )
        )
        result = asyncio.run(self._list())
        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["id"], "test-001")
        self.assertEqual(result[0]["title"], "Hello")
        self.assertIsNone(result[0]["sourceKey"])

    def test_list_names_the_file_a_piece_came_from(self):
        """Another device recognises the same file by this key."""
        for number, key in enumerate(["midi:120:ab12", {"odd": 1}]):
            document = {"version": 3, "song": {"title": "Etude"}, "provenance": {"sourceKey": key}}
            asyncio.run(db_module.db_create_project(f"key-{number}", document, MOCK_USER["user_id"]))
        keys = {row["id"]: row["sourceKey"] for row in asyncio.run(self._list())}
        self.assertEqual(keys["key-0"], "midi:120:ab12")
        self.assertIsInstance(keys["key-1"], (str, type(None)))

    # ------------------------------------------------------------------
    # save_project (create)
    # ------------------------------------------------------------------

    def test_save_creates_collision_resistant_uuid_id(self):
        """New projects get a random UUID, not a title+timestamp string."""
        data = ProjectData(version=2, song={"title": "My Test Song", "sourceType": "midi"})
        result = asyncio.run(self._save(data))
        self.assertIsInstance(result, SaveResponse)
        self.assertTrue(result.ok)
        self.assertEqual(len(result.id), 32)
        int(result.id, 16)  # must be valid hex
        self.assertNotIn("My-Test-Song", result.id)

    def test_two_owners_same_title_same_second_do_not_collide(self):
        """Same title saved in the same second yields two independent projects."""
        data_a = ProjectData(version=2, song={"title": "Same", "sourceType": "midi"})
        data_b = ProjectData(version=2, song={"title": "Same", "sourceType": "midi"})
        id_a = asyncio.run(self._save_as(data_a, "user-a")).id
        id_b = asyncio.run(self._save_as(data_b, "user-b")).id

        self.assertNotEqual(id_a, id_b)
        loaded_a = asyncio.run(self._load_as(id_a, "user-a"))
        loaded_b = asyncio.run(self._load_as(id_b, "user-b"))
        self.assertEqual(loaded_a["song"]["title"], "Same")
        self.assertEqual(loaded_b["song"]["title"], "Same")
        # Neither owner sees the other's project.
        for project_id, stranger in ((id_a, "user-b"), (id_b, "user-a")):
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(self._load_as(project_id, stranger))
            self.assertEqual(ctx.exception.status_code, 404)

    def test_save_untitled_project(self):
        data = ProjectData(version=2, song={"title": "", "sourceType": "midi"})
        result = asyncio.run(self._save(data))
        self.assertTrue(result.ok)
        self.assertEqual(len(result.id), 32)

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

    def test_list_filters_by_user(self):
        asyncio.run(
            db_module.db_create_project(
                "proj-a",
                {"version": 2, "song": {"title": "User A Project", "sourceType": "midi"}},
                "user-a",
            )
        )
        asyncio.run(
            db_module.db_create_project(
                "proj-b",
                {"version": 2, "song": {"title": "User B Project", "sourceType": "midi"}},
                "user-b",
            )
        )

        result_a = asyncio.run(self._list_as("user-a"))
        self.assertEqual(len(result_a), 1)
        self.assertEqual(result_a[0]["title"], "User A Project")

        result_b = asyncio.run(self._list_as("user-b"))
        self.assertEqual(len(result_b), 1)
        self.assertEqual(result_b[0]["title"], "User B Project")

    # ------------------------------------------------------------------
    # update_project (owner-guarded)
    # ------------------------------------------------------------------

    def test_update_project_owner_succeeds(self):
        save_result = asyncio.run(self._save_as(ProjectData(song={"title": "A Owns", "sourceType": "midi"}), "user-a"))
        result = asyncio.run(
            self._update_as(save_result.id, ProjectData(song={"title": "A Updated", "sourceType": "midi"}), "user-a")
        )
        self.assertTrue(result.ok)
        loaded = asyncio.run(self._load_as(save_result.id, "user-a"))
        self.assertEqual(loaded["song"]["title"], "A Updated")

    def test_update_project_other_user_isolated(self):
        save_result = asyncio.run(
            self._save_as(ProjectData(song={"title": "A Secret", "sourceType": "midi"}), "user-a")
        )
        with self.assertRaises(Exception) as ctx:
            asyncio.run(
                self._update_as(
                    save_result.id,
                    ProjectData(song={"title": "Hijacked", "sourceType": "midi"}),
                    "user-b",
                )
            )
        self.assertIn("404", str(ctx.exception))
        loaded = asyncio.run(self._load_as(save_result.id, "user-a"))
        self.assertEqual(loaded["song"]["title"], "A Secret")

    # ------------------------------------------------------------------
    # Ownership enforcement
    # ------------------------------------------------------------------

    def test_user_can_load_own_project(self):
        data = ProjectData(song={"title": "A Owns This", "sourceType": "midi"})
        save_result = asyncio.run(self._save_as(data, "user-a"))
        load_result = asyncio.run(self._load_as(save_result.id, "user-a"))
        self.assertEqual(load_result["song"]["title"], "A Owns This")

    def test_user_cannot_load_other_user_project(self):
        data = ProjectData(song={"title": "A Secret", "sourceType": "midi"})
        save_result = asyncio.run(self._save_as(data, "user-a"))
        with self.assertRaises(Exception) as ctx:
            asyncio.run(self._load_as(save_result.id, "user-b"))
        self.assertIn("404", str(ctx.exception))

    def test_user_can_delete_own_project(self):
        data = ProjectData(song={"title": "A Deletable", "sourceType": "midi"})
        save_result = asyncio.run(self._save_as(data, "user-a"))
        delete_result = asyncio.run(self._delete_as(save_result.id, "user-a"))
        self.assertTrue(delete_result.ok)
        with self.assertRaises(Exception) as ctx:
            asyncio.run(self._load_as(save_result.id, "user-a"))
        self.assertIn("404", str(ctx.exception))

    def test_user_cannot_delete_other_user_project(self):
        data = ProjectData(song={"title": "A Not Yours", "sourceType": "midi"})
        save_result = asyncio.run(self._save_as(data, "user-a"))
        with self.assertRaises(Exception) as ctx:
            asyncio.run(self._delete_as(save_result.id, "user-b"))
        self.assertIn("404", str(ctx.exception))
        load_result = asyncio.run(self._load_as(save_result.id, "user-a"))
        self.assertEqual(load_result["song"]["title"], "A Not Yours")

    def test_unauthenticated_cannot_load_project(self):
        from workers.api.auth import get_current_user

        with self.assertRaises(Exception) as ctx:
            asyncio.run(get_current_user(token=None))
        self.assertIn("401", str(ctx.exception))

    # ------------------------------------------------------------------
    # PostgreSQL SQL path (no live database needed)
    # ------------------------------------------------------------------

    def test_postgres_create_uses_insert_without_upsert(self):
        orig_use = db_module._use_postgres
        orig_conn = db_module._pg_connection
        db_module._use_postgres = lambda: True
        db_module._pg_connection = _fake_pg_connection
        try:
            created = asyncio.run(
                db_module.db_create_project(
                    "pg-1",
                    {"song": {"title": "PG", "sourceType": "midi"}},
                    "user-pg",
                )
            )
            self.assertTrue(created)
            # The fake recorded the INSERT ... ON CONFLICT DO NOTHING statement.
            sql, args = _last_query(db_module)
            self.assertIn("INSERT INTO projects", sql)
            self.assertIn("ON CONFLICT (id) DO NOTHING", sql)
            self.assertIn("user-pg", args)
        finally:
            db_module._use_postgres = orig_use
            db_module._pg_connection = orig_conn

    def test_postgres_update_requires_owner_match(self):
        orig_use = db_module._use_postgres
        orig_conn = db_module._pg_connection
        db_module._use_postgres = lambda: True
        db_module._pg_connection = _fake_pg_connection
        try:
            updated = asyncio.run(
                db_module.db_update_project(
                    "pg-1",
                    {"song": {"title": "PG Updated", "sourceType": "midi"}},
                    "user-pg",
                )
            )
            self.assertEqual(updated, "updated")
            sql, args = _last_query(db_module)
            self.assertIn("UPDATE projects", sql)
            self.assertIn("WHERE id = $", sql)
            self.assertIn("AND user_id = $", sql)
            self.assertIn("user-pg", args)
        finally:
            db_module._use_postgres = orig_use
            db_module._pg_connection = orig_conn

    # ------------------------------------------------------------------
    # Helpers — pass mock current_user to satisfy FastAPI Depends
    # ------------------------------------------------------------------

    async def _list(self):
        from workers.api.routes_projects import list_projects

        return await list_projects(current_user=MOCK_USER)

    async def _list_as(self, user_id):
        from workers.api.routes_projects import list_projects

        return await list_projects(current_user={"user_id": user_id, "username": "u"})

    async def _save_as(self, data, user_id):
        from workers.api.routes_projects import save_project

        return await save_project(data, current_user={"user_id": user_id, "username": "u"})

    async def _update_as(self, project_id, data, user_id):
        from workers.api.routes_projects import update_project

        return await update_project(project_id, data, current_user={"user_id": user_id, "username": "u"})

    async def _load_as(self, project_id, user_id):
        from workers.api.routes_projects import load_project

        return await load_project(project_id, current_user={"user_id": user_id, "username": "u"})

    async def _delete_as(self, project_id, user_id):
        from workers.api.routes_projects import delete_project_endpoint

        return await delete_project_endpoint(project_id, current_user={"user_id": user_id, "username": "u"})

    async def _save(self, data: ProjectData):
        from workers.api.routes_projects import save_project

        return await save_project(data, current_user=MOCK_USER)

    async def _load(self, project_id: str):
        from workers.api.routes_projects import load_project

        return await load_project(project_id, current_user=MOCK_USER)

    async def _delete(self, project_id: str):
        from workers.api.routes_projects import delete_project_endpoint

        return await delete_project_endpoint(project_id, current_user=MOCK_USER)


def _last_query(db_module):
    return db_module._last_conn.queries[-1]


if __name__ == "__main__":
    unittest.main()
