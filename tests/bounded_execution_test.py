"""Bounded execution and bounded broker calls (clean Opus F1/F3/F6).

Real tasks, runner, dispatch, recovery loop, routes and temp SQLite; fakes
replace only the ML boundary, Demucs and the broker client calls.
"""

import asyncio
import selectors
import signal
import threading
import time
import unittest
from datetime import timedelta
from pathlib import Path

from audio_jobs_api_test import ApiTestCase, _bearer, _wav_bytes
from job_support import FakeServices, FakeTranscriber, FastTiming, TempDatabase, create_queued_job

from workers.api import db as db_module
from workers.api import job_dispatch, job_runner, routes_audio_import
from workers.api.reconciliation import recovery_loop


class SoftTimeLimitTest(unittest.TestCase):
    """F1: Celery's soft time limit can never re-run one job without end."""

    def test_repeated_soft_time_limits_end_in_a_terminal_state(self):
        from celery.exceptions import SoftTimeLimitExceeded

        from workers import tasks

        def soft_limit(signum, frame):
            # Not how billiard delivers it: billiard raises at whatever bytecode
            # runs, and raised inside a loop callback or the monitor task the
            # exception is swallowed (by asyncio or the monitor) or a future never
            # resolves.  That is a known product gap; this test proves only the
            # attempt bound, so it delivers the limit from the loop's idle wait in
            # its selector and re-arms the timer otherwise.
            if not delivering[0]:
                return
            if frame is None or frame.f_code is not selectors.DefaultSelector.select.__code__:
                signal.setitimer(signal.ITIMER_REAL, 0.002)
                return
            raise SoftTimeLimitExceeded()

        fake = FakeTranscriber("cooperative")
        outcomes = []
        delivering = [True]
        with TempDatabase() as tmp, FakeServices(fake), FastTiming(lease=5, heartbeat=0.2, poll=0.05):
            asyncio.run(create_queued_job(tmp.root, "long"))
            previous = signal.signal(signal.SIGALRM, soft_limit)
            try:
                for _ in range(5):  # every redelivery the recovery sweep would make
                    signal.setitimer(signal.ITIMER_REAL, 0.5)
                    try:
                        outcomes.append(tasks.process_audio_import_job.run("long")["outcome"])
                    except SoftTimeLimitExceeded:
                        outcomes.append("soft_time_limit")
                    finally:
                        signal.setitimer(signal.ITIMER_REAL, 0)
            finally:
                # A handler run just after the last disarm may have re-armed it.
                delivering[0] = False
                signal.setitimer(signal.ITIMER_REAL, 0)
                signal.signal(signal.SIGALRM, previous)
            job = asyncio.run(db_module.db_get_job("long"))
        self.assertEqual(fake.calls, job_runner.JOB_MAX_ATTEMPTS, outcomes)
        self.assertEqual(outcomes[: job_runner.JOB_MAX_ATTEMPTS], ["soft_time_limit"] * job_runner.JOB_MAX_ATTEMPTS)
        self.assertEqual(outcomes[job_runner.JOB_MAX_ATTEMPTS], "interrupted")
        self.assertEqual(set(outcomes[job_runner.JOB_MAX_ATTEMPTS + 1 :]), {"not_claimable"})
        self.assertEqual((job["status"], job["attempts"]), ("interrupted", job_runner.JOB_MAX_ATTEMPTS))
        self.assertEqual(fake.active, 0)

    def test_runner_time_limit_stops_and_fails_the_attempt(self):
        fake = FakeTranscriber("cooperative")
        saved = job_runner.JOB_MAX_RUNTIME_SECONDS
        job_runner.JOB_MAX_RUNTIME_SECONDS = 0.3
        try:
            with TempDatabase() as tmp, FakeServices(fake), FastTiming(lease=5, heartbeat=0.2, poll=0.05):

                async def scenario():
                    await create_queued_job(tmp.root, "slow")
                    began = time.monotonic()
                    outcome = await asyncio.wait_for(job_runner.run_job("slow"), 10)
                    return outcome, time.monotonic() - began, await db_module.db_get_job("slow")

                outcome, elapsed, job = asyncio.run(scenario())
        finally:
            job_runner.JOB_MAX_RUNTIME_SECONDS = saved
        self.assertEqual(outcome, "failed")
        self.assertLess(elapsed, 5)
        self.assertEqual((job["status"], job["message"]), ("failed", job_runner.TIME_LIMIT_MESSAGE))
        self.assertEqual((fake.calls, fake.active), (1, 0), "native work stopped, never retried")


class StalledBrokerTest(unittest.TestCase):
    """F3: a broker that accepts but never answers cannot hang callers."""

    def setUp(self):
        self._saved = (
            job_dispatch.BROKER_CALL_TIMEOUT_SECONDS,
            job_dispatch.JOB_EXECUTOR,
            job_dispatch.CELERY_ENABLED,
            job_dispatch._probe_celery,
        )
        job_dispatch.BROKER_CALL_TIMEOUT_SECONDS = 0.3
        job_dispatch._forget_probe()
        self.gate = threading.Event()

    def tearDown(self):
        self.gate.set()
        (
            job_dispatch.BROKER_CALL_TIMEOUT_SECONDS,
            job_dispatch.JOB_EXECUTOR,
            job_dispatch.CELERY_ENABLED,
            job_dispatch._probe_celery,
        ) = self._saved
        job_dispatch._forget_probe()
        deadline = time.monotonic() + 5
        while not job_dispatch._broker_slot.acquire(blocking=False):  # stalled thread ends
            self.assertLess(time.monotonic(), deadline)
            time.sleep(0.01)
        job_dispatch._broker_slot.release()

    def stalled(self, *args, **kwargs):
        self.gate.wait(30)
        return True

    def test_broker_calls_are_bounded_and_single_flight(self):
        async def scenario():
            began = time.monotonic()
            with self.assertRaises(TimeoutError):
                await job_dispatch._broker_call(self.stalled)
            first = time.monotonic() - began
            began = time.monotonic()
            with self.assertRaises(job_dispatch.BrokerBusy):
                await job_dispatch._broker_call(lambda: True)
            return first, time.monotonic() - began

        first, second = asyncio.run(scenario())
        self.assertLess(first, 1.0)
        self.assertLess(second, 0.1, "no further thread while one is stuck")

    def test_stalled_probe_reports_unavailable(self):
        job_dispatch.JOB_EXECUTOR, job_dispatch.CELERY_ENABLED = "celery", True
        job_dispatch._probe_celery = self.stalled
        began = time.monotonic()
        self.assertFalse(asyncio.run(job_dispatch.celery_available()))
        self.assertLess(time.monotonic() - began, 1.0)

    def test_stalled_send_keeps_the_job_queued_for_recovery(self):
        from workers import tasks

        job_dispatch.JOB_EXECUTOR, job_dispatch.CELERY_ENABLED = "celery", True
        job_dispatch._probe_celery = lambda: True
        tasks.process_audio_import_job.apply_async = self.stalled
        try:
            with TempDatabase() as tmp:

                async def scenario():
                    await create_queued_job(tmp.root, "stalled_send")
                    began = time.monotonic()
                    outcome = await job_dispatch.enqueue_job("stalled_send", "audio_import")
                    return outcome, time.monotonic() - began, await db_module.db_get_job("stalled_send")

                outcome, elapsed, job = asyncio.run(scenario())
        finally:
            del tasks.process_audio_import_job.apply_async
        self.assertEqual(outcome, "deferred")
        self.assertLess(elapsed, 1.5)
        self.assertEqual(job["status"], "queued")
        self.assertTrue(job["enqueuedAt"], "unknown send outcome: recovery re-sends it as a lost message")
        self.assertFalse(asyncio.run(job_dispatch.celery_available()), "broker marked unavailable")

    def test_prepared_sweep_continues_while_hand_off_hangs(self):
        saved_root = routes_audio_import.STORAGE_DIR
        with TempDatabase() as tmp:
            routes_audio_import.STORAGE_DIR = Path(tmp.root) / "storage"
            job_dir = routes_audio_import.STORAGE_DIR / "reservation"
            job_dir.mkdir(parents=True)
            (job_dir / "source").write_bytes(b"RIFF")

            async def never_returns(job_id, kind):
                await asyncio.Event().wait()

            async def scenario():
                await create_queued_job(Path(tmp.root), "needs_hand_off")
                await db_module.db_create_job(
                    "reservation",
                    status="prepared",
                    stage="prepared",
                    job_dir=str(job_dir),
                    prepared_expires_at=db_module.utcnow() + timedelta(seconds=0.3),
                    staged_bytes=4,
                )
                stop = asyncio.Event()
                loop_task = asyncio.ensure_future(recovery_loop(never_returns, stop, interval=0.1))
                try:
                    deadline = time.monotonic() + 5
                    while time.monotonic() < deadline:
                        job = await db_module.db_get_job("reservation")
                        state = (job["status"], job["stage"], job["stagedBytes"])  # bytes are released after rmtree
                        if state == ("cancelled", "expired", 0) and not job_dir.exists():
                            break
                        await asyncio.sleep(0.05)
                    return job
                finally:
                    stop.set()
                    loop_task.cancel()
                    await asyncio.gather(loop_task, return_exceptions=True)

            try:
                job = asyncio.run(scenario())
            finally:
                routes_audio_import.STORAGE_DIR = saved_root
            self.assertEqual((job["status"], job["stage"], job["stagedBytes"]), ("cancelled", "expired", 0))
            self.assertFalse(job_dir.exists())  # before TempDatabase cleanup removes the whole tree


class LegacySyncDemucsTest(ApiTestCase):
    """F6: the synchronous legacy path never runs Demucs inside the API."""

    def test_sync_demucs_request_is_refused_without_work(self):
        from workers.audio_analysis import audio_pipeline

        calls = []
        saved = audio_pipeline.run_demucs_separation
        audio_pipeline.run_demucs_separation = lambda *args, **kwargs: calls.append(args) or {}
        try:
            response = self.client.post(
                "/api/audio-jobs",
                data={"realTranscription": "0", "runDemucs": "1"},
                files={"audio": ("song.wav", _wav_bytes(), "audio/wav")},
                headers=_bearer("user-a"),
            )
        finally:
            audio_pipeline.run_demucs_separation = saved
        payload = response.json()
        self.assertFalse(payload.get("ok"), payload)
        self.assertIn("realTranscription=1", payload["error"])
        self.assertEqual(calls, [])
        uploads = self.storage / "uploads"
        self.assertFalse(uploads.exists() and any(uploads.iterdir()), "nothing written")

    def test_sync_mock_draft_still_works(self):
        response = self.client.post(
            "/api/audio-jobs",
            data={"mockTranscription": "1"},
            files={"audio": ("song.wav", _wav_bytes(), "audio/wav")},
            headers=_bearer("user-a"),
        )
        self.assertTrue(response.json()["ok"], response.text)


if __name__ == "__main__":
    unittest.main()
