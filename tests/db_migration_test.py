"""SQLite schema upgrade: legacy data preservation and concurrent starters.

Sol P03 reproduced ``duplicate column name`` when two API processes upgraded
the same legacy database at once.  These tests fork several processes,
release them simultaneously and require every one to succeed.
"""

import multiprocessing
import sqlite3
import tempfile
import unittest
from pathlib import Path

from workers.api import db as db_module

LEGACY_SCHEMA = """
CREATE TABLE projects (
    id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT 'Untitled',
    source_type TEXT NOT NULL DEFAULT 'midi', data JSON NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, user_id TEXT
);
CREATE TABLE audio_jobs (
    id TEXT PRIMARY KEY, file_name TEXT NOT NULL, file_path TEXT NOT NULL,
    job_path TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
    backend TEXT, task_id TEXT, error TEXT, created_at TEXT NOT NULL
);
CREATE TABLE users (
    id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL,
    email TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
INSERT INTO projects VALUES ('p1', 'Song', 'midi', '{"song": {"title": "Song"}}', '2026-01-01', '2026-01-01', 'user-a');
INSERT INTO audio_jobs VALUES ('j-pending', 'a.wav', '/u/a.wav', '', 'pending', 'auto', 't-1', NULL, '2026-01-01T00:00:00+00:00');
INSERT INTO audio_jobs VALUES ('j-complete', 'b.wav', '/u/b.wav', '/g/b.json', 'complete', 'auto', 't-2', NULL, '2026-01-02T00:00:00+00:00');
INSERT INTO audio_jobs VALUES ('j-sync', 'c.wav', '/u/c.wav', '/g/c.json', 'ready_for_review', 'mock', NULL, NULL, '2026-01-03T00:00:00+00:00');
INSERT INTO audio_jobs VALUES ('j-failed', 'd.wav', '/u/d.wav', '', 'failed', 'auto', 't-4', 'boom', '2026-01-04T00:00:00+00:00');
"""


def _migrate_in_child(path: str, start, results) -> None:
    try:
        start.wait(10)
        db_module._migrate_sqlite(Path(path))
        results.put("ok")
    except BaseException as exc:  # noqa: BLE001 - report to parent
        results.put(f"{type(exc).__name__}: {exc}")


class SqliteMigrationTest(unittest.TestCase):
    def _legacy_db(self, root: Path, name: str) -> Path:
        path = root / name
        with sqlite3.connect(path) as conn:
            conn.executescript(LEGACY_SCHEMA)
        return path

    def test_upgrade_preserves_and_normalises_legacy_rows(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = self._legacy_db(Path(tmp), "legacy.db")
            db_module._migrate_sqlite(path)
            db_module._migrate_sqlite(path)  # idempotent
            with sqlite3.connect(path) as conn:
                conn.row_factory = sqlite3.Row
                rows = {row["id"]: row for row in conn.execute("SELECT * FROM audio_jobs")}
                project = conn.execute("SELECT * FROM projects WHERE id = 'p1'").fetchone()
                columns = {row[1] for row in conn.execute("PRAGMA table_info(audio_jobs)")}
            self.assertEqual(set(db_module._JOB_COLUMN_DDL) - columns, set())
            self.assertEqual(project["user_id"], "user-a")
            self.assertEqual({row["kind"] for row in rows.values()}, {"audio_job"})
            # L1: an active legacy row has no owner and no job directory — it can
            # never be read by anyone and must not run (it would write into CWD).
            self.assertEqual(rows["j-pending"]["status"], "interrupted")
            self.assertEqual(rows["j-pending"]["error"], db_module.LEGACY_QUARANTINE_ERROR)
            self.assertEqual(rows["j-complete"]["status"], "completed")
            self.assertEqual(rows["j-sync"]["status"], "completed")
            self.assertEqual(rows["j-failed"]["status"], "failed")
            self.assertEqual(rows["j-failed"]["error"], "boom")
            self.assertEqual(rows["j-pending"]["updated_at"], rows["j-pending"]["created_at"])
            # Legacy rows have no owner: nobody may read them through the API.
            self.assertIsNone(rows["j-complete"]["owner_user_id"])

    def test_concurrent_upgrades_never_fail(self):
        context = multiprocessing.get_context("fork")
        failures = []
        with tempfile.TemporaryDirectory() as tmp:
            for trial in range(8):
                path = self._legacy_db(Path(tmp), f"legacy-{trial}.db")
                start = context.Event()
                results = context.Queue()
                workers = [
                    context.Process(target=_migrate_in_child, args=(str(path), start, results)) for _ in range(4)
                ]
                for worker in workers:
                    worker.start()
                start.set()
                for worker in workers:
                    worker.join(30)
                outcomes = [results.get(timeout=5) for _ in workers]
                failures += [outcome for outcome in outcomes if outcome != "ok"]
                with sqlite3.connect(path) as conn:
                    count = conn.execute("SELECT COUNT(*) FROM audio_jobs").fetchone()[0]
                self.assertEqual(count, 4)
        self.assertEqual(failures, [])

    def test_fresh_database_gets_full_schema(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "fresh.db"
            db_module._migrate_sqlite(path)
            with sqlite3.connect(path) as conn:
                columns = {row[1] for row in conn.execute("PRAGMA table_info(audio_jobs)")}
            self.assertEqual(set(db_module._JOB_COLUMN_DDL) | {"id"}, columns)


if __name__ == "__main__":
    unittest.main()
