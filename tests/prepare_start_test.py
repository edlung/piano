"""Prepare → explicit start creation contract (ratified SOL-C08 fix).

Real FastAPI app, routes, DB, executor, recovery and sweep against a temp
SQLite database and temp storage; only the heavy ML/yt-dlp boundary is fake.
"""

import asyncio
import json
import time
import unittest
from datetime import datetime, timedelta
from pathlib import Path

from audio_jobs_api_test import ApiTestCase, _bearer, _wav_bytes
from job_support import TempDatabase

from workers.api import db as db_module
from workers.api import prepared_storage, routes_audio_import
from workers.api.reconciliation import reconcile_jobs

FRAMING = 1024


def _prepare(case, headers=None, payload=None):
    if payload is None:
        response = case.client.post(
            "/api/audio-import/jobs",
            data={"sourceType": "file"},
            files={"file": ("song.wav", _wav_bytes(), "audio/wav")},
            headers=headers or {},
        )
    else:
        response = case.client.post("/api/audio-import/jobs", json=payload, headers=headers or {})
    case.assertEqual(response.status_code, 200, response.text)
    return response.json()


def _cap(prepared):
    return {"X-Job-Capability": prepared["capability"]}


class PrepareStartFlowTest(ApiTestCase):
    def test_selected_model_survives_prepare_and_reaches_worker(self):
        for backend in ("piano_transcription", "transkun"):
            with self.subTest(backend=backend):
                prepared = _prepare(
                    self, payload={"sourceType": "youtube", "url": "https://youtu.be/abc123", "backend": backend}
                )
                job = asyncio.run(db_module.db_get_job(prepared["jobId"]))
                self.assertEqual(job["backend"], backend)
                response = self.client.post(f"/api/audio-import/jobs/{prepared['jobId']}/start", headers=_cap(prepared))
                self.assertEqual(response.status_code, 200)
                self.wait_status(prepared["jobId"], _cap(prepared), {"completed"})
                self.assertEqual(self.transcriber.backends[-1], backend)

    def test_file_model_selection_is_persisted(self):
        response = self.client.post(
            "/api/audio-import/jobs",
            data={"backend": "transkun"},
            files={"file": ("song.wav", _wav_bytes(), "audio/wav")},
        )
        self.assertEqual(response.status_code, 200, response.text)
        job = asyncio.run(db_module.db_get_job(response.json()["jobId"]))
        self.assertEqual(job["backend"], "transkun")

    def test_unknown_model_is_rejected_without_execution(self):
        response = self.client.post(
            "/api/audio-import/jobs",
            json={"sourceType": "youtube", "url": "https://youtu.be/abc123", "backend": "invalid"},
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.transcriber.calls, 0)

    def test_prepare_never_executes_and_is_never_dispatched(self):
        prepared = _prepare(self)
        self.assertEqual(prepared["status"], "prepared")
        self.assertIn("expiresAt", prepared)
        job = asyncio.run(db_module.db_get_job(prepared["jobId"]))
        self.assertEqual(job["status"], "prepared")
        self.assertTrue(Path(job["filePath"]).is_file(), "source staged under the server path")
        self.assertTrue(Path(job["jobDir"]).is_relative_to(routes_audio_import.STORAGE_DIR.resolve()))
        self.assertEqual(job["stagedBytes"], len(_wav_bytes()))
        self.assertEqual(asyncio.run(reconcile_jobs(self._never_enqueue)), [])
        time.sleep(0.5)
        self.assertEqual(self.transcriber.calls, 0)
        self.assertEqual(asyncio.run(db_module.db_get_job(prepared["jobId"]))["status"], "prepared")

    async def _never_enqueue(self, job_id, kind):
        raise AssertionError("recovery must never dispatch a prepared reservation")

    def test_explicit_start_runs_once_and_is_idempotent(self):
        prepared = _prepare(self)
        first = self.client.post(f"/api/audio-import/jobs/{prepared['jobId']}/start", headers=_cap(prepared))
        self.assertEqual(first.status_code, 200, first.text)
        self.assertIn(first.json()["status"], {"queued", "processing", "completed"})
        again = self.client.post(f"/api/audio-import/jobs/{prepared['jobId']}/start", headers=_cap(prepared))
        self.assertEqual(again.status_code, 200)
        self.wait_status(prepared["jobId"], _cap(prepared), {"completed"})
        after = self.client.post(f"/api/audio-import/jobs/{prepared['jobId']}/start", headers=_cap(prepared))
        self.assertEqual((after.status_code, after.json()["status"]), (200, "completed"))
        self.assertEqual(self.transcriber.calls, 1, "duplicate starts never execute twice")
        job = asyncio.run(db_module.db_get_job(prepared["jobId"]))
        self.assertEqual((job["attempts"], job["stagedBytes"]), (1, 0))

    def test_cancelled_reservation_is_removed_and_never_starts(self):
        prepared = _prepare(self)
        job_dir = Path(asyncio.run(db_module.db_get_job(prepared["jobId"]))["jobDir"])
        reply = self.client.delete(f"/api/audio-import/jobs/{prepared['jobId']}", headers=_cap(prepared))
        self.assertEqual(reply.json(), {"jobId": prepared["jobId"], "status": "cancelled"})
        self.assertFalse(job_dir.exists(), "staged files removed by the winner")
        start = self.client.post(f"/api/audio-import/jobs/{prepared['jobId']}/start", headers=_cap(prepared))
        self.assertEqual(start.status_code, 409)
        job = asyncio.run(db_module.db_get_job(prepared["jobId"]))
        self.assertEqual((job["status"], job["stagedBytes"]), ("cancelled", 0))
        self.assertEqual(self.transcriber.calls, 0)

    def test_expired_reservation_is_rejected_at_start_even_before_the_sweep(self):
        prepared = _prepare(self)
        self._expire_now(prepared["jobId"])
        start = self.client.post(f"/api/audio-import/jobs/{prepared['jobId']}/start", headers=_cap(prepared))
        self.assertEqual(start.status_code, 409)
        job = asyncio.run(db_module.db_get_job(prepared["jobId"]))
        self.assertEqual((job["status"], job["stage"], job["stagedBytes"]), ("cancelled", "expired", 0))
        self.assertFalse(Path(job["jobDir"]).exists())
        self.assertEqual(self.transcriber.calls, 0)

    def test_sweep_expires_reservations_and_removes_files(self):
        reservations = [_prepare(self) for _ in range(3)]
        prepared = [item["jobId"] for item in reservations]
        # Advance only the sweep under test. Backdating the shared DB rows
        # lets the app's periodic recovery loop win the same expirations.
        expiry = [datetime.fromisoformat(item["expiresAt"]) for item in reservations]
        root = routes_audio_import.STORAGE_DIR
        before = min(expiry) - timedelta(microseconds=1)
        self.assertEqual(asyncio.run(prepared_storage.sweep_prepared(root, now=before)), [])
        actions = asyncio.run(prepared_storage.sweep_prepared(root, now=max(expiry)))
        self.assertEqual(sorted(job_id for job_id, action in actions if action == "expired"), sorted(prepared))
        for job_id in prepared:
            job = asyncio.run(db_module.db_get_job(job_id))
            self.assertEqual((job["status"], job["stage"], job["stagedBytes"]), ("cancelled", "expired", 0))
            self.assertFalse(Path(job["jobDir"]).exists())
        self.assertEqual(asyncio.run(db_module.db_staging_usage()), (0, 0))
        self.assertEqual(asyncio.run(prepared_storage.sweep_prepared(root, now=max(expiry))), [])

    def test_reservation_and_handle_survive_restart_then_expire(self):
        prepared = _prepare(self)
        self.client.__exit__(None, None, None)  # API process stops
        from fastapi.testclient import TestClient

        self.client = TestClient(self.client.app).__enter__()  # restarted
        status = self.client.get(f"/api/audio-import/jobs/{prepared['jobId']}", headers=_cap(prepared))
        self.assertEqual(status.json()["status"], "prepared", "handle valid after restart")
        self._expire_now(prepared["jobId"])
        self.client.__exit__(None, None, None)
        self.client = TestClient(self.client.app).__enter__()  # startup sweep
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            job = asyncio.run(db_module.db_get_job(prepared["jobId"]))
            # The sweep commits the expiry before the winner removes the staged
            # files, so "cancelled" alone does not mean the cleanup has finished.
            if job["status"] == "cancelled" and not Path(job["jobDir"]).exists():
                break
            time.sleep(0.05)
        self.assertEqual((job["status"], job["stage"]), ("cancelled", "expired"))
        self.assertFalse(Path(job["jobDir"]).exists())
        self.assertEqual(self.transcriber.calls, 0)

    def test_youtube_prepare_downloads_nothing(self):
        prepared = _prepare(self, payload={"sourceType": "youtube", "url": "https://www.youtube.com/watch?v=abc123"})
        time.sleep(0.3)
        self.assertEqual(self.services.youtube.urls, [])
        job = asyncio.run(db_module.db_get_job(prepared["jobId"]))
        self.assertEqual((job["status"], job["stagedBytes"]), ("prepared", 0))

    def _expire_now(self, job_id):
        import sqlite3

        past = db_module._iso(db_module.utcnow() - timedelta(seconds=1))
        with sqlite3.connect(self.db.path) as conn:
            conn.execute("UPDATE audio_jobs SET prepared_expires_at = ? WHERE id = ?", (past, job_id))


class LostStartResponseTest(ApiTestCase):
    transcriber_mode = "noninterruptible"

    def test_stored_handle_cancels_after_start_was_accepted(self):
        """The start reply is lost: the pre-persisted handle still cancels it."""
        prepared = _prepare(self)
        self.client.post(f"/api/audio-import/jobs/{prepared['jobId']}/start", headers=_cap(prepared))  # reply "lost"
        self.assertTrue(self.transcriber.entered.wait(5))
        status = self.client.get(f"/api/audio-import/jobs/{prepared['jobId']}", headers=_cap(prepared)).json()
        self.assertEqual(status["status"], "processing", "authorized status resolves the uncertain start")
        reply = self.client.delete(f"/api/audio-import/jobs/{prepared['jobId']}", headers=_cap(prepared)).json()
        self.assertTrue(reply["cancelRequested"])
        self.transcriber.release.set()
        self.wait_status(prepared["jobId"], _cap(prepared), {"cancelled"})
        self.assertEqual(self.transcriber.active, 0)


class QuotaTest(ApiTestCase):
    def setUp(self):
        super().setUp()
        self._saved_quota = (routes_audio_import.MAX_PREPARED_JOBS, routes_audio_import.MAX_PREPARED_BYTES)

    def tearDown(self):
        routes_audio_import.MAX_PREPARED_JOBS, routes_audio_import.MAX_PREPARED_BYTES = self._saved_quota
        super().tearDown()

    def _prepare_status(self):
        return self.client.post(
            "/api/audio-import/jobs",
            data={"sourceType": "file"},
            files={"file": ("song.wav", _wav_bytes(), "audio/wav")},
        )

    def _dirs(self):
        root = routes_audio_import.STORAGE_DIR
        return sorted(p.name for p in root.iterdir()) if root.exists() else []

    def test_reservation_count_quota(self):
        routes_audio_import.MAX_PREPARED_JOBS = 2
        first, second = _prepare(self), _prepare(self)
        rejected = self._prepare_status()
        self.assertEqual(rejected.status_code, 503)
        self.assertEqual(self._dirs(), sorted([first["jobId"], second["jobId"]]), "rejected staging removed")
        # Starting one frees a reservation slot.
        self.client.post(f"/api/audio-import/jobs/{first['jobId']}/start", headers=_cap(first))
        self.assertEqual(self._prepare_status().status_code, 200)

    def test_byte_quota_counts_files_whose_deletion_failed(self):
        size = len(_wav_bytes())
        # Intake is charged its whole request body (file + multipart framing)
        # until the file is staged; FRAMING covers the framing of one upload.
        routes_audio_import.MAX_PREPARED_BYTES = size * 2 + FRAMING
        prepared = _prepare(self)
        original = prepared_storage.remove_staged
        prepared_storage.remove_staged = lambda job_dir, root: False  # e.g. EBUSY
        try:
            self.client.delete(f"/api/audio-import/jobs/{prepared['jobId']}", headers=_cap(prepared))
            self.assertEqual(asyncio.run(db_module.db_staging_usage()), (0, size), "undeleted bytes still counted")
            _prepare(self)
            self.assertEqual(self._prepare_status().status_code, 503, "quota includes retained files")
        finally:
            prepared_storage.remove_staged = original
        actions = asyncio.run(prepared_storage.sweep_prepared(routes_audio_import.STORAGE_DIR))
        self.assertIn((prepared["jobId"], "staging_released"), actions, "the sweep retries the cleanup")
        self.assertEqual(asyncio.run(db_module.db_staging_usage())[1], size)
        self.assertEqual(self._prepare_status().status_code, 200)

    def test_refuses_to_delete_outside_storage_root(self):
        outside = Path(self.db.root) / "outside"
        outside.mkdir()
        (outside / "keep").write_text("x")
        self.assertFalse(prepared_storage.remove_staged(str(outside), routes_audio_import.STORAGE_DIR))
        self.assertTrue((outside / "keep").exists())


class AuthorizationMatrixTest(ApiTestCase):
    def test_start_and_status_require_the_principal(self):
        guest = _prepare(self)
        other_guest = _prepare(self)
        owned = _prepare(self, headers=_bearer("user-a"))
        self.assertNotIn("capability", owned)
        denied = {
            "id only": (guest["jobId"], {}),
            "wrong capability": (guest["jobId"], {"X-Job-Capability": "forged"}),
            "other job's capability": (guest["jobId"], _cap(other_guest)),
            "authenticated stranger": (guest["jobId"], _bearer("user-x")),
            "owner job, other user": (owned["jobId"], _bearer("user-b")),
            "owner job, guest capability": (owned["jobId"], _cap(guest)),
        }
        for name, (job_id, headers) in denied.items():
            with self.subTest(case=name):
                for method, path in (
                    ("POST", f"/api/audio-import/jobs/{job_id}/start"),
                    ("GET", f"/api/audio-import/jobs/{job_id}"),
                    ("DELETE", f"/api/audio-import/jobs/{job_id}"),
                ):
                    self.assertEqual(
                        self.client.request(method, path, headers=headers).status_code, 404, (name, method)
                    )
        for job in (guest, other_guest):
            self.assertEqual(asyncio.run(db_module.db_get_job(job["jobId"]))["status"], "prepared")
        ok = self.client.post(f"/api/audio-import/jobs/{owned['jobId']}/start", headers=_bearer("user-a"))
        self.assertEqual(ok.status_code, 200)

    def test_expired_capability_cannot_start(self):
        import sqlite3

        prepared = _prepare(self)
        with sqlite3.connect(self.db.path) as conn:
            conn.execute(
                "UPDATE audio_jobs SET capability_expires_at = ? WHERE id = ?",
                ("2000-01-01T00:00:00.000000+00:00", prepared["jobId"]),
            )
        start = self.client.post(f"/api/audio-import/jobs/{prepared['jobId']}/start", headers=_cap(prepared))
        self.assertEqual(start.status_code, 404)

    def test_legacy_jobs_cannot_be_started_through_the_new_route(self):
        asyncio.run(
            db_module.db_create_job("audio_legacy", kind="audio_job", owner_user_id="user-a", status="prepared")
        )
        response = self.client.post("/api/audio-import/jobs/audio_legacy/start", headers=_bearer("user-a"))
        self.assertEqual(response.status_code, 404)


class StartCancelExpireRaceTest(unittest.TestCase):
    """Start, cancel and expiry compete atomically (20 iterations each)."""

    def test_exactly_one_winner_and_files_follow_the_winner(self):
        with TempDatabase() as tmp:
            root = Path(tmp.root) / "storage"

            async def one_round(index):
                job_id = f"race_{index}"
                job_dir = root / job_id
                job_dir.mkdir(parents=True)
                (job_dir / "source").write_bytes(b"RIFF")
                await db_module.db_create_job(
                    job_id,
                    status="prepared",
                    job_dir=str(job_dir),
                    prepared_expires_at=db_module.utcnow() + timedelta(seconds=60),
                    staged_bytes=4,
                )
                later = db_module.utcnow() + timedelta(seconds=120)
                start, cancel, expire = await asyncio.gather(
                    db_module.db_start_prepared(job_id, max_active=100),
                    prepared_storage.end_prepared(job_id, root, stage="cancelled", message="x"),
                    prepared_storage.sweep_prepared(root, now=later),
                )
                job = await db_module.db_get_job(job_id)
                winners = [start == "started", cancel, any(j == job_id and a == "expired" for j, a in expire)]
                return winners, job, job_dir

            async def scenario():
                results = []
                for index in range(20):
                    results.append(await one_round(index))
                return results

            for winners, job, job_dir in asyncio.run(scenario()):
                self.assertEqual(sum(winners), 1, winners)
                if winners[0]:
                    self.assertEqual(job["status"], "queued")
                    self.assertTrue(job_dir.exists(), "start-winning source is never deleted")
                else:
                    self.assertEqual(job["status"], "cancelled")
                    self.assertFalse(job_dir.exists())


class IntakeBoundsTest(unittest.TestCase):
    """Server intake counts actually received bytes and elapsed time."""

    def setUp(self):
        self.db = TempDatabase().__enter__()
        self._saved = (
            routes_audio_import.STORAGE_DIR,
            routes_audio_import.MAX_UPLOAD_BYTES,
            routes_audio_import.INTAKE_TIMEOUT_SECONDS,
        )
        routes_audio_import.STORAGE_DIR = Path(self.db.root) / "storage"
        from workers.api import rate_limit

        self.rate_limit = rate_limit
        self._rate = rate_limit.RATE_LIMIT_ENABLED
        rate_limit.RATE_LIMIT_ENABLED = False

    def tearDown(self):
        (
            routes_audio_import.STORAGE_DIR,
            routes_audio_import.MAX_UPLOAD_BYTES,
            routes_audio_import.INTAKE_TIMEOUT_SECONDS,
        ) = self._saved
        self.rate_limit.RATE_LIMIT_ENABLED = self._rate
        self.db.__exit__()

    def _multipart(self, payload: bytes) -> tuple[bytes, str]:
        boundary = "pianoboundary"
        body = (
            (
                f'--{boundary}\r\nContent-Disposition: form-data; name="sourceType"\r\n\r\nfile\r\n'
                f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.wav"\r\n'
                "Content-Type: audio/wav\r\n\r\n"
            ).encode()
            + payload
            + f"\r\n--{boundary}--\r\n".encode()
        )
        return body, f"multipart/form-data; boundary={boundary}"

    def _call(self, chunks, content_type, declared_length, delay=0.0, disconnect=False, stall=False):
        from workers.api.main import app

        queue = list(chunks)
        sent = []

        async def receive():
            if delay:
                await asyncio.sleep(delay)
            if queue:
                chunk = queue.pop(0)
                return {"type": "http.request", "body": chunk, "more_body": bool(queue) or disconnect or stall}
            if disconnect:
                return {"type": "http.disconnect"}
            await asyncio.sleep(3600)

        async def send(message):
            sent.append(message)

        scope = {
            "type": "http",
            "asgi": {"version": "3.0"},
            "http_version": "1.1",
            "method": "POST",
            "scheme": "http",
            "path": "/api/audio-import/jobs",
            "raw_path": b"/api/audio-import/jobs",
            "query_string": b"",
            "root_path": "",
            "headers": [
                (b"content-type", content_type.encode()),
                (b"content-length", str(declared_length).encode()),
            ],
            "client": ("127.0.0.1", 1234),
            "server": ("testserver", 80),
        }
        asyncio.run(asyncio.wait_for(app(scope, receive, send), timeout=30))
        start = next(m for m in sent if m["type"] == "http.response.start")
        body = b"".join(m.get("body", b"") for m in sent if m["type"] == "http.response.body")
        return start["status"], json.loads(body or b"{}")

    def _no_staging_left(self):
        root = routes_audio_import.STORAGE_DIR
        return not root.exists() or not any(root.iterdir())

    def test_oversize_body_is_rejected_by_actual_bytes_despite_small_content_length(self):
        routes_audio_import.MAX_UPLOAD_BYTES = 10_000
        body, content_type = self._multipart(b"x" * 200_000)
        chunks = [body[i : i + 8192] for i in range(0, len(body), 8192)]
        status, payload = self._call(chunks, content_type, declared_length=100)
        self.assertEqual(status, 413, payload)
        self.assertTrue(self._no_staging_left())
        self.assertEqual(asyncio.run(db_module.db_staging_usage()), (0, 0))

    def test_stalled_upload_hits_the_intake_deadline(self):
        routes_audio_import.INTAKE_TIMEOUT_SECONDS = 0.5
        body, content_type = self._multipart(b"x" * 1000)
        status, _ = self._call([body[:100]], content_type, declared_length=len(body), stall=True)
        self.assertEqual(status, 408)
        self.assertTrue(self._no_staging_left())

    def test_slow_trickle_cannot_extend_the_deadline(self):
        routes_audio_import.INTAKE_TIMEOUT_SECONDS = 0.6
        body, content_type = self._multipart(b"x" * 1000)
        chunks = [body[i : i + 50] for i in range(0, len(body), 50)]
        status, _ = self._call(chunks, content_type, declared_length=len(body), delay=0.05)
        self.assertEqual(status, 408)
        self.assertTrue(self._no_staging_left())

    def test_client_disconnect_during_upload(self):
        body, content_type = self._multipart(b"x" * 1000)
        status, _ = self._call([body[:200]], content_type, declared_length=len(body), disconnect=True)
        self.assertEqual(status, 400)
        self.assertTrue(self._no_staging_left())


if __name__ == "__main__":
    unittest.main()
