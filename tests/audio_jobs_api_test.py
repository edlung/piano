"""HTTP-level contract tests for both audio job APIs.

The real FastAPI app (lifespan, local executor, recovery loop, routes, DB
layer) runs against a temporary SQLite database and temporary storage
directories; only the heavy transcription backend and yt-dlp are faked and
Celery is disabled, so jobs go through the bounded local executor.
"""

import asyncio
import io
import sqlite3
import tempfile
import threading
import time
import unittest
import wave
from datetime import timedelta
from pathlib import Path
from types import SimpleNamespace

from fastapi.testclient import TestClient
from job_support import FakeServices, FakeTranscriber, FastTiming, TempDatabase
from starlette.websockets import WebSocketDisconnect

from workers.api import db as db_module
from workers.api import job_dispatch, rate_limit, routes_audio, routes_audio_import
from workers.api.auth import create_access_token
from workers.api.reconciliation import reconcile_jobs


def _wav_bytes() -> bytes:
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(8000)
        wav.writeframes(b"\x00\x00" * 800)
    return buffer.getvalue()


def _bearer(user_id: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token({'sub': user_id, 'username': user_id})}"}


class ApiTestCase(unittest.TestCase):
    transcriber_mode = "ok"
    executor_policy: str | None = None  # None: development default ("auto")

    def setUp(self):
        self.db = TempDatabase().__enter__()
        self.storage = Path(tempfile.mkdtemp(prefix="piano_api_storage_", dir=self.db.root))
        self._saved = (
            routes_audio_import.STORAGE_DIR,
            routes_audio.UPLOAD_DIR,
            routes_audio.OUTPUT_DIR,
            job_dispatch.CELERY_ENABLED,
            rate_limit.RATE_LIMIT_ENABLED,
            routes_audio_import.MAX_ACTIVE_JOBS,
            routes_audio.MAX_ACTIVE_JOBS,
            job_dispatch.JOB_EXECUTOR,
            job_dispatch._probe_celery,
        )
        routes_audio_import.STORAGE_DIR = self.storage / "audio-import"
        routes_audio.UPLOAD_DIR = self.storage / "uploads"
        routes_audio.OUTPUT_DIR = self.storage / "generated"
        job_dispatch.CELERY_ENABLED = False
        if self.executor_policy is not None:
            # Production contract with an unreachable broker.
            job_dispatch.JOB_EXECUTOR = self.executor_policy
            job_dispatch.CELERY_ENABLED = True
            job_dispatch._probe_celery = lambda: False
            job_dispatch._forget_probe()
        rate_limit.RATE_LIMIT_ENABLED = False
        self.timing = FastTiming(lease=2.0, heartbeat=0.3).__enter__()
        self.transcriber = FakeTranscriber(self.transcriber_mode)
        self.services = FakeServices(self.transcriber).__enter__()
        self.youtube_validate = routes_audio_import.youtube_audio_service.validate_url
        from workers.api.main import app

        self.client = TestClient(app).__enter__()

    def tearDown(self):
        self.transcriber.release.set()
        self.client.__exit__(None, None, None)
        self.services.__exit__()
        self.timing.__exit__()
        (
            routes_audio_import.STORAGE_DIR,
            routes_audio.UPLOAD_DIR,
            routes_audio.OUTPUT_DIR,
            job_dispatch.CELERY_ENABLED,
            rate_limit.RATE_LIMIT_ENABLED,
            routes_audio_import.MAX_ACTIVE_JOBS,
            routes_audio.MAX_ACTIVE_JOBS,
            job_dispatch.JOB_EXECUTOR,
            job_dispatch._probe_celery,
        ) = self._saved
        job_dispatch._forget_probe()
        self.db.__exit__()

    # helpers ---------------------------------------------------------

    def create_file_job(self, headers=None, *, start=True):
        """Prepare a file import and (by default) explicitly start it."""
        response = self.client.post(
            "/api/audio-import/jobs",
            data={"sourceType": "file"},
            files={"file": ("song.wav", _wav_bytes(), "audio/wav")},
            headers=headers or {},
        )
        self.assertEqual(response.status_code, 200, response.text)
        prepared = response.json()
        self.assertEqual(prepared["status"], "prepared")
        if start:
            auth = dict(headers or {})
            if prepared.get("capability"):
                auth["X-Job-Capability"] = prepared["capability"]
            started = self.client.post(f"/api/audio-import/jobs/{prepared['jobId']}/start", headers=auth)
            self.assertEqual(started.status_code, 200, started.text)
        return prepared

    def wait_status(self, job_id, headers, statuses, timeout=10):
        deadline = time.monotonic() + timeout
        last = None
        while time.monotonic() < deadline:
            last = self.client.get(f"/api/audio-import/jobs/{job_id}", headers=headers)
            if last.status_code == 200 and last.json()["status"] in statuses:
                return last.json()
            time.sleep(0.05)
        self.fail(f"status never reached {statuses}: {last.status_code if last else None} {last.text if last else ''}")


class AudioImportFlowTest(ApiTestCase):
    def test_guest_file_import_end_to_end(self):
        created = self.create_file_job()
        job_id, capability = created["jobId"], created["capability"]
        cap = {"X-Job-Capability": capability}
        status = self.wait_status(job_id, cap, {"completed"})
        self.assertEqual(status["progress"], 100)

        result = self.client.get(f"/api/audio-import/jobs/{job_id}/result", headers=cap)
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json()["timelineTrack"]["notes"][0]["pitch"], 60)
        midi = self.client.get(f"/api/files/{job_id}/output.mid", headers=cap)
        self.assertEqual(midi.status_code, 200)
        self.assertTrue(midi.content.startswith(b"MThd"))
        # The accepted job processed exactly the uploaded bytes.
        job = asyncio.run(db_module.db_get_job(job_id))
        self.assertEqual(Path(job["filePath"]).read_bytes(), _wav_bytes())

    def test_file_name_without_latin_letters_is_accepted(self):
        for name in ("Лунная соната.wav", "夜曲.wav"):
            with self.subTest(name=name):
                response = self.client.post(
                    "/api/audio-import/jobs",
                    data={"sourceType": "file"},
                    files={"file": (name, _wav_bytes(), "audio/wav")},
                )
                self.assertEqual(response.status_code, 200, response.text)
                self.assertEqual(response.json()["status"], "prepared")

    def test_youtube_import_end_to_end(self):
        response = self.client.post(
            "/api/audio-import/jobs",
            json={"sourceType": "youtube", "url": "https://www.youtube.com/watch?v=abc123"},
        )
        self.assertEqual(response.status_code, 200, response.text)
        created = response.json()
        cap = {"X-Job-Capability": created["capability"]}
        time.sleep(0.3)
        self.assertEqual(self.services.youtube.urls, [], "prepare never downloads")
        started = self.client.post(f"/api/audio-import/jobs/{created['jobId']}/start", headers=cap)
        self.assertEqual(started.status_code, 200, started.text)
        self.wait_status(created["jobId"], cap, {"completed"})
        self.assertEqual(self.services.youtube.urls, ["https://www.youtube.com/watch?v=abc123"])

    def test_invalid_youtube_url_is_rejected_without_a_job(self):
        response = self.client.post("/api/audio-import/jobs", json={"sourceType": "youtube", "url": "https://x.com/a"})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(asyncio.run(db_module.db_count_active_jobs()), 0)

    def test_authenticated_owner_job_has_no_capability(self):
        created = self.create_file_job(headers=_bearer("user-a"))
        self.assertNotIn("capability", created)
        self.wait_status(created["jobId"], _bearer("user-a"), {"completed"})
        self.assertEqual(
            self.client.get(f"/api/audio-import/jobs/{created['jobId']}", headers=_bearer("user-b")).status_code, 404
        )
        self.assertEqual(self.client.get(f"/api/audio-import/jobs/{created['jobId']}").status_code, 404)

    def test_websocket_authenticates_by_message_and_reaches_terminal(self):
        created = self.create_file_job()
        with self.client.websocket_connect(f"/api/ws/jobs/{created['jobId']}") as ws:
            ws.send_json({"capability": created["capability"]})
            statuses = []
            while True:
                try:
                    message = ws.receive_json()
                except WebSocketDisconnect:
                    break
                statuses.append(message["status"])
                if message["status"] == "completed":
                    break
        self.assertEqual(statuses[-1], "completed")

    def test_websocket_rejects_wrong_capability(self):
        created = self.create_file_job()
        with self.client.websocket_connect(f"/api/ws/jobs/{created['jobId']}") as ws:
            ws.send_json({"capability": "wrong"})
            with self.assertRaises(WebSocketDisconnect) as ctx:
                ws.receive_json()
        self.assertEqual(ctx.exception.code, 4404)


class FailureFlowTest(ApiTestCase):
    transcriber_mode = "fail"

    def test_failure_message_reaches_status_and_result(self):
        created = self.create_file_job()
        cap = {"X-Job-Capability": created["capability"]}
        status = self.wait_status(created["jobId"], cap, {"failed"})
        self.assertEqual(status["error"], "No usable notes were detected.")
        result = self.client.get(f"/api/audio-import/jobs/{created['jobId']}/result", headers=cap)
        self.assertEqual(result.status_code, 400)
        self.assertEqual(result.json()["detail"], "No usable notes were detected.")


class CancelAndAdmissionTest(ApiTestCase):
    transcriber_mode = "noninterruptible"

    def test_cancel_processing_job_is_cooperative(self):
        created = self.create_file_job()
        cap = {"X-Job-Capability": created["capability"]}
        self.assertTrue(self.transcriber.entered.wait(5))
        reply = self.client.delete(f"/api/audio-import/jobs/{created['jobId']}", headers=cap).json()
        self.assertEqual(reply, {"jobId": created["jobId"], "status": "processing", "cancelRequested": True})
        time.sleep(0.3)
        status = self.client.get(f"/api/audio-import/jobs/{created['jobId']}", headers=cap).json()
        self.assertEqual(status["status"], "processing")
        self.assertTrue(status["cancelRequested"])
        self.transcriber.release.set()
        self.wait_status(created["jobId"], cap, {"cancelled"})
        result = self.client.get(f"/api/audio-import/jobs/{created['jobId']}/result", headers=cap)
        self.assertEqual(result.status_code, 409)

    def test_admission_applies_at_start_and_busy_reservation_stays_prepared(self):
        routes_audio_import.MAX_ACTIVE_JOBS = 1
        self.create_file_job()
        self.assertTrue(self.transcriber.entered.wait(5))
        second = self.create_file_job(start=False)  # preparing has its own quota
        cap = {"X-Job-Capability": second["capability"]}
        busy = self.client.post(f"/api/audio-import/jobs/{second['jobId']}/start", headers=cap)
        self.assertEqual(busy.status_code, 503)
        self.assertEqual(asyncio.run(db_module.db_count_active_jobs()), 1)
        job = asyncio.run(db_module.db_get_job(second["jobId"]))
        self.assertEqual(job["status"], "prepared", "a busy start does not consume the reservation")
        self.assertTrue(Path(job["filePath"]).is_file())
        self.assertEqual(self.transcriber.calls, 1)
        # Once capacity frees up, the same reservation starts.
        self.transcriber.release.set()
        self.wait_status(second["jobId"], cap, {"prepared"})
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            retry = self.client.post(f"/api/audio-import/jobs/{second['jobId']}/start", headers=cap)
            if retry.status_code == 200:
                break
            time.sleep(0.1)
        self.assertEqual(retry.status_code, 200, retry.text)
        self.wait_status(second["jobId"], cap, {"completed"})


class OwnershipMatrixTest(ApiTestCase):
    def test_modern_guest_job_access_matrix(self):
        created = self.create_file_job()
        job_id = created["jobId"]
        good = {"X-Job-Capability": created["capability"]}
        self.wait_status(job_id, good, {"completed"})
        other = self.create_file_job()
        principals = {
            "anonymous": {},
            "wrong capability": {"X-Job-Capability": "not-the-token"},
            "other job's capability": {"X-Job-Capability": other["capability"]},
            "authenticated stranger": _bearer("user-x"),
        }
        endpoints = [
            ("GET", f"/api/audio-import/jobs/{job_id}"),
            ("GET", f"/api/audio-import/jobs/{job_id}/result"),
            ("GET", f"/api/files/{job_id}/output.mid"),
            ("DELETE", f"/api/audio-import/jobs/{job_id}"),
        ]
        for name, headers in principals.items():
            for method, path in endpoints:
                with self.subTest(principal=name, endpoint=f"{method} {path}"):
                    self.assertEqual(self.client.request(method, path, headers=headers).status_code, 404)
        for method, path in endpoints[:3]:
            self.assertEqual(self.client.request(method, path, headers=good).status_code, 200)

    def test_expired_capability_is_rejected(self):
        created = self.create_file_job()
        job_id = created["jobId"]
        cap = {"X-Job-Capability": created["capability"]}
        self.wait_status(job_id, cap, {"completed"})
        import sqlite3

        with sqlite3.connect(self.db.path) as conn:
            conn.execute(
                "UPDATE audio_jobs SET capability_expires_at = ? WHERE id = ?",
                ("2000-01-01T00:00:00.000000+00:00", job_id),
            )
        self.assertEqual(self.client.get(f"/api/audio-import/jobs/{job_id}", headers=cap).status_code, 404)

    def test_legacy_status_cannot_read_modern_guest_job(self):
        """Sol B02: an authenticated user must not bypass the guest capability."""
        created = self.create_file_job()
        response = self.client.get(f"/api/audio-jobs/{created['jobId']}", headers=_bearer("attacker"))
        self.assertEqual(response.status_code, 404)
        self.assertNotIn("inputPath", response.text)

    def test_legacy_routes_are_owner_scoped_and_kind_scoped(self):
        asyncio.run(
            db_module.db_create_job(
                "audio_legacy_a", kind="audio_job", owner_user_id="user-a", status="completed", file_path="/private/a"
            )
        )
        asyncio.run(db_module.db_create_job("audio_ownerless", kind="audio_job", status="queued", file_path="/p"))
        self.assertEqual(self.client.get("/api/audio-jobs/audio_legacy_a", headers=_bearer("user-a")).status_code, 200)
        self.assertEqual(self.client.get("/api/audio-jobs/audio_legacy_a", headers=_bearer("user-b")).status_code, 404)
        self.assertEqual(self.client.get("/api/audio-jobs/audio_legacy_a").status_code, 401)
        self.assertEqual(self.client.get("/api/audio-jobs/audio_ownerless", headers=_bearer("user-a")).status_code, 404)
        # The modern contract never serves legacy jobs, even to their owner.
        for path in (
            "/api/audio-import/jobs/audio_legacy_a",
            "/api/audio-import/jobs/audio_legacy_a/result",
            "/api/files/audio_legacy_a/output.mid",
        ):
            self.assertEqual(self.client.get(path, headers=_bearer("user-a")).status_code, 404)
        self.assertEqual(
            self.client.delete("/api/audio-import/jobs/audio_legacy_a", headers=_bearer("user-a")).status_code, 404
        )


class LegacyContractTest(ApiTestCase):
    def setUp(self):
        super().setUp()
        import workers.audio_analysis.audio_pipeline as pipeline

        self.pipeline = pipeline
        self._saved_create = pipeline.create_audio_job
        self.pipeline_calls = []

        def fake_create(input_path, **kwargs):
            self.pipeline_calls.append(Path(input_path).read_bytes())
            return SimpleNamespace(
                status="ready_for_review",
                symbolicDraft={"title": "x", "tracks": []},
                environment={"transcriptionBackend": "fake"},
            )

        pipeline.create_audio_job = fake_create
        self._saved_write = pipeline.write_job
        pipeline.write_job = lambda job, path: Path(path).write_text('{"symbolicDraft": {"title": "x"}}')

    def tearDown(self):
        self.pipeline.create_audio_job = self._saved_create
        self.pipeline.write_job = self._saved_write
        super().tearDown()

    def test_legacy_real_job_runs_durably_and_maps_statuses(self):
        response = self.client.post(
            "/api/audio-jobs",
            data={"realTranscription": "1"},
            files={"audio": ("same.wav", _wav_bytes(), "audio/wav")},
            headers=_bearer("user-a"),
        )
        body = response.json()
        self.assertTrue(body["ok"], body)
        self.assertEqual(body["job"]["status"], "pending")
        job_id = body["job"]["jobId"]
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            status = self.client.get(f"/api/audio-jobs/{job_id}", headers=_bearer("user-a")).json()
            if status["status"] == "complete":
                break
            time.sleep(0.05)
        self.assertEqual(status["status"], "complete")
        self.assertEqual(status["job"]["symbolicDraft"]["title"], "x")
        self.assertEqual(self.pipeline_calls, [_wav_bytes()])

    def test_concurrent_same_filename_uploads_stay_isolated(self):
        """Sol B08: two owners upload ``same.wav`` concurrently."""
        from starlette.datastructures import UploadFile

        payloads = {"user-a": b"RIFF-owner-A", "user-b": b"RIFF-owner-B"}
        enqueued = []

        async def record_enqueue(job_id, kind):
            enqueued.append(job_id)
            return True

        saved_enqueue = routes_audio.enqueue_job
        routes_audio.enqueue_job = record_enqueue

        async def scenario():
            both_reading = asyncio.Barrier(2)

            class SlowUpload(UploadFile):
                async def read(self, size=-1):
                    await both_reading.wait()  # both requests are mid-read together
                    return await super().read(size)

            async def upload(owner):
                file = SlowUpload(filename="same.wav", file=io.BytesIO(payloads[owner]))
                return await routes_audio.create_audio_job_endpoint(
                    audio=file,
                    mockTranscription="0",
                    realTranscription="1",
                    runDemucs="0",
                    backend="auto",
                    current_user={"user_id": owner},
                    _rate=None,
                )

            return await asyncio.gather(upload("user-a"), upload("user-b"))

        try:
            replies = asyncio.run(scenario())
        finally:
            routes_audio.enqueue_job = saved_enqueue
        self.assertTrue(all(reply.ok for reply in replies), replies)
        job_ids = [reply.job["jobId"] for reply in replies]
        self.assertEqual(len(set(job_ids)), 2)
        self.assertEqual(sorted(enqueued), sorted(job_ids))
        for owner, job_id in zip(("user-a", "user-b"), job_ids, strict=True):
            job = asyncio.run(db_module.db_get_job(job_id))
            self.assertEqual(job["ownerUserId"], owner)
            self.assertEqual(Path(job["filePath"]).read_bytes(), payloads[owner])

    def test_celery_replay_after_completion_does_no_work(self):
        """Sol B04: a replayed legacy message must not re-run the pipeline."""
        from workers import tasks

        source = self.storage / "replay.wav"
        source.write_bytes(_wav_bytes())
        # The message is in the broker: the row is created already handed off
        # to Celery (one statement), so the app's recovery passes never see a
        # not-yet-enqueued job to dispatch locally.
        now = db_module._now()
        with sqlite3.connect(self.db.path) as conn:
            conn.execute(
                "INSERT INTO audio_jobs (id, kind, owner_user_id, file_path, job_dir, status, stage, "
                "task_id, dispatch_target, enqueued_at, created_at, updated_at) "
                "VALUES (?, 'audio_job', 'user-a', ?, ?, 'queued', 'queued', 'celery-task', 'celery', ?, ?, ?)",
                ("audio_replay", str(source), str(self.storage / "replay"), now, now, now),
            )
        first = tasks.process_audio_job.run("audio_replay", str(source), "/ignored/out.json", "/ignored/work")
        second = tasks.process_audio_job.run("audio_replay")
        self.assertEqual(first["outcome"], "completed")
        self.assertEqual(second["outcome"], "not_claimable")
        self.assertEqual(len(self.pipeline_calls), 1)
        job = asyncio.run(db_module.db_get_job("audio_replay"))
        self.assertEqual(job["status"], "completed")
        self.assertEqual(job["attempts"], 1)


class WebSocketExpiryTest(ApiTestCase):
    """SOL-C04: TTL applies to every delivery, not only to the WS handshake."""

    transcriber_mode = "noninterruptible"

    def _expire_capability_soon(self, job_id, seconds):
        import sqlite3

        expires = db_module._iso(db_module.utcnow() + timedelta(seconds=seconds))
        with sqlite3.connect(self.db.path) as conn:
            conn.execute("UPDATE audio_jobs SET capability_expires_at = ? WHERE id = ?", (expires, job_id))

    def test_established_socket_closes_when_capability_expires(self):
        created = self.create_file_job()
        self._expire_capability_soon(created["jobId"], 1.5)
        with self.client.websocket_connect(f"/api/ws/jobs/{created['jobId']}") as ws:
            ws.send_json({"capability": created["capability"]})
            first = ws.receive_json()
            self.assertEqual(first["jobId"], created["jobId"])
            time.sleep(2.0)
            asyncio.run(db_module.db_update_job(created["jobId"], message="after expiry"))
            with self.assertRaises(WebSocketDisconnect) as ctx:
                while True:
                    message = ws.receive_json()
                    self.assertNotEqual(message.get("message"), "after expiry", "delivered after expiry")
        self.assertEqual(ctx.exception.code, 4401)
        status = self.client.get(
            f"/api/audio-import/jobs/{created['jobId']}", headers={"X-Job-Capability": created["capability"]}
        )
        self.assertEqual(status.status_code, 404, "HTTP denies the expired capability as well")

    def test_established_socket_closes_when_access_token_expires(self):
        token = create_access_token({"sub": "user-a", "username": "a"}, expires_delta=timedelta(seconds=1.5))
        created = self.create_file_job(headers={"Authorization": f"Bearer {token}"})
        with self.client.websocket_connect(f"/api/ws/jobs/{created['jobId']}") as ws:
            ws.send_json({"token": token})
            ws.receive_json()
            # JWT "exp" has whole-second resolution (python-jose validates
            # against whole seconds), so a 1.5 s token may live up to ~2.5 s.
            time.sleep(3.2)
            asyncio.run(db_module.db_update_job(created["jobId"], message="after expiry"))
            with self.assertRaises(WebSocketDisconnect) as ctx:
                while True:
                    self.assertNotEqual(ws.receive_json().get("message"), "after expiry")
        self.assertEqual(ctx.exception.code, 4401)


class LifespanShutdownTest(ApiTestCase):
    """SOL-C02 through the real application lifespan."""

    transcriber_mode = "noninterruptible"

    def setUp(self):
        super().setUp()
        self.timing.__exit__()
        self.timing = FastTiming(lease=0.6, heartbeat=0.1, poll=0.05).__enter__()
        # The grace period elapses long before the native call returns.
        from workers.api import local_executor as executor_module

        self.executor_module = executor_module
        self._saved_grace = executor_module.LOCAL_SHUTDOWN_GRACE_SECONDS
        executor_module.LOCAL_SHUTDOWN_GRACE_SECONDS = 0.05

    def tearDown(self):
        self.executor_module.LOCAL_SHUTDOWN_GRACE_SECONDS = self._saved_grace
        super().tearDown()

    def test_shutdown_waits_for_native_work_and_keeps_its_lease(self):
        created = self.create_file_job()
        job_id = created["jobId"]
        self.assertTrue(self.transcriber.entered.wait(5))
        shutdown = threading.Thread(target=self.client.__exit__, args=(None, None, None))
        shutdown.start()
        observed = []
        for _ in range(8):  # 1.6 s: well past the 0.6 s lease
            time.sleep(0.2)
            job = asyncio.run(db_module.db_get_job(job_id))
            observed.append((job["status"], job["attempts"], job["heartbeatAt"]))
            # Another API process sweeping meanwhile must find nothing to recover.
            self.assertEqual(asyncio.run(reconcile_jobs(None)), [])
        self.assertTrue(shutdown.is_alive(), "lifespan shutdown returned while native work was running")
        self.assertTrue(all(status == "processing" and attempts == 1 for status, attempts, _ in observed))
        self.assertGreater(len({beat for *_, beat in observed}), 1, "heartbeat kept advancing during shutdown")
        self.transcriber.release.set()
        shutdown.join(15)
        self.assertFalse(shutdown.is_alive())
        job = asyncio.run(db_module.db_get_job(job_id))
        self.assertEqual((job["status"], job["attempts"]), ("queued", 1))
        self.assertEqual((self.transcriber.calls, self.transcriber.max_active), (1, 1))
        self.client = TestClient(self.client.app).__enter__()  # for tearDown symmetry


class ProductionPolicyTest(ApiTestCase):
    """M5: in production, ML never runs in the API process, even if the broker is down."""

    executor_policy = "celery"

    def test_broker_outage_keeps_job_durably_queued_without_local_execution(self):
        from workers.api.local_executor import local_executor

        self.assertIsNone(local_executor.instance_id, "local executor not started in production mode")
        created = self.create_file_job()
        time.sleep(1.0)
        job = asyncio.run(db_module.db_get_job(created["jobId"]))
        self.assertEqual(job["status"], "queued")
        self.assertEqual(job["enqueuedAt"], "", "no hand-off recorded while the broker is down")
        self.assertEqual(self.transcriber.calls, 0, "no ML work inside the API process")
        # The recovery sweep keeps trying (and keeps deferring) until workers return.
        self.assertEqual(asyncio.run(reconcile_jobs(job_dispatch.recovery_enqueue)), [])
        # Prolonged outage: a controlled, retryable failure instead of waiting forever.
        actions = asyncio.run(reconcile_jobs(job_dispatch.recovery_enqueue, queue_max_wait_seconds=0))
        self.assertIn((created["jobId"], "failed_unschedulable"), actions)
        status = self.client.get(
            f"/api/audio-import/jobs/{created['jobId']}", headers={"X-Job-Capability": created["capability"]}
        ).json()
        self.assertEqual(status["status"], "failed")
        self.assertIn("No processing worker", status["error"])

    def test_failed_send_clears_the_handoff_record(self):
        # No HTTP here: stop the app first, or its startup recovery pass may
        # list the queued job below and hand it off concurrently (racing this
        # test for enqueued_at and the broker slot).  tearDown's exit is a no-op.
        self.client.__exit__(None, None, None)
        sent = []

        class BrokenTask:
            @staticmethod
            def apply_async(**kwargs):
                sent.append(kwargs)
                raise ConnectionError("broker went away")

        from workers import tasks

        saved = tasks.process_audio_import_job
        job_dispatch._probe_celery = lambda: True
        # A cached "up": the failing send is the only broker call (no probe
        # thread can still hold the broker slot when the send acquires it).
        job_dispatch._celery_probe = (time.monotonic(), True)
        tasks.process_audio_import_job = BrokenTask
        try:
            asyncio.run(db_module.db_create_job("j", job_dir=str(self.storage), owner_user_id="u"))
            outcome = asyncio.run(job_dispatch.enqueue_job("j", "audio_import"))
        finally:
            tasks.process_audio_import_job = saved
        self.assertEqual(outcome, "deferred")
        self.assertEqual(len(sent), 1, "the send was attempted and failed")
        self.assertEqual(asyncio.run(db_module.db_get_job("j"))["enqueuedAt"], "")


if __name__ == "__main__":
    unittest.main()
