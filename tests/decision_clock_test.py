"""Time-dependent decisions read the clock after every lock wait (SQLite).

SOL-C08-F01 (prepared expiry) and SOL-D4-F01 (claim/renew lease): a call that
begins before a deadline but waits for the database write lock (or for
readers) until after it must decide with the real time of the decision.
Real temp SQLite database, real DB methods, route, runner and sweep; a
second ordinary SQLite connection holds the lock.  Only ML is fake.
"""

import asyncio
import sqlite3
import threading
import time
import unittest
from datetime import timedelta
from pathlib import Path

from audio_jobs_api_test import ApiTestCase
from job_support import FakeServices, FakeTranscriber, FastTiming, TempDatabase, create_queued_job
from prepare_start_test import _cap, _prepare

from workers.api import db as db_module
from workers.api import job_runner

HOLD = 0.6
SHORT = 0.25


class Blocker:
    """Holds the SQLite write lock (or a read lock) from another connection."""

    def __init__(self, path: Path, mode: str = "write") -> None:
        self.conn = sqlite3.connect(path, isolation_level=None, check_same_thread=False)
        if mode == "write":
            self.conn.execute("BEGIN IMMEDIATE")
        else:
            self.conn.execute("BEGIN")
            self.conn.execute("SELECT COUNT(*) FROM audio_jobs").fetchone()  # SHARED lock

    def release(self) -> None:
        self.conn.execute("COMMIT")
        self.conn.close()


async def blocked_call(path: Path, call, *, mode: str = "write", hold: float = HOLD):
    """Run *call* while another connection holds a lock for *hold* seconds."""
    blocker = Blocker(path, mode)
    try:
        began = db_module.utcnow()
        task = asyncio.ensure_future(call())
        await asyncio.sleep(hold)
        released = db_module.utcnow()
    finally:
        blocker.release()
    return began, released, await asyncio.wait_for(task, 10)


class PreparedExpiryDecisionTest(unittest.TestCase):
    def run_start(self, *, expires_in: float, mode: str = "write", hold: float = HOLD):
        with TempDatabase() as tmp:

            async def scenario():
                await db_module.db_create_job(
                    "reservation",
                    status="prepared",
                    stage="prepared",
                    prepared_expires_at=db_module.utcnow() + timedelta(seconds=expires_in),
                )
                # The window has to start when the call does, not when the
                # fixture was written: creating the row can itself take longer
                # than SHORT on a loaded machine, and then the call begins
                # after the expiry it was meant to beat and the test fails for
                # a reason that has nothing to do with the decision clock.
                expires = db_module.utcnow() + timedelta(seconds=expires_in)
                await db_module.db_update_job("reservation", prepared_expires_at=expires)
                began, released, outcome = await blocked_call(
                    tmp.path,
                    lambda: db_module.db_start_prepared("reservation", max_active=8),
                    mode=mode,
                    hold=hold,
                )
                return expires, began, released, outcome, await db_module.db_get_job("reservation")

            return asyncio.run(scenario())

    def test_write_lock_wait_past_expiry_does_not_start(self):
        expires, began, released, outcome, job = self.run_start(expires_in=SHORT)
        self.assertLess(began, expires, "the call began before expiry")
        self.assertGreater(released, expires, "the lock was released only after expiry")
        self.assertEqual(outcome, "expired")
        self.assertEqual((job["status"], job["attempts"]), ("prepared", 0), "never started")

    def test_reader_held_past_expiry_does_not_start(self):
        expires, began, released, outcome, job = self.run_start(expires_in=SHORT, mode="read")
        self.assertLess(began, expires)
        self.assertGreater(released, expires)
        self.assertEqual(outcome, "expired")
        self.assertEqual(job["status"], "prepared")

    def test_wait_ending_before_expiry_still_starts(self):
        expires, _, released, outcome, job = self.run_start(expires_in=5.0)
        self.assertLess(released, expires)
        self.assertEqual(outcome, "started")
        self.assertEqual(job["status"], "queued")


class StartRouteExpiryTest(ApiTestCase):
    """The real start route: blocked past expiry -> 409, cleanup, nothing runs."""

    def test_start_blocked_past_expiry_is_refused_and_cleaned_up(self):
        prepared = _prepare(self)
        job_id = prepared["jobId"]
        job_dir = Path(asyncio.run(db_module.db_get_job(job_id))["jobDir"])
        expires = db_module.utcnow() + timedelta(seconds=SHORT)
        with sqlite3.connect(self.db.path) as conn:
            conn.execute(
                "UPDATE audio_jobs SET prepared_expires_at = ? WHERE id = ?", (db_module._iso(expires), job_id)
            )
        blocker = Blocker(self.db.path)
        released: list = []

        def release_later():
            time.sleep(HOLD)
            released.append(db_module.utcnow())
            blocker.release()

        thread = threading.Thread(target=release_later)
        began = db_module.utcnow()
        thread.start()
        try:
            response = self.client.post(f"/api/audio-import/jobs/{job_id}/start", headers=_cap(prepared))
        finally:
            thread.join()
        self.assertLess(began, expires)
        self.assertGreater(released[0], expires)
        self.assertEqual(response.status_code, 409, response.text)
        job = asyncio.run(db_module.db_get_job(job_id))
        self.assertEqual((job["status"], job["stage"], job["stagedBytes"]), ("cancelled", "expired", 0))
        self.assertEqual((job["attempts"], job["enqueuedAt"]), (0, ""), "never enqueued")
        self.assertFalse(job_dir.exists(), "the reservation's files were removed")
        time.sleep(0.3)
        self.assertEqual(self.transcriber.calls, 0)


class LeaseDecisionTest(unittest.TestCase):
    def test_delayed_claim_grants_a_full_lease_from_the_decision(self):
        with TempDatabase() as tmp:

            async def scenario():
                await create_queued_job(tmp.root, "claimed")
                began, released, (outcome, attempt) = await blocked_call(
                    tmp.path, lambda: db_module.db_claim_job("claimed", "worker", SHORT, max_processing=1)
                )
                job = await db_module.db_get_job("claimed")
                recovered = await db_module.db_recover_expired(
                    "claimed", attempt, now=db_module.utcnow(), new_status="queued", message="peer"
                )
                return began, released, outcome, job, recovered

            began, released, outcome, job, recovered = asyncio.run(scenario())
        lease_expires = db_module._to_datetime(job["leaseExpiresAt"])
        self.assertGreater(released, began + timedelta(seconds=SHORT), "waited longer than the lease")
        self.assertEqual(outcome, "claimed")
        self.assertGreaterEqual(lease_expires, released + timedelta(seconds=SHORT), "full lease after the wait")
        self.assertFalse(recovered, "a peer cannot take over a just-claimed live job")

    def test_delayed_renewal_extends_from_the_decision(self):
        with TempDatabase() as tmp:

            async def scenario():
                await create_queued_job(tmp.root, "renewed")
                _, attempt = await db_module.db_claim_job("renewed", "worker", SHORT)
                _, released, renewed = await blocked_call(
                    tmp.path, lambda: db_module.db_renew_lease("renewed", attempt, "worker", SHORT)
                )
                return released, renewed, await db_module.db_get_job("renewed")

            released, renewed, job = asyncio.run(scenario())
        self.assertTrue(renewed)
        self.assertGreaterEqual(db_module._to_datetime(job["leaseExpiresAt"]), released + timedelta(seconds=SHORT))


class DelayedClaimNoOverlapTest(unittest.TestCase):
    """Sol's runtime trigger: claim waits past the lease; no second execution."""

    def test_delayed_claim_never_runs_two_attempts_concurrently(self):
        with TempDatabase() as tmp:
            fake = FakeTranscriber("noninterruptible")
            original = job_runner.db_claim_job

            async def delayed_claim(job_id, worker_id, *args, **kwargs):
                if worker_id != "first":
                    return await original(job_id, worker_id, *args, **kwargs)
                _, _, result = await blocked_call(
                    tmp.path, lambda: original(job_id, worker_id, *args, **kwargs), hold=1.0
                )
                return result

            async def scenario():
                tasks = []
                try:
                    await create_queued_job(tmp.root, "claimclock", owner_user_id="owner")
                    tasks.append(asyncio.ensure_future(job_runner.run_job("claimclock", worker_id="first")))
                    self.assertTrue(await asyncio.to_thread(fake.entered.wait, 5))
                    job = await db_module.db_get_job("claimclock")
                    live = db_module._to_datetime(job["leaseExpiresAt"]) > db_module.utcnow()
                    recovered = await db_module.db_recover_expired(
                        "claimclock", 1, now=db_module.utcnow(), new_status="queued", message="peer recovery"
                    )
                    second = await job_runner.run_job("claimclock", worker_id="second")
                    await asyncio.sleep(1.0)  # several heartbeats, well past the unrenewed claim lease
                    peer_later = await db_module.db_recover_expired(
                        "claimclock", 1, now=db_module.utcnow(), new_status="queued", message="peer recovery"
                    )
                    fake.release.set()
                    first = await asyncio.wait_for(tasks[0], 10)
                    return live, recovered, second, peer_later, first
                finally:
                    fake.release.set()
                    await asyncio.gather(*tasks, return_exceptions=True)

            job_runner.db_claim_job = delayed_claim
            try:
                # The monitor renews once per poll (~0.17 s with DB round trips), so the
                # lease needs slack for CPU/fsync stalls, yet stays shorter than the
                # claim's lock wait (hold) and than the wait before the later peer check.
                with FakeServices(fake), FastTiming(lease=0.6, heartbeat=0.05, poll=0.15):
                    live, recovered, second, peer_later, first = asyncio.run(scenario())
            finally:
                job_runner.db_claim_job = original
        self.assertTrue(live, "lease still valid when native work starts")
        self.assertFalse(recovered)
        self.assertEqual(second, "not_claimable")
        self.assertFalse(peer_later, "heartbeats keep the live attempt")
        self.assertEqual(first, "completed")
        self.assertEqual((fake.calls, fake.max_active), (1, 1))


if __name__ == "__main__":
    unittest.main()
