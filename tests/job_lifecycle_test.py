"""Durable job lifecycle: claim, fencing, cancellation, shutdown and recovery.

Runs the real runner, executor, reconciliation and DB layer against a
temporary SQLite database; only the heavy transcription backend is faked.
"""

import asyncio
import threading
import unittest
from datetime import timedelta
from pathlib import Path

from job_support import FakeServices, FakeTranscriber, FastTiming, TempDatabase, create_queued_job, wait_for
from starlette.requests import Request

from workers.api import db as db_module
from workers.api import job_runner
from workers.api import routes_audio_import as routes
from workers.api.job_lifecycle import guest_capability_expiry, hash_guest_capability, new_guest_capability
from workers.api.local_executor import LocalJobExecutor
from workers.api.reconciliation import reconcile_jobs, recovery_loop


def _request(headers=None):
    raw = [(k.lower().encode(), v.encode()) for k, v in (headers or {}).items()]
    return Request({"type": "http", "headers": raw})


class LifecycleTestCase(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.db = TempDatabase().__enter__()
        self.timing = FastTiming().__enter__()

    def tearDown(self):
        self.timing.__exit__()
        self.db.__exit__()

    async def job(self, job_id="job_1"):
        return await db_module.db_get_job(job_id)


class ClaimAndPublicationTest(LifecycleTestCase):
    async def test_completed_result_is_durable_and_attempt_scoped(self):
        with FakeServices(FakeTranscriber("ok")):
            await create_queued_job(self.db.root)
            outcome = await job_runner.run_job("job_1")
        job = await self.job()
        self.assertEqual(outcome, "completed")
        self.assertEqual(job["status"], "completed")
        self.assertEqual(job["attempts"], 1)
        self.assertEqual(job["leaseOwner"], "")
        self.assertEqual(job["result"]["timelineTrack"]["notes"][0]["pitch"], 60)
        self.assertTrue(job["jobPath"].endswith("attempt-1/output.mid"))
        self.assertTrue(Path(job["jobPath"]).is_file())

    async def test_redelivery_after_completion_does_no_work(self):
        fake = FakeTranscriber("ok")
        with FakeServices(fake):
            await create_queued_job(self.db.root)
            self.assertEqual(await job_runner.run_job("job_1"), "completed")
            midi = Path((await self.job())["jobPath"])
            stamp = midi.stat().st_mtime_ns
            self.assertEqual(await job_runner.run_job("job_1"), "not_claimable")
        self.assertEqual(fake.calls, 1)
        self.assertEqual(midi.stat().st_mtime_ns, stamp)
        self.assertEqual((await self.job())["attempts"], 1)

    async def test_concurrent_duplicate_deliveries_execute_once(self):
        fake = FakeTranscriber("ok")
        with FakeServices(fake), FastTiming(max_processing=4):
            await create_queued_job(self.db.root)
            outcomes = await asyncio.gather(*(job_runner.run_job("job_1") for _ in range(4)))
        self.assertEqual(sorted(outcomes).count("completed"), 1)
        self.assertEqual(fake.calls, 1)

    async def test_failure_message_is_recorded(self):
        with FakeServices(FakeTranscriber("fail")):
            await create_queued_job(self.db.root)
            self.assertEqual(await job_runner.run_job("job_1"), "failed")
        job = await self.job()
        self.assertEqual(job["status"], "failed")
        self.assertEqual(job["error"], "No usable notes were detected.")

    async def test_terminal_states_are_irreversible(self):
        await create_queued_job(self.db.root)
        self.assertTrue(await db_module.db_cancel_queued("job_1"))
        self.assertFalse(await db_module.db_transition_job("job_1", {"cancelled", "queued"}, "processing"))
        outcome, attempt = await db_module.db_claim_job("job_1", "w", 60)
        self.assertEqual((outcome, attempt), ("not_claimable", None))
        self.assertEqual((await self.job())["status"], "cancelled")


class CancellationTest(LifecycleTestCase):
    async def test_cancel_is_terminal_only_after_execution_stops(self):
        fake = FakeTranscriber("noninterruptible")
        with FakeServices(fake):
            await create_queued_job(self.db.root)
            task = asyncio.create_task(job_runner.run_job("job_1"))
            await asyncio.to_thread(fake.entered.wait, 5)
            self.assertTrue(await db_module.db_request_cancel("job_1"))
            await asyncio.sleep(0.3)  # several monitor ticks
            job = await self.job()
            # Execution is still running: the job must not claim to be cancelled.
            self.assertEqual(job["status"], "processing")
            self.assertTrue(job["cancelRequestedAt"])
            self.assertEqual(fake.active, 1)
            fake.release.set()
            outcome = await task
        job = await self.job()
        self.assertEqual(outcome, "cancelled")
        self.assertEqual(job["status"], "cancelled")
        self.assertEqual(fake.active, 0)
        self.assertIsNone(job["result"])  # finished work is not published as completed

    async def test_cooperative_backend_stops_at_checkpoint(self):
        fake = FakeTranscriber("cooperative")
        with FakeServices(fake):
            await create_queued_job(self.db.root)
            task = asyncio.create_task(job_runner.run_job("job_1"))
            await asyncio.to_thread(fake.entered.wait, 5)
            await db_module.db_request_cancel("job_1")
            outcome = await asyncio.wait_for(task, 5)  # no release needed
        self.assertEqual(outcome, "cancelled")
        self.assertEqual((await self.job())["status"], "cancelled")

    async def test_cancel_route_racing_a_claim_never_reports_cancelled_while_running(self):
        """Sol B01: the route saw ``queued`` but a worker claimed the job first."""
        fake = FakeTranscriber("noninterruptible")
        capability = new_guest_capability()
        with FakeServices(fake):
            await create_queued_job(
                self.db.root,
                guest_capability_hash=hash_guest_capability(capability),
                capability_expires_at=guest_capability_expiry(),
            )
            original = routes._authorized_job
            execution = {}

            async def authorize_then_claim(*args):
                snapshot = await original(*args)
                execution["task"] = asyncio.create_task(job_runner.run_job("job_1"))
                await asyncio.to_thread(fake.entered.wait, 5)
                return snapshot  # still says "queued"

            routes._authorized_job = authorize_then_claim
            try:
                reply = await routes.cancel_audio_import_job("job_1", _request({"X-Job-Capability": capability}), None)
            finally:
                routes._authorized_job = original
            job = await self.job()
            self.assertEqual(reply["status"], "processing")
            self.assertTrue(reply["cancelRequested"])
            self.assertEqual(job["status"], "processing")
            self.assertEqual(fake.active, 1)
            fake.release.set()
            outcome = await execution["task"]
        self.assertEqual(outcome, "cancelled")
        self.assertEqual((await self.job())["status"], "cancelled")

    async def test_queued_cancel_is_atomic_and_prevents_execution(self):
        fake = FakeTranscriber("ok")
        with FakeServices(fake):
            await create_queued_job(self.db.root)
            self.assertTrue(await db_module.db_cancel_queued("job_1"))
            self.assertEqual(await job_runner.run_job("job_1"), "not_claimable")
        self.assertEqual(fake.calls, 0)
        self.assertEqual((await self.job())["status"], "cancelled")


class FencingAndShutdownTest(LifecycleTestCase):
    async def test_stale_attempt_cannot_publish_after_takeover(self):
        first = FakeTranscriber("noninterruptible")
        with FakeServices(first):
            await create_queued_job(self.db.root)
            stale = asyncio.create_task(job_runner.run_job("job_1", worker_id="stale-worker"))
            await asyncio.to_thread(first.entered.wait, 5)
            # Recovery decides the lease expired (e.g. the worker was paused).
            later = db_module.utcnow() + timedelta(seconds=120)
            self.assertTrue(
                await db_module.db_recover_expired("job_1", 1, now=later, new_status="queued", message="retry")
            )
        second = FakeTranscriber("ok")
        with FakeServices(second):
            self.assertEqual(await job_runner.run_job("job_1", worker_id="fresh-worker"), "completed")
            first.release.set()
            self.assertEqual(await stale, "lease_lost")
        job = await self.job()
        self.assertEqual(job["status"], "completed")
        self.assertEqual(job["attempts"], 2)
        self.assertTrue(job["jobPath"].endswith("attempt-2/output.mid"))

    async def test_fenced_publication_blocks_a_stale_attempt_that_missed_the_takeover(self):
        """The stale worker's monitor never ticks; only the DB fence stops it."""
        first = FakeTranscriber("noninterruptible")
        with FakeServices(first), FastTiming(poll=60, heartbeat=60, lease=60):
            await create_queued_job(self.db.root)
            stale = asyncio.create_task(job_runner.run_job("job_1", worker_id="stale-worker"))
            await asyncio.to_thread(first.entered.wait, 5)
            later = db_module.utcnow() + timedelta(seconds=600)
            self.assertTrue(
                await db_module.db_recover_expired("job_1", 1, now=later, new_status="queued", message="retry")
            )
            self.assertEqual(await db_module.db_claim_job("job_1", "fresh-worker", 60), ("claimed", 2))
            first.release.set()
            self.assertEqual(await stale, "lease_lost")
        job = await self.job()
        self.assertEqual(job["status"], "processing")  # attempt 2 still owns it
        self.assertEqual(job["leaseOwner"], "fresh-worker")
        self.assertIsNone(job["result"])
        self.assertFalse(await db_module.db_fenced_finish("job_1", 1, "stale-worker", "completed"))

    async def test_shutdown_releases_job_only_after_thread_returns(self):
        fake = FakeTranscriber("noninterruptible")
        stop = threading.Event()
        with FakeServices(fake):
            await create_queued_job(self.db.root)
            task = asyncio.create_task(job_runner.run_job("job_1", stop_event=stop))
            await asyncio.to_thread(fake.entered.wait, 5)
            stop.set()
            await asyncio.sleep(0.3)
            self.assertEqual((await self.job())["status"], "processing")  # still running
            fake.release.set()
            self.assertEqual(await task, "released")
        job = await self.job()
        self.assertEqual(job["status"], "queued")
        self.assertEqual(job["leaseOwner"], "")
        self.assertEqual(job["enqueuedAt"], "")  # recovery will hand it out again

    async def test_executor_stop_waits_for_running_job(self):
        fake = FakeTranscriber("noninterruptible")
        executor = LocalJobExecutor(max_workers=1)
        executor.configure(job_runner.run_job, worker_id="local")
        with FakeServices(fake):
            await create_queued_job(self.db.root)
            await executor.start()
            self.assertTrue(await executor.try_submit("job_1"))
            await asyncio.to_thread(fake.entered.wait, 5)
            stopper = asyncio.create_task(executor.stop(grace_seconds=10))
            await asyncio.sleep(0.3)
            self.assertFalse(stopper.done())  # capacity is not released while the thread runs
            fake.release.set()
            await stopper
        self.assertEqual((await self.job())["status"], "queued")

    async def test_executor_dedupes_queued_ids(self):
        executor = LocalJobExecutor(max_workers=1, queue_size=4)
        gate = asyncio.Event()
        seen = []

        async def runner(job_id, **_):
            seen.append(job_id)
            await gate.wait()
            return "completed"

        executor.configure(runner)
        await executor.start()
        self.assertTrue(await executor.try_submit("a"))
        await asyncio.sleep(0.1)  # "a" is now running
        for _ in range(3):
            self.assertTrue(await executor.try_submit("b"))
        self.assertTrue(await executor.try_submit("a"))  # running id is not queued again
        gate.set()
        await asyncio.sleep(0.6)
        await executor.stop(grace_seconds=2)
        self.assertEqual(seen, ["a", "b"])


class RecoveryTest(LifecycleTestCase):
    async def _expire_lease(self, job_id="job_1", seconds_ago=5):
        past = db_module.utcnow() - timedelta(seconds=seconds_ago)
        import aiosqlite

        async with aiosqlite.connect(self.db.path) as conn:
            await conn.execute(
                "UPDATE audio_jobs SET lease_expires_at = ? WHERE id = ?", (db_module._iso(past), job_id)
            )
            await conn.commit()

    async def test_live_long_inference_is_never_interrupted(self):
        fake = FakeTranscriber("noninterruptible")
        submitted = []

        async def enqueue(job_id, kind):
            submitted.append(job_id)
            return True

        with FakeServices(fake), FastTiming(lease=0.6, heartbeat=0.1):
            await create_queued_job(self.db.root)
            task = asyncio.create_task(job_runner.run_job("job_1"))
            await asyncio.to_thread(fake.entered.wait, 5)
            for _ in range(15):  # 1.5 s > 2 lease periods, sweeping continuously
                actions = await reconcile_jobs(enqueue)
                self.assertEqual(actions, [])
                await asyncio.sleep(0.1)
            fake.release.set()
            self.assertEqual(await task, "completed")
        self.assertEqual(submitted, [])
        self.assertEqual((await self.job())["attempts"], 1)

    async def test_recent_crash_is_requeued_then_interrupted_at_attempt_limit(self):
        submitted = []

        async def enqueue(job_id, kind):
            submitted.append(job_id)
            await db_module.db_mark_enqueued(job_id)
            return True

        await create_queued_job(self.db.root)
        # A worker claimed it and died a moment ago (no heartbeat since).
        self.assertEqual((await db_module.db_claim_job("job_1", "dead", 60))[0], "claimed")
        await self._expire_lease(seconds_ago=1)
        actions = await reconcile_jobs(enqueue, max_attempts=2)
        self.assertIn(("job_1", "requeued"), actions)
        self.assertEqual(submitted, ["job_1"])
        self.assertEqual((await self.job())["status"], "queued")

        # Second attempt also dies -> attempt limit reached -> interrupted.
        self.assertEqual((await db_module.db_claim_job("job_1", "dead-again", 60))[0], "claimed")
        await self._expire_lease(seconds_ago=1)
        actions = await reconcile_jobs(enqueue, max_attempts=2)
        self.assertIn(("job_1", "interrupted"), actions)
        job = await self.job()
        self.assertEqual(job["status"], "interrupted")
        self.assertEqual(job["attempts"], 2)

    async def test_lost_enqueue_is_recovered_even_with_task_id(self):
        submitted = []

        async def enqueue(job_id, kind):
            submitted.append((job_id, kind))
            await db_module.db_mark_enqueued(job_id, task_id="new-task")
            return True

        await create_queued_job(self.db.root, "never_enqueued")
        await create_queued_job(self.db.root, "lost_message")
        await create_queued_job(self.db.root, "fresh")
        await db_module.db_mark_enqueued("lost_message", task_id="celery-task-1")
        await db_module.db_mark_enqueued("fresh", task_id="celery-task-2")
        import aiosqlite

        old = db_module._iso(db_module.utcnow() - timedelta(hours=1))
        async with aiosqlite.connect(self.db.path) as conn:
            await conn.execute("UPDATE audio_jobs SET enqueued_at = ? WHERE id = 'lost_message'", (old,))
            await conn.commit()

        actions = await reconcile_jobs(enqueue, lost_enqueue_seconds=120)
        self.assertEqual(
            sorted(job_id for job_id, action in actions if action == "reenqueued"), ["lost_message", "never_enqueued"]
        )
        self.assertEqual((await self.job("lost_message"))["taskId"], "new-task")

    async def test_queued_job_with_cancel_request_is_cancelled_by_sweep(self):
        await create_queued_job(self.db.root)
        await db_module.db_request_cancel("job_1")
        actions = await reconcile_jobs(None)
        self.assertEqual(actions, [("job_1", "cancelled")])
        self.assertEqual((await self.job())["status"], "cancelled")

    async def test_dead_job_with_cancel_request_becomes_cancelled(self):
        await create_queued_job(self.db.root)
        await db_module.db_claim_job("job_1", "dead", 60)
        await db_module.db_request_cancel("job_1")
        await self._expire_lease()
        actions = await reconcile_jobs(None)
        self.assertEqual(actions, [("job_1", "cancelled")])

    async def test_recovery_loop_is_periodic_not_startup_only(self):
        submitted = []

        async def enqueue(job_id, kind):
            submitted.append(job_id)
            await db_module.db_mark_enqueued(job_id)
            return True

        stop = asyncio.Event()
        loop_task = asyncio.create_task(recovery_loop(enqueue, stop, interval=0.1))
        await asyncio.sleep(0.25)  # startup pass(es) already ran with nothing to do
        await create_queued_job(self.db.root)  # crash between insert and enqueue
        await wait_for(lambda: asyncio.sleep(0, result=submitted == ["job_1"]), timeout=3)
        stop.set()
        await loop_task


class ConcurrencyTest(LifecycleTestCase):
    async def test_global_processing_limit_is_enforced_across_workers(self):
        fake = FakeTranscriber("noninterruptible")
        with FakeServices(fake), FastTiming(max_processing=1):
            await create_queued_job(self.db.root, "job_a")
            await create_queued_job(self.db.root, "job_b")
            first = asyncio.create_task(job_runner.run_job("job_a", worker_id="process-1"))
            await asyncio.to_thread(fake.entered.wait, 5)
            # Another process/worker tries to start the second job meanwhile.
            self.assertEqual(await job_runner.run_job("job_b", worker_id="process-2"), "busy")
            self.assertEqual((await self.job("job_b"))["status"], "queued")
            fake.release.set()
            self.assertEqual(await first, "completed")
            self.assertEqual(await job_runner.run_job("job_b", worker_id="process-2"), "completed")
        self.assertEqual(fake.max_active, 1)

    async def test_admission_bounds_active_jobs(self):
        await create_queued_job(self.db.root, "a")
        outcome = await db_module.db_create_job("b", max_active=1)
        self.assertEqual(outcome, "busy")
        self.assertIsNone(await db_module.db_get_job("b"))


class ShutdownOwnershipTest(LifecycleTestCase):
    """SOL-C02: live native work keeps its lease and its capacity until it returns."""

    async def _lease_and_heartbeat(self):
        job = await self.job()
        return job["leaseExpiresAt"], job["heartbeatAt"]

    async def test_short_grace_stop_never_detaches_live_native_work(self):
        fake = FakeTranscriber("noninterruptible")
        submitted = []

        async def enqueue(job_id, kind):
            submitted.append(job_id)
            return True

        executor = LocalJobExecutor(max_workers=1)
        executor.configure(job_runner.run_job, worker_id="local")
        with FakeServices(fake), FastTiming(lease=0.6, heartbeat=0.1, poll=0.05):
            await create_queued_job(self.db.root)
            await executor.start()
            self.assertTrue(await executor.try_submit("job_1"))
            await asyncio.to_thread(fake.entered.wait, 5)
            stopper = asyncio.create_task(executor.stop(grace_seconds=0.02))
            first_beat = (await self._lease_and_heartbeat())[1]
            for _ in range(8):  # 1.6 s > 2 lease periods; another process keeps sweeping
                await asyncio.sleep(0.2)
                self.assertEqual(await reconcile_jobs(enqueue), [])
                self.assertFalse(stopper.done(), "stop() returned while native work was still running")
                job = await self.job()
                self.assertEqual((job["status"], job["attempts"]), ("processing", 1))
            self.assertGreater((await self._lease_and_heartbeat())[1], first_beat, "heartbeat continued")
            fake.release.set()
            await stopper
        job = await self.job()
        self.assertEqual(job["status"], "queued", "handed back after the native call returned")
        self.assertEqual(job["attempts"], 1)
        self.assertEqual(submitted, [])
        self.assertEqual((fake.calls, fake.max_active), (1, 1))

    async def test_cancelling_the_runner_task_keeps_lease_until_thread_returns(self):
        fake = FakeTranscriber("noninterruptible")
        with FakeServices(fake), FastTiming(lease=0.6, heartbeat=0.1, poll=0.05):
            await create_queued_job(self.db.root)
            task = asyncio.create_task(job_runner.run_job("job_1"))
            await asyncio.to_thread(fake.entered.wait, 5)
            task.cancel()
            await asyncio.sleep(1.5)
            job = await self.job()
            self.assertEqual(job["status"], "processing")
            self.assertGreater(db_module._to_datetime(job["leaseExpiresAt"]), db_module.utcnow())
            self.assertEqual(await reconcile_jobs(None), [])
            self.assertFalse(task.done())
            fake.release.set()
            with self.assertRaises(asyncio.CancelledError):
                await task
        job = await self.job()
        self.assertEqual((job["status"], job["attempts"], job["leaseOwner"]), ("queued", 1, ""))

    async def test_executor_can_restart_after_stop(self):
        executor = LocalJobExecutor(max_workers=1)
        executor.configure(job_runner.run_job, worker_id="local")
        with FakeServices(FakeTranscriber("ok")):
            await executor.start()
            first_instance = executor.instance_id
            await executor.stop()
            self.assertIsNone(executor.instance_id)
            await executor.start()
            self.assertNotEqual(executor.instance_id, first_instance)
            await create_queued_job(self.db.root)
            self.assertTrue(await executor.try_submit("job_1"))
            await wait_for(lambda: self._status_is("completed"))
            await executor.stop()

    async def _status_is(self, status):
        return (await self.job())["status"] == status


class CancellationPublicationTest(LifecycleTestCase):
    """SOL-C06: an accepted cancellation request is never lost to publication."""

    async def _race_cancel_route_before(self, target_status, transcriber_mode):
        capability = new_guest_capability()
        replies = []
        original = job_runner.db_fenced_finish

        async def cancel_then_finish(job_id, attempt, worker, new_status, **fields):
            if new_status == target_status and not replies:
                # The owner cancels through the real route at the last moment.
                replies.append(
                    await routes.cancel_audio_import_job(job_id, _request({"X-Job-Capability": capability}), None)
                )
            return await original(job_id, attempt, worker, new_status, **fields)

        job_runner.db_fenced_finish = cancel_then_finish
        try:
            with FakeServices(FakeTranscriber(transcriber_mode)):
                await create_queued_job(
                    self.db.root,
                    guest_capability_hash=hash_guest_capability(capability),
                    capability_expires_at=guest_capability_expiry(),
                )
                outcome = await job_runner.run_job("job_1")
        finally:
            job_runner.db_fenced_finish = original
        return outcome, replies

    async def test_cancel_accepted_before_success_publication_wins(self):
        outcome, replies = await self._race_cancel_route_before("completed", "ok")
        self.assertEqual(replies, [{"jobId": "job_1", "status": "processing", "cancelRequested": True}])
        job = await self.job()
        self.assertEqual(outcome, "cancelled")
        self.assertEqual(job["status"], "cancelled")
        self.assertIsNone(job["result"], "no result published after an accepted cancellation")

    async def test_cancel_accepted_before_failure_publication_wins(self):
        outcome, replies = await self._race_cancel_route_before("failed", "fail")
        self.assertTrue(replies[0]["cancelRequested"])
        self.assertEqual((outcome, (await self.job())["status"]), ("cancelled", "cancelled"))

    async def test_completion_committed_first_refuses_later_cancel(self):
        capability = new_guest_capability()
        with FakeServices(FakeTranscriber("ok")):
            await create_queued_job(
                self.db.root,
                guest_capability_hash=hash_guest_capability(capability),
                capability_expires_at=guest_capability_expiry(),
            )
            self.assertEqual(await job_runner.run_job("job_1"), "completed")
        self.assertFalse(await db_module.db_request_cancel("job_1"))
        reply = await routes.cancel_audio_import_job("job_1", _request({"X-Job-Capability": capability}), None)
        self.assertEqual(reply, {"jobId": "job_1", "status": "completed"})
        job = await self.job()
        self.assertEqual(job["status"], "completed")
        self.assertEqual(job["cancelRequestedAt"], "")
        self.assertIsNotNone(job["result"])

    async def test_shutdown_release_respects_cancel_request(self):
        fake = FakeTranscriber("noninterruptible")
        stop = threading.Event()
        with FakeServices(fake), FastTiming(poll=30):  # the monitor never notices
            await create_queued_job(self.db.root)
            task = asyncio.create_task(job_runner.run_job("job_1", stop_event=stop))
            await asyncio.to_thread(fake.entered.wait, 5)
            stop.set()
            self.assertTrue(await db_module.db_request_cancel("job_1"))
            fake.release.set()
            outcome = await task
        self.assertEqual((outcome, (await self.job())["status"]), ("cancelled", "cancelled"))

    async def test_stale_attempt_still_cannot_publish_cancelled(self):
        await create_queued_job(self.db.root)
        await db_module.db_claim_job("job_1", "w1", 60)
        await db_module.db_recover_expired(
            "job_1", 1, now=db_module.utcnow() + timedelta(seconds=120), new_status="queued", message="retry"
        )
        await db_module.db_request_cancel("job_1")
        self.assertFalse(await db_module.db_fenced_finish("job_1", 1, "w1", "cancelled"))


class LegacyAndHandoffTest(LifecycleTestCase):
    async def test_job_without_directory_never_runs_in_cwd(self):
        """L1: a row without job_dir fails instead of writing attempt-1/ into CWD."""
        import os

        fake = FakeTranscriber("ok")
        cwd = Path(self.db.root) / "cwd"
        cwd.mkdir()
        previous = os.getcwd()
        os.chdir(cwd)
        try:
            with FakeServices(fake):
                await db_module.db_create_job("no_dir", kind="audio_import", owner_user_id="u", source_type="file")
                self.assertEqual(await job_runner.run_job("no_dir"), "failed")
        finally:
            os.chdir(previous)
        self.assertEqual(list(cwd.iterdir()), [])
        self.assertEqual(fake.calls, 0)
        self.assertEqual((await self.job("no_dir"))["error"], "missing job directory")

    async def test_busy_delivery_is_redispatched_once_without_duplicates(self):
        """L2: an outstanding message is not duplicated; a consumed one is replaced."""
        fake = FakeTranscriber("noninterruptible")
        with FakeServices(fake), FastTiming(max_processing=1):
            await create_queued_job(self.db.root, "job_a")
            await create_queued_job(self.db.root, "job_b")
            running = asyncio.create_task(job_runner.run_job("job_a"))
            await asyncio.to_thread(fake.entered.wait, 5)
            await db_module.db_mark_enqueued("job_b", task_id="t-1", target="celery")
            self.assertEqual(await reconcile_jobs(_recording := _Recorder()), [], "message outstanding")
            from workers import tasks

            delivery = await asyncio.to_thread(tasks.process_audio_import_job.run, "job_b")
            self.assertEqual(delivery["outcome"], "busy")  # consumed, no retry message published
            actions = await reconcile_jobs(_recording)
            self.assertEqual(actions, [("job_b", "reenqueued")])
            self.assertEqual(await reconcile_jobs(_recording), [], "the new hand-off is outstanding again")
            fake.release.set()
            await running
        self.assertEqual(_recording.calls, ["job_b"])

    async def test_local_queue_of_a_restarted_process_is_recovered_promptly(self):
        """L3: jobs in another (dead) instance's in-memory queue are re-handed-off."""
        await create_queued_job(self.db.root)
        await db_module.db_mark_enqueued("job_1", target="local:previous-process")
        recorder = _Recorder()
        self.assertEqual(
            await reconcile_jobs(recorder, local_target="local:this-process", local_handoff_grace_seconds=0),
            [("job_1", "reenqueued")],
        )
        await db_module.db_mark_enqueued("job_1", target="local:this-process")
        self.assertEqual(
            await reconcile_jobs(recorder, local_target="local:this-process", local_handoff_grace_seconds=0), []
        )


class _Recorder:
    def __init__(self):
        self.calls = []

    async def __call__(self, job_id, kind):
        self.calls.append(job_id)
        await db_module.db_mark_enqueued(job_id, target="celery")
        return True


class DatabaseCancellationSafetyTest(unittest.TestCase):
    """M3: cancelling a caller mid-statement must not leave a SQLite lock behind."""

    def test_cancelled_readers_never_block_the_next_write(self):
        import random
        import time

        with TempDatabase():

            async def scenario():
                await db_module.db_create_job("j", file_name="x")
                slow = []

                async def reader():
                    while True:
                        await db_module.db_get_job("j")

                for i in range(300):
                    task = asyncio.create_task(reader())
                    await asyncio.sleep(random.uniform(0.0005, 0.01))
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
                    started = time.monotonic()
                    await db_module.db_update_job("j", message=f"m{i}")
                    if time.monotonic() - started > 1:
                        slow.append(i)
                return slow

            self.assertEqual(asyncio.run(scenario(), debug=True), [])

    def test_cancelled_writer_leaves_the_database_consistent(self):
        with TempDatabase():

            async def scenario():
                await db_module.db_create_job("j", file_name="x")
                for i in range(50):
                    task = asyncio.create_task(db_module.db_update_job("j", message=f"cancelled-{i}"))
                    await asyncio.sleep(0)
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
                    await asyncio.wait_for(db_module.db_update_job("j", message=f"ok-{i}"), timeout=2)
                return (await db_module.db_get_job("j"))["message"]

            self.assertEqual(asyncio.run(scenario(), debug=True), "ok-49")


if __name__ == "__main__":
    unittest.main()
