"""Durable ownership of prepare intake (SOL-C08-F02/F03/F05).

Real app, routes, multipart intake, DB, sweep and cleanup against a temp
SQLite database and temp storage.  Hard crashes run the real route in a
child process that dies with ``os._exit`` (no ``finally`` or cleanup runs);
the restart is this fresh process.
"""

import asyncio
import json
import shutil
import sqlite3
import subprocess
import sys
import tempfile
import unittest
from datetime import timedelta
from pathlib import Path

from job_support import TempDatabase

from workers.api import db as db_module
from workers.api import prepared_storage, rate_limit, routes_audio_import

REPO = Path(__file__).resolve().parent.parent
BOUNDARY = "pianointake"
PAYLOAD = b"RIFF" + bytes(range(256)) * 256  # 65540 bytes


def multipart(payload: bytes = PAYLOAD) -> bytes:
    return (
        (
            f'--{BOUNDARY}\r\nContent-Disposition: form-data; name="sourceType"\r\n\r\nfile\r\n'
            f'--{BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="song.wav"\r\n'
            "Content-Type: audio/wav\r\n\r\n"
        ).encode()
        + payload
        + f"\r\n--{BOUNDARY}--\r\n".encode()
    )


def scope(content_length: int | None) -> dict:
    headers = [(b"content-type", f"multipart/form-data; boundary={BOUNDARY}".encode())]
    if content_length is not None:
        headers.append((b"content-length", str(content_length).encode()))
    return {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": "POST",
        "scheme": "http",
        "path": "/api/audio-import/jobs",
        "raw_path": b"/api/audio-import/jobs",
        "query_string": b"",
        "root_path": "",
        "headers": headers,
        "client": ("127.0.0.1", 1234),
        "server": ("testserver", 80),
    }


async def call(app, content_length, receive) -> tuple[int, dict]:
    sent = []

    async def send(message):
        sent.append(message)

    await app(scope(content_length), receive, send)
    start = next(m for m in sent if m["type"] == "http.response.start")
    body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
    return start["status"], json.loads(body or b"{}")


def staged_files(root: Path) -> list[Path]:
    return sorted(p for p in root.rglob("*") if p.is_file()) if root.exists() else []


# The real route in a child process that dies abruptly at one boundary.
CHILD = r"""
import asyncio, json, os, sys
from pathlib import Path
root, boundary_kind, repo = Path(sys.argv[1]), sys.argv[2], sys.argv[3]
sys.path[:0] = [repo, repo + "/tests"]
from workers.api import db, rate_limit, routes_audio_import as routes
from intake_ownership_test import multipart, call, staged_files
db.SQLITE_PATH = root / "jobs.sqlite3"; db.DATABASE_URL = ""; db._migrate_sqlite(db.SQLITE_PATH)
routes.STORAGE_DIR = root / "storage"
rate_limit.RATE_LIMIT_ENABLED = False
from workers.api.main import app

def crash():
    files = staged_files(routes.STORAGE_DIR)
    (root / "marker.json").write_text(json.dumps({"files": len(files), "bytes": sum(p.stat().st_size for p in files)}))
    os._exit(73)

async def hard_exit(*args, **kwargs):
    crash()

if boundary_kind == "before_insert":
    routes.db_create_job = hard_exit
elif boundary_kind == "before_finish":
    routes.db_finish_intake = hard_exit
body = multipart()
chunks = [body[:40000], body[40000:]]

async def receive():
    if boundary_kind == "mid_write" and len(chunks) == 1:
        crash()  # the first chunk has been written; die while receiving more
    chunk = chunks.pop(0)
    return {"type": "http.request", "body": chunk, "more_body": bool(chunks)}

asyncio.run(call(app, len(body), receive))
sys.exit("crash boundary not reached")
"""


class HardCrashDuringIntakeTest(unittest.TestCase):
    """F02: a process death at any intake boundary leaves nothing untracked."""

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(prefix="piano_intake_crash_")
        self.root = Path(self.tmp.name)
        self._saved = (db_module.SQLITE_PATH, db_module.DATABASE_URL)

    def tearDown(self):
        db_module.SQLITE_PATH, db_module.DATABASE_URL = self._saved
        self.tmp.cleanup()

    def crash_then_restart(self, boundary_kind: str) -> dict:
        child = subprocess.run(
            [sys.executable, "-c", CHILD, str(self.root), boundary_kind, str(REPO)],
            cwd=self.root,
            capture_output=True,
            text=True,
            timeout=120,
        )
        self.assertEqual(child.returncode, 73, child.stderr[-2000:])
        # Restart: this process opens the same database and storage.
        db_module.SQLITE_PATH, db_module.DATABASE_URL = self.root / "jobs.sqlite3", ""
        return json.loads((self.root / "marker.json").read_text())

    def rows(self):
        with sqlite3.connect(self.root / "jobs.sqlite3") as conn:
            conn.row_factory = sqlite3.Row
            return [dict(r) for r in conn.execute("SELECT * FROM audio_jobs")]

    def assert_charged_then_swept(self, crash: dict):
        storage = self.root / "storage"
        [row] = self.rows()
        self.assertEqual((row["status"], row["stage"]), ("prepared", "receiving"))
        self.assertEqual(row["staged_bytes"], len(multipart()), "charged its whole body bound")
        self.assertGreaterEqual(row["staged_bytes"], crash["bytes"])
        usage = asyncio.run(db_module.db_staging_usage())
        self.assertEqual(usage, (1, len(multipart())), "the orphan counts against the quota")
        # Within the intake window the (possibly live) writer keeps its files.
        self.assertEqual(asyncio.run(prepared_storage.sweep_prepared(storage)), [])
        self.assertEqual(len(staged_files(storage)), crash["files"])
        # Bounded: TTL of a receiving row = intake deadline + grace.
        later = db_module.utcnow() + timedelta(
            seconds=routes_audio_import.INTAKE_TIMEOUT_SECONDS + routes_audio_import.INTAKE_EXPIRY_GRACE_SECONDS + 1
        )
        actions = asyncio.run(prepared_storage.sweep_prepared(storage, now=later))
        self.assertEqual(actions, [(row["id"], "expired")])
        self.assertEqual(staged_files(storage), [])
        self.assertEqual(asyncio.run(db_module.db_staging_usage()), (0, 0))
        [after] = self.rows()
        self.assertEqual((after["status"], after["stage"], after["staged_bytes"]), ("cancelled", "expired", 0))

    def test_crash_before_reservation_insert_stages_nothing(self):
        crash = self.crash_then_restart("before_insert")
        self.assertEqual(crash, {"files": 0, "bytes": 0}, "no byte is read before the durable reservation")
        self.assertEqual(self.rows(), [])
        self.assertEqual(staged_files(self.root / "storage"), [])

    def test_crash_while_writing_the_upload(self):
        crash = self.crash_then_restart("mid_write")
        self.assertEqual(crash["files"], 1)
        self.assertGreater(crash["bytes"], 0)
        self.assertLess(crash["bytes"], len(PAYLOAD), "partial file")
        self.assert_charged_then_swept(crash)

    def test_crash_after_the_source_is_written_before_it_is_prepared(self):
        crash = self.crash_then_restart("before_finish")
        self.assertEqual(crash, {"files": 1, "bytes": len(PAYLOAD)})
        self.assert_charged_then_swept(crash)


class ConcurrentIntakeAdmissionTest(unittest.TestCase):
    """F03: in-flight uploads are admitted and charged before any body byte is read."""

    def setUp(self):
        self.db = TempDatabase().__enter__()
        self._saved = (
            routes_audio_import.STORAGE_DIR,
            routes_audio_import.MAX_PREPARED_JOBS,
            routes_audio_import.MAX_PREPARED_BYTES,
            rate_limit.RATE_LIMIT_ENABLED,
        )
        routes_audio_import.STORAGE_DIR = self.db.root / "storage"
        rate_limit.RATE_LIMIT_ENABLED = False
        from workers.api.main import app

        self.app = app

    def tearDown(self):
        (
            routes_audio_import.STORAGE_DIR,
            routes_audio_import.MAX_PREPARED_JOBS,
            routes_audio_import.MAX_PREPARED_BYTES,
            rate_limit.RATE_LIMIT_ENABLED,
        ) = self._saved
        self.db.__exit__()

    def held_upload(self, gate: asyncio.Event, reads: list[int]):
        """First chunk at once, the rest only after *gate* (a slow client)."""
        body = multipart()
        chunks = [body[:40000], body[40000:]]

        async def receive():
            reads.append(1)
            if len(chunks) == 1:
                await gate.wait()
            chunk = chunks.pop(0)
            return {"type": "http.request", "body": chunk, "more_body": bool(chunks)}

        return receive

    def counting_upload(self, reads: list[int]):
        body = multipart()

        async def receive():
            reads.append(1)
            return {"type": "http.request", "body": body, "more_body": False}

        return receive

    async def concurrent(self, content_length):
        gate, first_reads = asyncio.Event(), []
        first = asyncio.create_task(call(self.app, content_length, self.held_upload(gate, first_reads)))
        while len(first_reads) < 2:  # first chunk staged, second still in flight
            await asyncio.sleep(0.01)
        in_flight = {
            "usage": await db_module.db_staging_usage(),
            "files": staged_files(routes_audio_import.STORAGE_DIR),
        }
        other_reads: list[list[int]] = [[], [], []]
        others = await asyncio.gather(
            *(call(self.app, content_length, self.counting_upload(reads)) for reads in other_reads)
        )
        in_flight["others"] = [status for status, _ in others]
        in_flight["other_body_reads"] = [len(reads) for reads in other_reads]
        in_flight["dirs"] = sorted(p.name for p in routes_audio_import.STORAGE_DIR.iterdir())
        gate.set()
        status, payload = await first
        return in_flight, status, payload

    def test_count_quota_includes_uploads_still_in_flight(self):
        routes_audio_import.MAX_PREPARED_JOBS = 1
        routes_audio_import.MAX_PREPARED_BYTES = 10 * len(multipart())
        in_flight, status, payload = asyncio.run(self.concurrent(len(multipart())))
        self.assertEqual(in_flight["usage"], (1, len(multipart())), "in-flight intake is charged its body bound")
        self.assertEqual(len(in_flight["files"]), 1)
        self.assertEqual(in_flight["others"], [503, 503, 503])
        self.assertEqual(in_flight["other_body_reads"], [0, 0, 0], "rejected before reading any body byte")
        self.assertEqual(in_flight["dirs"], [payload["jobId"]], "nothing staged for rejected uploads")
        self.assertEqual((status, payload["status"]), (200, "prepared"))
        self.assertEqual(asyncio.run(db_module.db_staging_usage()), (1, len(PAYLOAD)), "charge drops to staged bytes")

    def test_byte_quota_includes_uploads_still_in_flight(self):
        routes_audio_import.MAX_PREPARED_JOBS = 16
        routes_audio_import.MAX_PREPARED_BYTES = len(multipart()) * 3 // 2
        in_flight, status, _ = asyncio.run(self.concurrent(len(multipart())))
        self.assertEqual(in_flight["others"], [503, 503, 503])
        self.assertEqual(in_flight["other_body_reads"], [0, 0, 0])
        self.assertEqual(status, 200)

    def test_unknown_length_is_charged_the_maximum_body(self):
        routes_audio_import.MAX_PREPARED_JOBS = 16
        routes_audio_import.MAX_PREPARED_BYTES = 4 * 1024 * 1024 * 1024
        in_flight, status, _ = asyncio.run(self.concurrent(None))
        bound = routes_audio_import.MAX_UPLOAD_BYTES + routes_audio_import.UPLOAD_OVERHEAD_BYTES
        self.assertEqual(in_flight["usage"], (1, bound), "an unknown-length upload is charged the full bound")
        self.assertEqual(in_flight["others"], [200, 200, 200])
        self.assertEqual(status, 200)
        self.assertEqual(asyncio.run(db_module.db_staging_usage()), (4, 4 * len(PAYLOAD)))

    def test_declared_oversize_is_refused_without_a_reservation(self):
        reads: list[int] = []
        bound = routes_audio_import.MAX_UPLOAD_BYTES + routes_audio_import.UPLOAD_OVERHEAD_BYTES
        status, _ = asyncio.run(call(self.app, bound + 1, self.counting_upload(reads)))
        self.assertEqual((status, reads), (413, []))
        self.assertEqual(asyncio.run(db_module.db_staging_usage()), (0, 0))

    def test_receiving_reservation_can_never_be_started(self):
        async def scenario():
            await db_module.db_create_job(
                "receiving_job",
                status="prepared",
                stage=db_module.JOB_STAGE_RECEIVING,
                prepared_expires_at=db_module.utcnow() + timedelta(seconds=60),
                staged_bytes=10,
            )
            outcome = await db_module.db_start_prepared("receiving_job", max_active=8)
            return outcome, await db_module.db_get_job("receiving_job")

        outcome, job = asyncio.run(scenario())
        self.assertEqual(outcome, "missing")
        self.assertEqual((job["status"], job["stage"]), ("prepared", "receiving"))

    def test_writer_stops_at_its_deadline(self):
        from workers.api.upload_intake import IntakeLimitExceeded, stage_multipart

        body = multipart()
        target = self.db.root / "late-source"

        async def receive():
            return {"type": "http.request", "body": body, "more_body": False}

        with self.assertRaises(IntakeLimitExceeded) as raised:
            asyncio.run(
                stage_multipart(
                    receive,
                    f"multipart/form-data; boundary={BOUNDARY}",
                    target,
                    deadline=0.0,  # already past
                    validate_filename=lambda name: name,
                )
            )
        self.assertEqual(raised.exception.status_code, 408)
        self.assertEqual(target.read_bytes() if target.exists() else b"", b"", "no byte written after the deadline")


class AlreadyRemovedStagingTest(unittest.TestCase):
    """F05: cleanup is idempotent when the files are already gone."""

    def test_crash_after_delete_before_release_frees_the_charge(self):
        with TempDatabase() as tmp:
            root = Path(tmp.root) / "storage"

            async def scenario():
                job_dir = root / "ended"
                job_dir.mkdir(parents=True)
                (job_dir / "source").write_bytes(b"x" * 4100)
                quota = (16, 4100)
                await db_module.db_create_job(
                    "ended",
                    status="prepared",
                    job_dir=str(job_dir),
                    prepared_expires_at=db_module.utcnow() + timedelta(seconds=60),
                    staged_bytes=4100,
                    prepared_quota=quota,
                )
                won = await db_module.db_end_prepared("ended", stage="cancelled", message="x")
                shutil.rmtree(won)  # deleted; the process dies before db_release_staging
                charged = await db_module.db_staging_usage()
                blocked = await db_module.db_create_job(
                    "blocked", status="prepared", staged_bytes=4100, prepared_quota=quota
                )
                actions = await prepared_storage.sweep_prepared(root)
                admitted = await db_module.db_create_job(
                    "next", status="prepared", staged_bytes=4100, prepared_quota=quota
                )
                return charged, blocked, actions, await db_module.db_staging_usage(), admitted

            charged, blocked, actions, usage, admitted = asyncio.run(scenario())
        self.assertEqual((charged, blocked), ((0, 4100), "busy"))
        self.assertEqual(actions, [("ended", "staging_released")])
        self.assertEqual(admitted, "created")
        self.assertEqual(usage, (1, 4100))

    def test_missing_path_outside_the_root_is_still_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "storage"
            root.mkdir()
            self.assertFalse(prepared_storage.remove_staged(str(Path(tmp) / "elsewhere"), root))


if __name__ == "__main__":
    unittest.main()
