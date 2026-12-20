"""PostgreSQL integration: real asyncpg type binding, migrations and races.

Starts a throwaway PostgreSQL cluster (``initdb`` in a temporary directory,
free localhost port, trust auth) — never a shared or production database.
Skipped when PostgreSQL server binaries are not installed; set
``PIANO_PG_BIN`` to point at them explicitly.
"""

import asyncio
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import unittest
from datetime import timedelta
from pathlib import Path

from job_support import FakeServices, FakeTranscriber, FastTiming, create_queued_job

from workers.api import db as db_module
from workers.api import job_runner
from workers.api.job_lifecycle import guest_capability_expiry, hash_guest_capability, new_guest_capability

REPO_ROOT = Path(__file__).resolve().parent.parent


def _pg_bin() -> Path | None:
    candidates = [os.environ.get("PIANO_PG_BIN", "")]
    candidates += sorted((str(p) for p in Path("/usr/lib/postgresql").glob("*/bin")), reverse=True)
    for candidate in candidates:
        if candidate and (Path(candidate) / "initdb").exists() and (Path(candidate) / "pg_ctl").exists():
            return Path(candidate)
    return None


PG_BIN = _pg_bin()


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@unittest.skipIf(PG_BIN is None, "PostgreSQL server binaries are not installed")
class PostgresIntegrationTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix="piano_pg_")
        cls.data = Path(cls.tmp) / "data"
        cls.port = _free_port()
        subprocess.run(
            [str(PG_BIN / "initdb"), "-D", str(cls.data), "-U", "piano", "--auth=trust", "-E", "UTF8"],
            check=True,
            capture_output=True,
        )
        subprocess.run(
            [
                str(PG_BIN / "pg_ctl"),
                "-D",
                str(cls.data),
                "-o",
                f"-p {cls.port} -k {cls.tmp} -c listen_addresses=127.0.0.1",
                "-l",
                str(Path(cls.tmp) / "server.log"),
                "-w",
                "start",
            ],
            check=True,
            capture_output=True,
        )
        cls.base_url = f"postgresql://piano@127.0.0.1:{cls.port}"
        cls._saved_url = db_module.DATABASE_URL

    @classmethod
    def tearDownClass(cls):
        db_module.DATABASE_URL = cls._saved_url
        subprocess.run(
            [str(PG_BIN / "pg_ctl"), "-D", str(cls.data), "-m", "immediate", "-w", "stop"], capture_output=True
        )
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def setUp(self):
        self.database = f"t_{self.id().rsplit('.', 1)[-1][:40].lower()}"
        subprocess.run(
            [
                str(PG_BIN.parent / "bin" / "createdb"),
                "-h",
                "127.0.0.1",
                "-p",
                str(self.port),
                "-U",
                "piano",
                self.database,
            ],
            check=True,
            capture_output=True,
        )
        self.url = f"{self.base_url}/{self.database}"
        db_module.DATABASE_URL = self.url
        self.storage = Path(tempfile.mkdtemp(prefix="jobs_", dir=self.tmp))

    def tearDown(self):
        asyncio.run(db_module.close_db())
        db_module.DATABASE_URL = self._saved_url

    def run_async(self, coro):
        async def wrapper():
            try:
                return await coro
            finally:
                await db_module.close_db()

        return asyncio.run(wrapper())

    def alembic(self, revision: str) -> None:
        result = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", revision],
            cwd=REPO_ROOT,
            env={**os.environ, "DATABASE_URL": self.url},
            capture_output=True,
            text=True,
        )
        self.assertEqual(result.returncode, 0, result.stderr[-2000:])

    async def column_types(self) -> dict[str, str]:
        async with db_module._pg_connection() as conn:
            rows = await conn.fetch(
                "SELECT column_name, data_type FROM information_schema.columns WHERE table_name = 'audio_jobs'"
            )
        return {row["column_name"]: row["data_type"] for row in rows}

    # ------------------------------------------------------------------

    def test_alembic_upgrades_legacy_schema_and_data(self):
        self.alembic("9a69c4e03e2b")  # schema as deployed before this change

        async def seed():
            async with db_module._pg_connection() as conn:
                await conn.execute(
                    "INSERT INTO audio_jobs (id, file_name, file_path, job_path, status, task_id) VALUES "
                    "('legacy-pending', 'a.wav', '/u/a', '', 'pending', 't1'), "
                    "('legacy-complete', 'b.wav', '/u/b', '/g/b.json', 'complete', 't2')"
                )

        self.run_async(seed())
        self.alembic("head")
        self.run_async(db_module.init_db())  # direct path is idempotent on top

        types = self.run_async(self.column_types())
        for column in (
            "updated_at",
            "lease_expires_at",
            "heartbeat_at",
            "capability_expires_at",
            "cancel_requested_at",
        ):
            self.assertEqual(types[column], "timestamp with time zone", column)
        self.assertEqual(types["attempts"], "integer")
        pending = self.run_async(db_module.db_get_job("legacy-pending"))
        complete = self.run_async(db_module.db_get_job("legacy-complete"))
        # Ownerless active legacy rows are quarantined (never runnable/readable).
        self.assertEqual((pending["kind"], pending["status"]), ("audio_job", "interrupted"))
        self.assertEqual(pending["error"], db_module.LEGACY_QUARANTINE_ERROR)
        self.assertEqual((complete["kind"], complete["status"]), ("audio_job", "completed"))
        # New rows default to the main contract.
        self.assertEqual(self.run_async(db_module.db_create_job("fresh")), "created")
        self.assertEqual(self.run_async(db_module.db_get_job("fresh"))["kind"], "audio_import")

    def test_health_reads_a_table_and_names_no_reason(self):
        with self.assertLogs("piano.db", level="ERROR") as log:
            before = self.run_async(db_module.db_health())
        self.assertEqual(before, {"status": "error", "backend": "postgresql"}, "no tables yet")
        self.assertIn("users", log.output[0])
        self.run_async(db_module.init_db())
        self.assertEqual(self.run_async(db_module.db_health()), {"status": "ok", "backend": "postgresql"})

    def test_programme_period_preserves_late_steps_across_clients(self):
        from uuid import uuid4

        from workers.api.routes_programmes import Delivery, exchange

        async def scenario():
            await db_module.init_db()
            ref = dict(title="Etude", remote="a" * 32, docId=str(uuid4()), edition="e1", tempo=100, reading=False)
            row = dict(ref=ref, status="full", hits=6, expected=6, accuracy=100, rhythm=100, extras=0, issues=[])
            key = str(uuid4())
            run = dict(id=str(uuid4()), at=1, rows=[row])
            item = dict(id=key, name="Luna", refs=[ref])

            def request(**args):
                return Delivery.model_validate(dict(v24=True, cursors={}, **args))

            await exchange("A", request(item={**item, "history": [run]}))
            close = request(close=dict(token=str(uuid4()), programme=key, revision=1, runs=[run["id"]]))
            step = dict(
                attempt=str(uuid4()),
                at=2,
                id=run["id"],
                slot=0,
                bar=1,
                day="2026-12-20",
                result="hint",
                proof=dict(
                    parent=None,
                    phase="recall",
                    due="2026-12-20",
                    tempo=100,
                    target=100,
                    reading=False,
                    assisted=True,
                    hand="both",
                    first=0,
                    last=1,
                ),
            )
            from programmes25_test import mark

            a, b = mark(item, 1), mark(item, 2)
            late = request(item={**item, "revision": 1, "steps": [step]}, positions={}, fragments=[a])
            peer = request(item={**item, "revision": 1}, positions={}, fragments=[b])
            await asyncio.gather(exchange("A", peer), exchange("A", late))
            data = await exchange("A", request(positions={}))
            self.assertEqual({x.uid for x in data.fragments[key]}, {a["uid"], b["uid"]})
            await asyncio.gather(exchange("A", close), exchange("A", late))
            await asyncio.gather(exchange("A", late), exchange("A", close))
            data = await exchange("A", request())
            self.assertEqual(len((await exchange("A", request(positions={}))).fragments[key]), 2)
            exercise = dict(mark(item, 3), kind="flow", anchor=3)
            flow = request(v26=True, item={**item, "revision": 1}, positions={}, fragments=[exercise])
            await asyncio.gather(exchange("A", flow), exchange("A", flow))
            joined = await exchange("A", request(positions={}, v26=True))
            self.assertEqual(len(joined.fragments[key]), 3)
            self.assertEqual(joined.fragments[key][-1].anchor, 3)
            self.assertEqual(len((await exchange("A", request(positions={}))).fragments[key]), 2)
            self.assertFalse((await exchange("B", request(positions={}))).fragments)
            self.assertEqual(data.periods[key].count, 1)
            self.assertEqual(len(data.items[0].steps), 1)
            self.assertEqual(len(data.items[0].history), 1)
            self.assertEqual((await exchange("B", request())).items, [])
            self.assertEqual((await exchange("A", Delivery())).items[0].history, [])

        self.run_async(scenario())

    def test_lifecycle_primitives_bind_real_types(self):
        self.run_async(db_module.init_db())
        capability = new_guest_capability()

        async def scenario():
            created = await db_module.db_create_job(
                "j1",
                guest_capability_hash=hash_guest_capability(capability),
                capability_expires_at=guest_capability_expiry(),
                job_dir=str(self.storage),
                run_demucs=True,
                max_active=5,
            )
            self.assertEqual(created, "created")
            self.assertEqual(await db_module.db_create_job("j1"), "duplicate")
            self.assertTrue(await db_module.db_mark_enqueued("j1", task_id="task-1"))
            self.assertEqual(await db_module.db_claim_job("j1", "w1", 30, max_processing=1), ("claimed", 1))
            self.assertTrue(await db_module.db_renew_lease("j1", 1, "w1", 30))
            self.assertTrue(await db_module.db_fenced_update("j1", 1, "w1", stage="transcribing", progress=50))
            self.assertFalse(await db_module.db_fenced_update("j1", 1, "intruder", stage="x"))
            now = db_module.utcnow()
            self.assertEqual(await db_module.db_list_recovery_candidates(now=now, lost_enqueue_seconds=60), [])
            later = now + timedelta(seconds=120)
            stale = await db_module.db_list_recovery_candidates(now=later, lost_enqueue_seconds=60)
            self.assertEqual([job["id"] for job in stale], ["j1"])
            self.assertTrue(
                await db_module.db_recover_expired("j1", 1, now=later, new_status="queued", message="retry")
            )
            self.assertFalse(await db_module.db_fenced_finish("j1", 1, "w1", "completed"))  # stale attempt
            self.assertEqual(await db_module.db_claim_job("j1", "w2", 30), ("claimed", 2))
            self.assertTrue(await db_module.db_request_cancel("j1"))
            self.assertTrue(await db_module.db_fenced_finish("j1", 2, "w2", "cancelled", message="cancelled"))
            job = await db_module.db_get_job("j1")
            self.assertEqual((job["status"], job["attempts"], job["leaseOwner"]), ("cancelled", 2, ""))
            self.assertTrue(job["finishedAt"].endswith("+00:00"))
            self.assertIsNotNone(
                await db_module.db_get_job_for_principal("j1", kind="audio_import", capability=capability)
            )
            self.assertIsNone(
                await db_module.db_get_job_for_principal(
                    "j1", kind="audio_import", capability=capability, now=later + timedelta(days=2)
                )
            )
            self.assertIsNone(await db_module.db_get_job_for_principal("j1", kind="audio_job", capability=capability))
            self.assertTrue(await db_module.db_update_job("j1", task_id="task-2"))
            # Projects: create is not an upsert; update is owner-guarded.
            self.assertTrue(await db_module.db_create_project("p1", {"song": {"title": "A"}}, "user-a"))
            self.assertFalse(await db_module.db_create_project("p1", {"song": {"title": "B"}}, "user-b"))
            self.assertEqual(
                await db_module.db_update_project("p1", {"song": {"title": "Hijack"}}, "user-b"), "missing"
            )
            self.assertEqual(await db_module.db_update_project("p1", {"song": {"title": "A2"}}, "user-a"), "updated")
            self.assertEqual((await db_module.db_get_project_for_user("p1", "user-a"))["song"]["title"], "A2")
            self.assertIsNone(await db_module.db_get_project_for_user("p1", "user-b"))
            listed = await db_module.db_list_projects("user-a")
            self.assertTrue(listed[0]["savedAt"].endswith("+00:00"))

        self.run_async(scenario())

    def test_concurrent_claims_and_admission_are_serialised(self):
        self.run_async(db_module.init_db())

        async def scenario():
            await db_module.db_create_job("race", job_dir=str(self.storage))
            claims = await asyncio.gather(*(db_module.db_claim_job("race", f"w{i}", 30) for i in range(6)))
            self.assertEqual(sum(1 for outcome, _ in claims if outcome == "claimed"), 1)
            admitted = await asyncio.gather(*(db_module.db_create_job(f"adm{i}", max_active=3) for i in range(6)))
            # "race" is processing, so exactly two more may be admitted.
            self.assertEqual(admitted.count("created"), 2)
            self.assertEqual(admitted.count("busy"), 4)

        self.run_async(scenario())

    def test_runner_and_celery_tasks_across_event_loops(self):
        self.run_async(db_module.init_db())
        from workers import tasks

        with FakeServices(FakeTranscriber("ok")), FastTiming():
            self.run_async(create_queued_job(self.storage, "pg_job"))
            first = tasks.process_audio_import_job.run("pg_job")  # its own asyncio.run loop
            second = tasks.process_audio_import_job.run("pg_job")  # another loop, same process
            self.assertEqual(first["outcome"], "completed")
            self.assertEqual(second["outcome"], "not_claimable")
            job = self.run_async(db_module.db_get_job("pg_job"))
            self.assertEqual(job["status"], "completed")
            self.assertEqual(job["result"]["jobId"], "pg_job")
            self.run_async(create_queued_job(self.storage, "pg_job2"))
            self.assertEqual(self.run_async(job_runner.run_job("pg_job2")), "completed")

    def test_project_api_v3_canonical_roundtrip(self):
        """SOL-C07 on PostgreSQL: the real API keeps the whole v3 document."""
        from project_api_v3_test import close_client, isolated_client, run_v3_roundtrip

        self.run_async(db_module.init_db())
        asyncio.run(db_module.close_db())
        client, saved = isolated_client()
        try:
            run_v3_roundtrip(self, client)
        finally:
            close_client(client, saved)

    def test_prepared_start_cancel_expire_races_and_quota(self):
        """SOL-C08 on PostgreSQL: one winner per reservation, files follow it."""
        from workers.api import prepared_storage

        self.run_async(db_module.init_db())
        root = self.storage / "staging"

        async def scenario():
            outcomes = []
            for index in range(20):
                job_id = f"pg_race_{index}"
                job_dir = root / job_id
                job_dir.mkdir(parents=True)
                (job_dir / "source").write_bytes(b"RIFF")
                await db_module.db_create_job(
                    job_id,
                    status="prepared",
                    job_dir=str(job_dir),
                    prepared_expires_at=db_module.utcnow() + timedelta(seconds=60),
                    staged_bytes=4,
                    prepared_quota=(1000, 10**9),
                )
                later = db_module.utcnow() + timedelta(seconds=120)
                start, cancel, expire = await asyncio.gather(
                    db_module.db_start_prepared(job_id, max_active=100),
                    prepared_storage.end_prepared(job_id, root, stage="cancelled", message="x"),
                    prepared_storage.sweep_prepared(root, now=later),
                )
                job = await db_module.db_get_job(job_id)
                winners = [start == "started", cancel, any(j == job_id and a == "expired" for j, a in expire)]
                outcomes.append((winners, job["status"], job_dir.exists(), job["stagedBytes"]))
            # Separate quota for reservations, typed BIGINT bytes.
            for index in range(3):
                await db_module.db_create_job(
                    f"quota_{index}",
                    status="prepared",
                    prepared_expires_at=db_module.utcnow() + timedelta(seconds=60),
                    staged_bytes=5_000_000_000,
                    prepared_quota=(1000, 12_000_000_000),
                )
            quota = [await db_module.db_get_job(f"quota_{i}") for i in range(3)]
            return outcomes, quota, await db_module.db_staging_usage()

        outcomes, quota, usage = self.run_async(scenario())
        for winners, status, files_exist, staged in outcomes:
            self.assertEqual(sum(winners), 1, winners)
            if winners[0]:
                self.assertEqual((status, files_exist, staged), ("queued", True, 0))
            else:
                self.assertEqual((status, files_exist, staged), ("cancelled", False, 0))
        self.assertEqual([job is not None for job in quota], [True, True, False], "byte quota enforced")
        self.assertEqual(usage[1], 10_000_000_000)
        types = self.run_async(self.column_types())
        self.assertEqual(types["prepared_expires_at"], "timestamp with time zone")
        self.assertEqual(types["staged_bytes"], "bigint")

    def test_decisions_read_the_clock_after_advisory_and_row_lock_waits(self):
        """SOL-C08-F01 / SOL-D4-F01 on PostgreSQL: waiting for the jobs advisory
        lock or the job's row lock past a deadline never decides with the
        time the call began."""
        import asyncpg

        self.run_async(db_module.init_db())
        short, hold = 0.25, 0.6

        async def blocked(conn, lock, job_id, call):
            transaction = None
            if lock == "advisory":
                await conn.execute("SELECT pg_advisory_lock($1)", db_module._PG_LOCK_JOBS)
            else:
                transaction = conn.transaction()
                await transaction.start()
                await conn.fetchrow("SELECT id FROM audio_jobs WHERE id = $1 FOR UPDATE", job_id)
            began = db_module.utcnow()
            task = asyncio.ensure_future(call())
            await asyncio.sleep(hold)
            released = db_module.utcnow()
            if lock == "advisory":
                await conn.execute("SELECT pg_advisory_unlock($1)", db_module._PG_LOCK_JOBS)
            else:
                await transaction.commit()
            return began, released, await asyncio.wait_for(task, 10)

        def prepared(job_id, expires_in, **extra):
            return db_module.db_create_job(
                job_id,
                status="prepared",
                stage=extra.pop("stage", "prepared"),
                prepared_expires_at=db_module.utcnow() + timedelta(seconds=expires_in),
                **extra,
            )

        async def scenario():
            conn = await asyncpg.connect(self.url)
            results = {}
            try:
                for lock in ("advisory", "row"):
                    await prepared(f"exp_{lock}", short)
                    results[f"start_expired_{lock}"] = await blocked(
                        conn,
                        lock,
                        f"exp_{lock}",
                        lambda lock=lock: db_module.db_start_prepared(f"exp_{lock}", max_active=8),
                    )
                    results[f"start_expired_{lock}_status"] = (await db_module.db_get_job(f"exp_{lock}"))["status"]
                    await prepared(f"ok_{lock}", 5.0)
                    results[f"start_valid_{lock}"] = await blocked(
                        conn,
                        lock,
                        f"ok_{lock}",
                        lambda lock=lock: db_module.db_start_prepared(f"ok_{lock}", max_active=8),
                    )
                    await create_queued_job(self.storage, f"claim_{lock}")
                    results[f"claim_{lock}"] = await blocked(
                        conn,
                        lock,
                        f"claim_{lock}",
                        lambda lock=lock: db_module.db_claim_job(f"claim_{lock}", "w", short, max_processing=8),
                    )
                    job = await db_module.db_get_job(f"claim_{lock}")
                    results[f"claim_{lock}_lease"] = db_module._to_datetime(job["leaseExpiresAt"])
                    results[f"claim_{lock}_recovered"] = await db_module.db_recover_expired(
                        f"claim_{lock}", 1, now=db_module.utcnow(), new_status="queued", message="peer"
                    )
                # Row-lock-only decisions: lease renewal and intake completion.
                await create_queued_job(self.storage, "renew")
                await db_module.db_claim_job("renew", "w", short)
                results["renew"] = await blocked(
                    conn, "row", "renew", lambda: db_module.db_renew_lease("renew", 1, "w", short)
                )
                results["renew_lease"] = db_module._to_datetime((await db_module.db_get_job("renew"))["leaseExpiresAt"])
                await prepared("intake", short, stage=db_module.JOB_STAGE_RECEIVING, staged_bytes=100)
                results["intake"] = await blocked(
                    conn,
                    "row",
                    "intake",
                    lambda: db_module.db_finish_intake(
                        "intake",
                        staged_bytes=50,
                        ttl_seconds=120,
                        source_type="file",
                        file_name="a.wav",
                        file_path="/x",
                        run_demucs=False,
                    ),
                )
                await prepared("intake_ok", 5.0, stage=db_module.JOB_STAGE_RECEIVING, staged_bytes=100)
                results["intake_ok"] = await db_module.db_finish_intake(
                    "intake_ok",
                    staged_bytes=50,
                    ttl_seconds=120,
                    source_type="file",
                    file_name="a.wav",
                    file_path="/x",
                    run_demucs=True,
                )
                results["intake_ok_job"] = await db_module.db_get_job("intake_ok")
            finally:
                await conn.close()
            return results

        results = self.run_async(scenario())
        for lock in ("advisory", "row"):
            with self.subTest(lock=lock):
                began, released, outcome = results[f"start_expired_{lock}"]
                expires = released - timedelta(seconds=hold) + timedelta(seconds=short)
                self.assertGreater(released - began, timedelta(seconds=short), "waited past the expiry")
                self.assertGreater(released, expires)
                self.assertEqual((outcome, results[f"start_expired_{lock}_status"]), ("expired", "prepared"))
                self.assertEqual(results[f"start_valid_{lock}"][2], "started")
                _, released, (claimed, attempt) = results[f"claim_{lock}"]
                self.assertEqual((claimed, attempt), ("claimed", 1))
                self.assertGreaterEqual(results[f"claim_{lock}_lease"], released + timedelta(seconds=short))
                self.assertFalse(results[f"claim_{lock}_recovered"])
        _, released, renewed = results["renew"]
        self.assertTrue(renewed)
        self.assertGreaterEqual(results["renew_lease"], released + timedelta(seconds=short))
        self.assertIsNone(results["intake"][2], "an expired intake never becomes startable")
        self.assertIsNotNone(results["intake_ok"])
        job = results["intake_ok_job"]
        self.assertEqual((job["stage"], job["stagedBytes"], job["runDemucs"]), ("prepared", 50, True))


if __name__ == "__main__":
    unittest.main()
