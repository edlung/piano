"""Async database layer for the Piano API.

Supports PostgreSQL (via DATABASE_URL env var) and SQLite (fallback).
Uses asyncpg for PostgreSQL with connection pooling.

Project persistence is split into owner-guarded ``create`` and ``update``
operations — there is deliberately no public upsert that can hijack another
user's project.

Audio jobs live in one durable ``audio_jobs`` table shared by the legacy
``/api/audio-jobs`` contract (``kind='audio_job'``) and the main
``/api/audio-import`` contract (``kind='audio_import'``).  The database is the
source of truth; status only changes through compare-and-set transitions:

* ``queued -> processing`` is an atomic *claim* that increments ``attempts``
  and grants a lease to one worker (``lease_owner``/``lease_expires_at``).
* Every later write by that worker is *fenced* by ``attempts`` and
  ``lease_owner``; a stale attempt can neither publish nor overwrite.
* Terminal states (completed/failed/cancelled/interrupted) are irreversible.

Timestamps are ``TIMESTAMPTZ`` on PostgreSQL (bound as ``datetime``) and
ISO-8601 UTC text with fixed microsecond precision on SQLite, so lexical
comparison equals chronological comparison.
"""

from __future__ import annotations

import asyncio
import contextlib
import functools
import json
import os
import sqlite3
import subprocess
import sys
from collections.abc import AsyncIterator, Awaitable, Callable
from contextlib import asynccontextmanager
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, Literal

import aiosqlite

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

DATABASE_URL = os.getenv("DATABASE_URL", "").strip()


def _sqlite_path_from_url(url: str) -> Path | None:
    """SQLite file named by a ``sqlite:///…`` DATABASE_URL, if any.

    ``sqlite:///relative/path.db`` is relative to the working directory and
    ``sqlite:////absolute/path.db`` is absolute, as everywhere else.  Without
    this the variable was accepted and ignored for SQLite, so a deployment or
    a test that pointed it at a throwaway file still wrote to the real
    database.
    """
    if not url or not url.lower().startswith("sqlite"):
        return None
    _, separator, rest = url.partition("://")
    if not separator or not rest:
        return None
    # One leading slash belongs to the URL form; what follows is the path.
    return Path(rest[1:] if rest.startswith("/") else rest)


# SQLite fallback — overridable through DATABASE_URL (sqlite:///…).
SQLITE_PATH = _sqlite_path_from_url(DATABASE_URL) or Path("storage/piano.db")
SQLITE_PATH.parent.mkdir(parents=True, exist_ok=True)

# PostgreSQL connection pool (lazy-initialised, bound to one event loop)
_pg_pool: Any = None  # asyncpg.Pool
_pg_pool_loop: asyncio.AbstractEventLoop | None = None

# Canonical job states (shared by both audio job contracts).
# A prepared job is an expiring, non-executing reservation (staged source and
# recovery handle) awaiting an explicit, authorized start.  It is neither
# active nor terminal; workers and recovery never touch it.
JOB_STATUS_PREPARED = "prepared"
JOB_STATUS_QUEUED = "queued"
JOB_STATUS_PROCESSING = "processing"
JOB_STATUS_COMPLETED = "completed"
JOB_STATUS_FAILED = "failed"
JOB_STATUS_CANCELLED = "cancelled"
JOB_STATUS_INTERRUPTED = "interrupted"

JOB_ACTIVE_STATUSES = (JOB_STATUS_QUEUED, JOB_STATUS_PROCESSING)
# Terminal states can never transition to anything else.
JOB_TERMINAL_STATUSES = frozenset(
    {JOB_STATUS_COMPLETED, JOB_STATUS_FAILED, JOB_STATUS_CANCELLED, JOB_STATUS_INTERRUPTED}
)
JOB_ALL_STATUSES = frozenset(JOB_ACTIVE_STATUSES) | JOB_TERMINAL_STATUSES | {JOB_STATUS_PREPARED}
JOB_STAGE_EXPIRED = "expired"
# A prepared row whose request body is still being received.  It owns (and is
# charged for) its staging directory from before the first byte is written,
# expires like any reservation and can never be started.
JOB_STAGE_RECEIVING = "receiving"

JOB_KIND_AUDIO_IMPORT = "audio_import"
JOB_KIND_LEGACY = "audio_job"

# Advisory lock keys (PostgreSQL) used to serialise migrations and admission.
_PG_LOCK_MIGRATION = 774_201
_PG_LOCK_JOBS = 774_202

_TS = "__timestamp__"

# Column name -> (SQLite DDL, PostgreSQL DDL).  ``_TS`` marks timestamp columns.
_JOB_COLUMN_DDL: dict[str, tuple[str, str]] = {
    "kind": ("TEXT NOT NULL DEFAULT 'audio_import'", "TEXT NOT NULL DEFAULT 'audio_import'"),
    "owner_user_id": ("TEXT", "TEXT"),
    "guest_capability_hash": ("TEXT", "TEXT"),
    "capability_expires_at": (_TS, _TS),
    "source_type": ("TEXT", "TEXT"),
    "file_name": ("TEXT NOT NULL DEFAULT ''", "TEXT NOT NULL DEFAULT ''"),
    "file_path": ("TEXT NOT NULL DEFAULT ''", "TEXT NOT NULL DEFAULT ''"),
    "job_path": ("TEXT NOT NULL DEFAULT ''", "TEXT NOT NULL DEFAULT ''"),
    "job_dir": ("TEXT NOT NULL DEFAULT ''", "TEXT NOT NULL DEFAULT ''"),
    "status": ("TEXT NOT NULL DEFAULT 'queued'", "TEXT NOT NULL DEFAULT 'queued'"),
    "stage": ("TEXT", "TEXT"),
    "progress": ("INTEGER NOT NULL DEFAULT 0", "INTEGER NOT NULL DEFAULT 0"),
    "message": ("TEXT", "TEXT"),
    "error": ("TEXT", "TEXT"),
    "result": ("TEXT", "TEXT"),
    "backend": ("TEXT", "TEXT"),
    "task_id": ("TEXT", "TEXT"),
    "run_demucs": ("INTEGER NOT NULL DEFAULT 0", "INTEGER NOT NULL DEFAULT 0"),
    # Optional part of the recording to transcribe, in seconds (NULL = open).
    "clip_start": ("REAL", "DOUBLE PRECISION"),
    "clip_end": ("REAL", "DOUBLE PRECISION"),
    "cancel_requested_at": (_TS, _TS),
    "attempts": ("INTEGER NOT NULL DEFAULT 0", "INTEGER NOT NULL DEFAULT 0"),
    "enqueued_at": (_TS, _TS),
    "started_at": (_TS, _TS),
    "finished_at": (_TS, _TS),
    "lease_owner": ("TEXT", "TEXT"),
    "lease_expires_at": (_TS, _TS),
    "heartbeat_at": (_TS, _TS),
    # Prepared reservations: expiry of the unstarted reservation and the bytes
    # of its staged source still on disk (counted against the prepared quota
    # until the files are actually removed or the job is started).
    "prepared_expires_at": (_TS, _TS),
    "staged_bytes": ("INTEGER NOT NULL DEFAULT 0", "BIGINT NOT NULL DEFAULT 0"),
    # Hand-off bookkeeping for bounded re-enqueue (see db_list_recovery_candidates).
    "dispatch_target": ("TEXT", "TEXT"),
    "last_delivery_at": (_TS, _TS),
    "created_at": (_TS, _TS),
    "updated_at": (_TS, _TS),
}
_JOB_COLUMNS = frozenset(_JOB_COLUMN_DDL)
_TIMESTAMP_COLUMNS = frozenset(col for col, (ddl, _) in _JOB_COLUMN_DDL.items() if ddl == _TS)
# Columns callers may never set directly (managed by lifecycle primitives).
_PROTECTED_COLUMNS = frozenset(
    {"status", "attempts", "lease_owner", "lease_expires_at", "created_at", "updated_at", "staged_bytes"}
)


_INTEGER_COLUMNS = frozenset({"progress", "run_demucs", "attempts"})
_BIGINT_COLUMNS = frozenset({"staged_bytes"})
_REAL_COLUMNS = frozenset({"clip_start", "clip_end"})


def _pg_type(column: str) -> str:
    if column in _TIMESTAMP_COLUMNS:
        return "timestamptz"
    if column in _INTEGER_COLUMNS:
        return "integer"
    if column in _BIGINT_COLUMNS:
        return "bigint"
    if column in _REAL_COLUMNS:
        return "double precision"
    return "text"


def _use_postgres() -> bool:
    """Return True if DATABASE_URL starts with 'postgres'."""
    return DATABASE_URL.startswith("postgres") if DATABASE_URL else False


def utcnow() -> datetime:
    return datetime.now(UTC)


def _iso(value: datetime) -> str:
    return value.astimezone(UTC).isoformat(timespec="microseconds")


def _now() -> str:
    """Current UTC time as fixed-precision ISO text (SQLite representation)."""
    return _iso(utcnow())


def _to_datetime(value: Any) -> datetime | None:
    if value is None or value == "":
        return None
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=UTC)
    parsed = datetime.fromisoformat(str(value))
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)


def _bind(column: str, value: Any) -> Any:
    """Convert a Python value to the driver representation for *column*."""
    if column in _TIMESTAMP_COLUMNS:
        moment = _to_datetime(value)
        if moment is None:
            return None
        return moment if _use_postgres() else _iso(moment)
    return value


def _bind_ts(value: datetime) -> Any:
    return value if _use_postgres() else _iso(value)


def _row_value(row: Any, column: str) -> Any:
    """A column that may be missing from rows read before it was added."""
    try:
        return row[column]
    except (KeyError, IndexError):
        return None


def _ts_out(value: Any) -> str:
    if value is None or value == "":
        return ""
    if isinstance(value, datetime):
        return _iso(value if value.tzinfo else value.replace(tzinfo=UTC))
    return str(value)


def _cancellation_safe[**P, R](fn: Callable[P, Awaitable[R]]) -> Callable[P, Awaitable[R]]:
    """Make a DB operation atomic with respect to task cancellation.

    Cancelling a caller while an aiosqlite statement is in flight would
    abandon the connection mid-statement and can leave its lock held until a
    later writer times out.  The operation therefore runs in its own task; a
    cancelled caller waits for that task to finish (statement completed or
    rolled back, cursor and connection closed) and only then re-raises the
    cancellation.
    """

    @functools.wraps(fn)
    async def wrapper(*args: P.args, **kwargs: P.kwargs) -> R:
        task = asyncio.ensure_future(fn(*args, **kwargs))
        try:
            return await asyncio.shield(task)
        except asyncio.CancelledError:
            while not task.done():
                with contextlib.suppress(asyncio.CancelledError):
                    await asyncio.wait({task})
            raise

    return wrapper


# ---------------------------------------------------------------------------
# Connection management
# ---------------------------------------------------------------------------


@asynccontextmanager
async def _pg_connection() -> AsyncIterator[Any]:
    """Yield an asyncpg connection from a pool bound to the running loop.

    Celery tasks call ``asyncio.run`` per delivery; a pool created on a closed
    loop must never be reused, so a new pool is created per loop.
    """
    global _pg_pool, _pg_pool_loop
    loop = asyncio.get_running_loop()
    if _pg_pool is None or _pg_pool_loop is not loop:
        import asyncpg

        if _pg_pool is not None:
            with contextlib.suppress(Exception):
                _pg_pool.terminate()
        _pg_pool = await asyncpg.create_pool(DATABASE_URL, min_size=1, max_size=10, command_timeout=30)
        _pg_pool_loop = loop
    async with _pg_pool.acquire() as conn:
        yield conn


def _run_alembic_migrations() -> bool:
    """Run Alembic migrations for PostgreSQL. Returns False if unavailable.

    SQLite deployments use the serialised direct migration below; this keeps
    tests (which point SQLITE_PATH at a temp file) from touching the real
    ``storage/piano.db`` through Alembic's own configuration.
    """
    if not _use_postgres():
        return False
    repo_root = Path(__file__).resolve().parent.parent.parent
    try:
        _ = subprocess.run(
            [sys.executable, "-m", "alembic", "upgrade", "head"],
            cwd=str(repo_root),
            # Pass the effective URL explicitly: Alembic's env.py falls back to
            # the local SQLite file when DATABASE_URL is absent.
            env={**os.environ, "DATABASE_URL": DATABASE_URL},
            check=True,
            capture_output=True,
            text=True,
            timeout=120,
        )
        return True
    except (subprocess.CalledProcessError, FileNotFoundError, subprocess.TimeoutExpired):
        return False


def _canonical_status_sql(placeholder: str) -> str:
    del placeholder
    return ", ".join(f"'{status}'" for status in sorted(JOB_ALL_STATUSES))


def _migrate_sqlite(path: Path) -> None:
    """Create/upgrade the SQLite schema under an exclusive write lock.

    ``BEGIN IMMEDIATE`` serialises concurrent starters (multiple API workers),
    so the PRAGMA inspection and ALTER statements can never race.  The upgrade
    is additive and idempotent.
    """
    path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(path), timeout=60, isolation_level=None)
    try:
        conn.execute("PRAGMA busy_timeout = 60000")
        conn.execute("BEGIN IMMEDIATE")
        try:
            conn.execute(
                """CREATE TABLE IF NOT EXISTS projects (
                    id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT 'Untitled',
                    source_type TEXT NOT NULL DEFAULT 'midi', data JSON NOT NULL DEFAULT '{}',
                    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, user_id TEXT
                )"""
            )
            conn.execute(
                """CREATE TABLE IF NOT EXISTS users (
                    id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL,
                    email TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL,
                    created_at TEXT NOT NULL DEFAULT (datetime('now'))
                )"""
            )
            project_columns = {row[1] for row in conn.execute("PRAGMA table_info(projects)")}
            if "user_id" not in project_columns:
                conn.execute("ALTER TABLE projects ADD COLUMN user_id TEXT")

            existing = {row[1] for row in conn.execute("PRAGMA table_info(audio_jobs)")}
            if not existing:
                columns = ",\n".join(
                    f"{col} {_sqlite_ddl(col, ddl, fresh=True)}" for col, (ddl, _) in _JOB_COLUMN_DDL.items()
                )
                conn.execute(f"CREATE TABLE audio_jobs (id TEXT PRIMARY KEY,\n{columns})")
            else:
                for col, (ddl, _) in _JOB_COLUMN_DDL.items():
                    if col in existing:
                        continue
                    if col == "kind":
                        # Rows that predate the kind column came from the legacy contract.
                        conn.execute("ALTER TABLE audio_jobs ADD COLUMN kind TEXT NOT NULL DEFAULT 'audio_job'")
                    else:
                        conn.execute(f"ALTER TABLE audio_jobs ADD COLUMN {col} {_sqlite_ddl(col, ddl, fresh=False)}")
                conn.execute(
                    "UPDATE audio_jobs SET updated_at = created_at WHERE updated_at IS NULL OR updated_at = ''"
                )
            _normalize_legacy_statuses_sqlite(conn)
            conn.execute("CREATE INDEX IF NOT EXISTS idx_audio_jobs_status ON audio_jobs(status)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_audio_jobs_kind_owner ON audio_jobs(kind, owner_user_id)")
            conn.execute("COMMIT")
        except BaseException:
            conn.execute("ROLLBACK")
            raise
    finally:
        conn.close()


def _sqlite_ddl(column: str, ddl: str, *, fresh: bool) -> str:
    if ddl != _TS:
        return ddl
    if column in {"created_at", "updated_at"}:
        return "TEXT NOT NULL" if fresh else "TEXT NOT NULL DEFAULT ''"
    return "TEXT"


def _normalize_legacy_statuses_sqlite(conn: sqlite3.Connection) -> None:
    """Map legacy contract statuses onto the canonical lifecycle (idempotent)."""
    for statement in normalize_statements():
        conn.execute(statement)


def _pg_job_column_ddl(column: str, ddl: str) -> str:
    if ddl != _TS:
        return ddl
    if column in {"created_at", "updated_at"}:
        return "TIMESTAMPTZ NOT NULL DEFAULT NOW()"
    return "TIMESTAMPTZ"


async def _migrate_postgres() -> None:
    """Create/upgrade the PostgreSQL schema under an advisory lock."""
    async with _pg_connection() as conn, conn.transaction():
        await conn.execute("SELECT pg_advisory_xact_lock($1)", _PG_LOCK_MIGRATION)
        await conn.execute(
            """CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT 'Untitled',
                source_type TEXT NOT NULL DEFAULT 'midi', data JSONB NOT NULL DEFAULT '{}',
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                user_id TEXT
            )"""
        )
        await conn.execute("ALTER TABLE projects ADD COLUMN IF NOT EXISTS user_id TEXT")
        await conn.execute(
            """CREATE TABLE IF NOT EXISTS users (
                id TEXT PRIMARY KEY, username TEXT UNIQUE NOT NULL,
                email TEXT NOT NULL DEFAULT '', password_hash TEXT NOT NULL,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )"""
        )
        exists = await conn.fetchval("SELECT to_regclass('public.audio_jobs') IS NOT NULL")
        if not exists:
            columns = ",\n".join(f"{col} {_pg_job_column_ddl(col, pg)}" for col, (_, pg) in _JOB_COLUMN_DDL.items())
            await conn.execute(f"CREATE TABLE audio_jobs (id TEXT PRIMARY KEY,\n{columns})")
        else:
            for statement in pg_upgrade_statements():
                await conn.execute(statement)
        for statement in pg_normalize_statements():
            await conn.execute(statement)
        await conn.execute("CREATE INDEX IF NOT EXISTS idx_audio_jobs_status ON audio_jobs(status)")
        await conn.execute("CREATE INDEX IF NOT EXISTS idx_audio_jobs_kind_owner ON audio_jobs(kind, owner_user_id)")


def pg_upgrade_statements() -> list[str]:
    """Additive PostgreSQL upgrade of an existing legacy ``audio_jobs`` table.

    Shared with the Alembic migration so both paths produce the same schema.
    """
    statements = [
        # Rows that predate the kind column came from the legacy contract.
        "ALTER TABLE audio_jobs ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'audio_job'",
        "ALTER TABLE audio_jobs ALTER COLUMN kind SET DEFAULT 'audio_import'",
    ]
    for col, (_, pg) in _JOB_COLUMN_DDL.items():
        if col == "kind":
            continue
        statements.append(f"ALTER TABLE audio_jobs ADD COLUMN IF NOT EXISTS {col} {_pg_job_column_ddl(col, pg)}")
    statements += [
        "ALTER TABLE audio_jobs ALTER COLUMN file_name SET DEFAULT ''",
        "ALTER TABLE audio_jobs ALTER COLUMN file_path SET DEFAULT ''",
        "ALTER TABLE audio_jobs ALTER COLUMN job_path SET DEFAULT ''",
        "ALTER TABLE audio_jobs ALTER COLUMN status SET DEFAULT 'queued'",
    ]
    return statements


LEGACY_QUARANTINE_ERROR = "legacy job without owner or job directory; please resubmit"


def normalize_statements() -> list[str]:
    """Idempotent data normalisation shared by SQLite, PostgreSQL and Alembic.

    Besides mapping legacy statuses, active legacy rows that have no owner or
    no job directory are quarantined as ``interrupted``: nobody could ever read
    their result, and running them would write artifacts into the working
    directory.  Every row created by the current code has both.
    """
    canonical = _canonical_status_sql("")
    return [
        "UPDATE audio_jobs SET status = 'queued' WHERE status = 'pending'",
        "UPDATE audio_jobs SET status = 'completed' WHERE status = 'complete'",
        f"UPDATE audio_jobs SET status = 'completed' WHERE kind = 'audio_job' AND status NOT IN ({canonical})",
        "UPDATE audio_jobs SET status = 'interrupted', stage = 'interrupted', "
        f"error = '{LEGACY_QUARANTINE_ERROR}', lease_owner = NULL, lease_expires_at = NULL "
        "WHERE kind = 'audio_job' AND status IN ('queued', 'processing') "
        "AND (owner_user_id IS NULL OR job_dir = '')",
    ]


pg_normalize_statements = normalize_statements


def _create_tables_direct_sync() -> None:
    """Synchronous SQLite schema creation/upgrade (kept for tooling/tests)."""
    if _use_postgres():
        raise RuntimeError("Use 'await init_db()' for PostgreSQL schema management.")
    _migrate_sqlite(SQLITE_PATH)


async def _sqlite_get_db() -> aiosqlite.Connection:
    """Return an autocommit async SQLite connection with row factory enabled."""
    db = await aiosqlite.connect(str(SQLITE_PATH), timeout=30, isolation_level=None)
    db.row_factory = aiosqlite.Row
    return db


@asynccontextmanager
async def _sqlite_write(*, exclusive: bool = False) -> AsyncIterator[aiosqlite.Connection]:
    """Write transaction that takes the write lock up-front.

    ``BEGIN IMMEDIATE`` acquires the lock through the busy handler before any
    read lock is held, so concurrent writers queue instead of deadlocking on
    a deferred SHARED -> RESERVED upgrade.  ``BEGIN EXCLUSIVE`` additionally
    waits for readers, so the following COMMIT cannot wait for anything.
    """
    db = await _sqlite_get_db()
    try:
        await db.execute("BEGIN EXCLUSIVE" if exclusive else "BEGIN IMMEDIATE")
        try:
            yield db
        except BaseException:
            await db.execute("ROLLBACK")
            raise
        await db.execute("COMMIT")
    finally:
        await db.close()


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------


async def init_db() -> None:
    """Run migrations (PostgreSQL) or serialised direct DDL (SQLite)."""
    if _use_postgres():
        if not _run_alembic_migrations():
            print("[db] Alembic unavailable — applying schema directly", file=sys.stderr)
        await _migrate_postgres()
        sanitised = DATABASE_URL.split("@")[1] if "@" in DATABASE_URL else DATABASE_URL
        print(f"[db] PostgreSQL connected: {sanitised}")
        return
    await asyncio.to_thread(_migrate_sqlite, SQLITE_PATH)
    print(f"[db] SQLite: {SQLITE_PATH}")


async def close_db() -> None:
    """Close the connection pool of the running loop. Called on shutdown."""
    global _pg_pool, _pg_pool_loop
    if _pg_pool is not None:
        pool = _pg_pool
        _pg_pool = None
        same_loop = _pg_pool_loop is asyncio.get_running_loop()
        _pg_pool_loop = None
        if same_loop:
            await pool.close()
        else:
            with contextlib.suppress(Exception):
                pool.terminate()


# ---------------------------------------------------------------------------
# Project CRUD
# ---------------------------------------------------------------------------


def _project_title_and_type(data: dict[str, Any]) -> tuple[str, str]:
    song = data.get("song") or {}
    title = song.get("title") or "Untitled"
    source_type = song.get("sourceType") or "midi"
    return title, source_type


def _project_summary_from_row(row: Any) -> dict[str, Any]:
    return {
        "id": row["id"],
        "title": row["title"],
        "sourceType": row["source_type"],
        "savedAt": _ts_out(row["updated_at"]),
    }


def _project_data(raw: Any, project_id: str) -> dict[str, Any]:
    project: dict[str, Any] = json.loads(raw) if isinstance(raw, str) else dict(raw)
    project["id"] = project_id
    return project


@_cancellation_safe
async def db_list_projects(user_id: str | None = None) -> list[dict[str, Any]]:
    if _use_postgres():
        async with _pg_connection() as conn:
            if user_id:
                rows = await conn.fetch(
                    "SELECT id, title, source_type, updated_at FROM projects WHERE user_id = $1 ORDER BY updated_at DESC",
                    user_id,
                )
            else:
                rows = await conn.fetch(
                    "SELECT id, title, source_type, updated_at FROM projects ORDER BY updated_at DESC"
                )
            return [_project_summary_from_row(row) for row in rows]
    db = await _sqlite_get_db()
    try:
        if user_id:
            rows = await db.execute(
                "SELECT id, title, source_type, updated_at FROM projects WHERE user_id = ? ORDER BY updated_at DESC",
                (user_id,),
            )
        else:
            rows = await db.execute("SELECT id, title, source_type, updated_at FROM projects ORDER BY updated_at DESC")
        return [_project_summary_from_row(row) for row in await rows.fetchall()]
    finally:
        await db.close()


@_cancellation_safe
async def db_create_project(project_id: str, data: dict[str, Any], user_id: str) -> bool:
    """Create a new project. Returns False when the id already exists.

    There is no upsert here: an existing id can never be claimed or
    overwritten through the create path.
    """
    title, source_type = _project_title_and_type(data)
    if _use_postgres():
        async with _pg_connection() as conn:
            result = await conn.execute(
                """
                INSERT INTO projects (id, title, source_type, data, user_id, created_at, updated_at)
                VALUES ($1, $2, $3, $4::jsonb, $5, NOW(), NOW())
                ON CONFLICT (id) DO NOTHING
                """,
                project_id,
                title,
                source_type,
                json.dumps(data),
                user_id,
            )
            return bool(result == "INSERT 0 1")
    now = _now()
    try:
        async with _sqlite_write() as db:
            cursor = await db.execute(
                "INSERT INTO projects (id, title, source_type, data, user_id, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)",
                (project_id, title, source_type, json.dumps(data), user_id, now, now),
            )
            return cursor.rowcount > 0
    except sqlite3.IntegrityError:
        return False


@_cancellation_safe
async def db_update_project(
    project_id: str,
    data: dict[str, Any],
    user_id: str,
    *,
    document_id: str | None = None,
    revision: int | None = None,
) -> Literal["updated", "missing", "conflict"]:
    """Update an existing project only when it belongs to *user_id*.

    For canonical (v3) documents the update is also guarded, in the same
    statement, by document identity and revision: the stored document must be
    the same ``documentId`` (or a legacy snapshot without one) and have a
    lower ``revision`` — a stale or foreign write is a ``conflict``.
    """
    title, source_type = _project_title_and_type(data)
    if _use_postgres():
        args: list[Any] = [title, source_type, json.dumps(data), project_id, user_id]
        guard = ""
        if document_id is not None and revision is not None:
            args += [document_id, revision]
            guard = (
                " AND (data->>'documentId' IS NULL OR data->>'documentId' = $6)"
                " AND COALESCE((data->>'revision')::int, 0) < $7"
            )
        async with _pg_connection() as conn:
            result = await conn.execute(
                "UPDATE projects SET title = $1, source_type = $2, data = $3::jsonb, updated_at = NOW() "
                f"WHERE id = $4 AND user_id = $5{guard}",
                *args,
            )
        updated = result == "UPDATE 1"
    else:
        sqlite_args: list[Any] = [title, source_type, json.dumps(data), _now(), project_id, user_id]
        guard = ""
        if document_id is not None and revision is not None:
            sqlite_args += [document_id, revision]
            guard = (
                " AND (json_extract(data, '$.documentId') IS NULL OR json_extract(data, '$.documentId') = ?)"
                " AND COALESCE(CAST(json_extract(data, '$.revision') AS INTEGER), 0) < ?"
            )
        async with _sqlite_write() as db:
            cursor = await db.execute(
                "UPDATE projects SET title = ?, source_type = ?, data = ?, updated_at = ? "
                f"WHERE id = ? AND user_id = ?{guard}",
                sqlite_args,
            )
            updated = cursor.rowcount > 0
    if updated:
        return "updated"
    exists = await db_get_project_for_user(project_id, user_id)
    return "conflict" if exists is not None else "missing"


@_cancellation_safe
async def db_load_project(project_id: str) -> dict[str, Any] | None:
    """Low-level project read (no ownership check).

    Routes must use :func:`db_get_project_for_user` so ownership is enforced.
    """
    if _use_postgres():
        async with _pg_connection() as conn:
            row = await conn.fetchrow("SELECT data FROM projects WHERE id = $1", project_id)
            return None if row is None else _project_data(row["data"], project_id)
    db = await _sqlite_get_db()
    try:
        row = await db.execute("SELECT data FROM projects WHERE id = ?", (project_id,))
        result = await row.fetchone()
        return None if result is None else _project_data(result["data"], project_id)
    finally:
        await db.close()


@_cancellation_safe
async def db_delete_project(project_id: str) -> bool:
    if _use_postgres():
        async with _pg_connection() as conn:
            result = await conn.execute("DELETE FROM projects WHERE id = $1", project_id)
            return bool(result == "DELETE 1")
    async with _sqlite_write() as db:
        cursor = await db.execute("DELETE FROM projects WHERE id = ?", (project_id,))
        return cursor.rowcount > 0


@_cancellation_safe
async def db_get_project_for_user(project_id: str, user_id: str) -> dict[str, Any] | None:
    """Load a project only if it belongs to *user_id* (404 for both cases)."""
    if _use_postgres():
        async with _pg_connection() as conn:
            row = await conn.fetchrow(
                "SELECT data FROM projects WHERE id = $1 AND user_id = $2",
                project_id,
                user_id,
            )
            return None if row is None else _project_data(row["data"], project_id)
    db = await _sqlite_get_db()
    try:
        row = await db.execute(
            "SELECT data FROM projects WHERE id = ? AND user_id = ?",
            (project_id, user_id),
        )
        result = await row.fetchone()
        return None if result is None else _project_data(result["data"], project_id)
    finally:
        await db.close()


@_cancellation_safe
async def db_delete_project_for_user(project_id: str, user_id: str) -> bool:
    """Delete a project only if it belongs to *user_id*."""
    if _use_postgres():
        async with _pg_connection() as conn:
            result = await conn.execute(
                "DELETE FROM projects WHERE id = $1 AND user_id = $2",
                project_id,
                user_id,
            )
            return bool(result == "DELETE 1")
    async with _sqlite_write() as db:
        cursor = await db.execute(
            "DELETE FROM projects WHERE id = ? AND user_id = ?",
            (project_id, user_id),
        )
        return cursor.rowcount > 0


# ---------------------------------------------------------------------------
# Generic statement helpers for audio jobs
# ---------------------------------------------------------------------------


class _Sql:
    """Builds a parameterised statement for either driver."""

    def __init__(self) -> None:
        self.args: list[Any] = []

    def param(self, value: Any) -> str:
        self.args.append(value)
        return f"${len(self.args)}" if _use_postgres() else "?"

    def ts(self, value: datetime) -> str:
        return self.param(_bind_ts(value))

    def col(self, column: str, value: Any) -> str:
        placeholder = self.param(_bind(column, value))
        if _use_postgres():
            # Explicit casts: PostgreSQL cannot infer parameter types inside
            # ``INSERT ... SELECT`` select lists.
            return f"{placeholder}::{_pg_type(column)}"
        return placeholder

    def in_list(self, values: tuple[str, ...] | list[str] | frozenset[str]) -> str:
        return ", ".join(self.param(value) for value in values)


@_cancellation_safe
async def _execute(sql: _Sql, query: str) -> int:
    """Execute a write statement and return the affected row count."""
    if _use_postgres():
        async with _pg_connection() as conn:
            status = await conn.execute(query, *sql.args)
            try:
                return int(status.rsplit(" ", 1)[-1])
            except ValueError:
                return 0
    async with _sqlite_write() as db:
        cursor = await db.execute(query, sql.args)
        return cursor.rowcount


@_cancellation_safe
async def _fetch_one(sql: _Sql, query: str, *, write: bool = False) -> Any:
    if _use_postgres():
        async with _pg_connection() as conn:
            return await conn.fetchrow(query, *sql.args)
    if write:
        async with _sqlite_write() as db:
            cursor = await db.execute(query, sql.args)
            return await cursor.fetchone()
    db = await _sqlite_get_db()
    try:
        cursor = await db.execute(query, sql.args)
        return await cursor.fetchone()
    finally:
        await db.close()


@_cancellation_safe
async def _fetch_all(sql: _Sql, query: str) -> list[Any]:
    if _use_postgres():
        async with _pg_connection() as conn:
            return list(await conn.fetch(query, *sql.args))
    db = await _sqlite_get_db()
    try:
        cursor = await db.execute(query, sql.args)
        return list(await cursor.fetchall())
    finally:
        await db.close()


async def _decide(
    job_id: str,
    build: Callable[[datetime], tuple[_Sql, str]],
    *,
    now: datetime | None = None,
    jobs_lock: bool = False,
) -> Any:
    """Run one conditional write on *job_id* with the clock read at the decision.

    *build* receives the decision time and returns a statement ending in
    ``RETURNING``.  The time is read only after every lock the decision can
    wait for is held, so a wait for the pool, the jobs advisory lock, the
    SQLite write lock or the row lock never lets an already expired
    reservation or lease pass as valid:

    * SQLite: ``BEGIN EXCLUSIVE`` — no other writer or reader, and the COMMIT
      cannot wait afterwards;
    * PostgreSQL: the jobs advisory lock (*jobs_lock*, for admission), then
      the job's row lock; the statement itself then waits for nothing.

    *now* overrides the clock for deterministic tests.  Returns the first
    returned row, or ``None`` when the conditions did not hold.
    """
    if _use_postgres():
        async with _pg_connection() as conn, conn.transaction():
            if jobs_lock:
                await conn.execute("SELECT pg_advisory_xact_lock($1)", _PG_LOCK_JOBS)
            await conn.execute("SELECT 1 FROM audio_jobs WHERE id = $1 FOR UPDATE", job_id)
            sql, query = build(now or utcnow())
            return await conn.fetchrow(query, *sql.args)
    async with _sqlite_write(exclusive=True) as db:
        sql, query = build(now or utcnow())
        cursor = await db.execute(query, sql.args)
        return await cursor.fetchone()


def _job_row_to_dict(row: Any) -> dict[str, Any]:
    result_raw = row["result"]
    result: Any = None
    if isinstance(result_raw, str) and result_raw:
        try:
            result = json.loads(result_raw)
        except json.JSONDecodeError:
            result = None
    return {
        "id": row["id"],
        "kind": row["kind"],
        "ownerUserId": row["owner_user_id"],
        "sourceType": row["source_type"],
        "fileName": row["file_name"],
        "filePath": row["file_path"],
        "jobPath": row["job_path"],
        "jobDir": row["job_dir"],
        "status": row["status"],
        "stage": row["stage"],
        "progress": row["progress"],
        "message": row["message"],
        "error": row["error"],
        "result": result,
        "backend": row["backend"] or "unknown",
        "taskId": row["task_id"] or "",
        "runDemucs": bool(row["run_demucs"]),
        "clipStart": _row_value(row, "clip_start"),
        "clipEnd": _row_value(row, "clip_end"),
        "cancelRequestedAt": _ts_out(row["cancel_requested_at"]),
        "attempts": row["attempts"] or 0,
        "enqueuedAt": _ts_out(row["enqueued_at"]),
        "startedAt": _ts_out(row["started_at"]),
        "finishedAt": _ts_out(row["finished_at"]),
        "leaseOwner": row["lease_owner"] or "",
        "leaseExpiresAt": _ts_out(row["lease_expires_at"]),
        "heartbeatAt": _ts_out(row["heartbeat_at"]),
        "dispatchTarget": row["dispatch_target"] or "",
        "preparedExpiresAt": _ts_out(row["prepared_expires_at"]),
        "stagedBytes": int(row["staged_bytes"] or 0),
        "lastDeliveryAt": _ts_out(row["last_delivery_at"]),
        "createdAt": _ts_out(row["created_at"]),
        "updatedAt": _ts_out(row["updated_at"]),
        "guestCapabilityHash": row["guest_capability_hash"],
        "capabilityExpiresAt": _ts_out(row["capability_expires_at"]),
    }


def _assignments(sql: _Sql, fields: dict[str, Any]) -> list[str]:
    parts = []
    for column, value in fields.items():
        if column not in _JOB_COLUMNS:
            raise ValueError(f"Unknown job column: {column}")
        if column in _PROTECTED_COLUMNS:
            raise ValueError(f"Job column {column} is managed by lifecycle primitives")
        if value is None:
            continue
        parts.append(f"{column} = {sql.col(column, value)}")
    return parts


# ---------------------------------------------------------------------------
# Audio job lifecycle
# ---------------------------------------------------------------------------

CreateResult = Literal["created", "duplicate", "busy"]


@_cancellation_safe
async def db_create_job(
    job_id: str,
    *,
    kind: str = JOB_KIND_AUDIO_IMPORT,
    owner_user_id: str | None = None,
    guest_capability_hash: str | None = None,
    capability_expires_at: datetime | str | None = None,
    source_type: str | None = None,
    file_name: str = "",
    file_path: str = "",
    job_path: str = "",
    job_dir: str = "",
    status: str = JOB_STATUS_QUEUED,
    stage: str | None = None,
    progress: int = 0,
    message: str | None = None,
    backend: str | None = None,
    run_demucs: bool = False,
    result: str | None = None,
    max_active: int | None = None,
    prepared_expires_at: datetime | None = None,
    staged_bytes: int = 0,
    prepared_quota: tuple[int, int] | None = None,
) -> CreateResult:
    """Insert a durable job record.

    When *max_active* is given the insert is admitted only while fewer than
    *max_active* jobs are queued/processing — a global, cross-process bound
    evaluated atomically with the insert.

    *prepared_quota* ``(max_count, max_bytes)`` admits a ``prepared``
    reservation only while fewer than ``max_count`` reservations exist and
    the staged bytes still on disk (including terminal reservations whose
    files are not yet removed) plus *staged_bytes* fit into ``max_bytes``.
    """
    if status not in JOB_ALL_STATUSES:
        raise ValueError(f"Unknown job status: {status}")
    now = utcnow()
    values = {
        "kind": kind,
        "owner_user_id": owner_user_id,
        "guest_capability_hash": guest_capability_hash,
        "capability_expires_at": capability_expires_at,
        "source_type": source_type,
        "file_name": file_name,
        "file_path": file_path,
        "job_path": job_path,
        "job_dir": job_dir,
        "status": status,
        "stage": stage,
        "progress": progress,
        "message": message,
        "backend": backend,
        "run_demucs": int(run_demucs),
        "result": result,
        "prepared_expires_at": prepared_expires_at,
        "finished_at": now if status in JOB_TERMINAL_STATUSES else None,
        "created_at": now,
        "updated_at": now,
    }
    sql = _Sql()
    id_param = sql.param(job_id)
    placeholders = [id_param] + [sql.col(col, value) for col, value in values.items()]
    placeholders.append(sql.col("staged_bytes", staged_bytes))
    columns = ", ".join(["id", *values, "staged_bytes"])
    query = f"INSERT INTO audio_jobs ({columns}) SELECT {', '.join(placeholders)}"
    conditions = []
    if max_active is not None:
        active = sql.in_list(JOB_ACTIVE_STATUSES)
        conditions.append(f"(SELECT COUNT(*) FROM audio_jobs WHERE status IN ({active})) < {sql.param(max_active)}")
    if prepared_quota is not None:
        max_count, max_bytes = prepared_quota
        conditions.append(
            f"(SELECT COUNT(*) FROM audio_jobs WHERE status = {sql.param(JOB_STATUS_PREPARED)}) < {sql.param(max_count)}"
        )
        conditions.append(
            "(SELECT COALESCE(SUM(staged_bytes), 0) FROM audio_jobs WHERE staged_bytes > 0) + "
            f"{sql.param(staged_bytes)} <= {sql.param(max_bytes)}"
        )
    if conditions:
        query += " WHERE " + " AND ".join(conditions)

    if _use_postgres():
        import asyncpg

        async with _pg_connection() as conn:
            try:
                async with conn.transaction():
                    await conn.execute("SELECT pg_advisory_xact_lock($1)", _PG_LOCK_JOBS)
                    status_text = await conn.execute(query, *sql.args)
            except asyncpg.UniqueViolationError:
                return "duplicate"
            return "created" if status_text == "INSERT 0 1" else "busy"

    try:
        async with _sqlite_write() as db:
            cursor = await db.execute(query, sql.args)
            return "created" if cursor.rowcount > 0 else "busy"
    except sqlite3.IntegrityError:
        return "duplicate"


StartOutcome = Literal["started", "already_started", "busy", "expired", "terminal", "missing"]


@_cancellation_safe
async def db_start_prepared(job_id: str, *, max_active: int, now: datetime | None = None) -> StartOutcome:
    """Explicit start: ``prepared -> queued`` as one atomic decision.

    Admitted only while the reservation is fully received and unexpired *and*
    fewer than *max_active* jobs are queued/processing, all evaluated in one
    decision whose clock is read after every lock wait (:func:`_decide`;
    PostgreSQL also under the jobs advisory lock).  The staged bytes move
    from the prepared quota to the started job.  Duplicate starts report the
    current state and never create a second execution; cancelled or expired
    reservations are never revived.
    """
    decided_at: list[datetime] = []

    def build(moment: datetime) -> tuple[_Sql, str]:
        decided_at.append(moment)
        sql = _Sql()
        query = (
            f"UPDATE audio_jobs SET status = {sql.param(JOB_STATUS_QUEUED)}, stage = 'queued', progress = 0, "
            f"message = {sql.param('Queued audio import.')}, staged_bytes = 0, enqueued_at = NULL, "
            f"updated_at = {sql.ts(moment)} "
            f"WHERE id = {sql.param(job_id)} AND status = {sql.param(JOB_STATUS_PREPARED)} "
            f"AND COALESCE(stage, '') <> {sql.param(JOB_STAGE_RECEIVING)} "
            f"AND prepared_expires_at > {sql.ts(moment)} "
            f"AND (SELECT COUNT(*) FROM audio_jobs AS active "
            f"WHERE active.status IN ({sql.in_list(JOB_ACTIVE_STATUSES)})) < {sql.param(max_active)} "
            "RETURNING id"
        )
        return sql, query

    if await _decide(job_id, build, now=now, jobs_lock=True) is not None:
        return "started"
    job = await db_get_job(job_id)
    if job is None:
        return "missing"
    if job["status"] in JOB_ACTIVE_STATUSES or job["status"] == JOB_STATUS_COMPLETED:
        return "already_started"
    if job["status"] == JOB_STATUS_PREPARED:
        if job["stage"] == JOB_STAGE_RECEIVING:
            return "missing"  # not a startable reservation yet
        expires = _to_datetime(job["preparedExpiresAt"])
        return "expired" if expires is None or expires <= decided_at[-1] else "busy"
    return "terminal"


@_cancellation_safe
async def db_finish_intake(
    job_id: str,
    *,
    staged_bytes: int,
    ttl_seconds: float,
    source_type: str,
    file_name: str,
    file_path: str,
    run_demucs: bool,
    backend: str | None = None,
    clip_start: float | None = None,
    clip_end: float | None = None,
    now: datetime | None = None,
) -> datetime | None:
    """Turn a fully received ``receiving`` row into a startable reservation.

    Charges the actually staged bytes (at most the charge taken before
    intake) and starts the prepared TTL at the decision.  Returns the new
    expiry, or ``None`` when the row was ended or its intake deadline passed
    meanwhile — the reservation then never becomes startable.
    """
    expiry: list[datetime] = []

    def build(moment: datetime) -> tuple[_Sql, str]:
        expiry.append(moment + timedelta(seconds=ttl_seconds))
        sql = _Sql()
        query = (
            f"UPDATE audio_jobs SET stage = 'prepared', message = {sql.param('Prepared; waiting for start.')}, "
            f"staged_bytes = {sql.col('staged_bytes', staged_bytes)}, "
            f"prepared_expires_at = {sql.ts(expiry[-1])}, source_type = {sql.param(source_type)}, "
            f"file_name = {sql.param(file_name)}, file_path = {sql.param(file_path)}, backend = {sql.param(backend)}, "
            f"run_demucs = {sql.col('run_demucs', int(run_demucs))}, "
            f"clip_start = {sql.col('clip_start', clip_start)}, clip_end = {sql.col('clip_end', clip_end)}, "
            f"updated_at = {sql.ts(moment)} "
            f"WHERE id = {sql.param(job_id)} AND status = {sql.param(JOB_STATUS_PREPARED)} "
            f"AND stage = {sql.param(JOB_STAGE_RECEIVING)} AND prepared_expires_at > {sql.ts(moment)} "
            f"AND staged_bytes >= {sql.col('staged_bytes', staged_bytes)} RETURNING id"
        )
        return sql, query

    return expiry[-1] if await _decide(job_id, build, now=now) is not None else None


@_cancellation_safe
async def db_end_prepared(job_id: str, *, stage: str, message: str, now: datetime | None = None) -> str | None:
    """Atomically end an unstarted reservation (``prepared -> cancelled``).

    Returns the job directory to clean up when this call won the transition
    (so only the winner ever deletes staged files), otherwise ``None``.
    """
    moment = now or utcnow()
    sql = _Sql()
    query = (
        f"UPDATE audio_jobs SET status = {sql.param(JOB_STATUS_CANCELLED)}, stage = {sql.param(stage)}, "
        f"progress = 100, message = {sql.param(message)}, error = {sql.param(stage)}, "
        f"finished_at = {sql.ts(moment)}, updated_at = {sql.ts(moment)} "
        f"WHERE id = {sql.param(job_id)} AND status = {sql.param(JOB_STATUS_PREPARED)} RETURNING job_dir"
    )
    row = await _fetch_one(sql, query, write=True)
    return None if row is None else str(row["job_dir"] or "")


@_cancellation_safe
async def db_expire_prepared(*, now: datetime) -> list[tuple[str, str]]:
    """Expire every reservation past its TTL; returns ``(job_id, job_dir)`` won."""
    sql = _Sql()
    query = (
        f"UPDATE audio_jobs SET status = {sql.param(JOB_STATUS_CANCELLED)}, stage = {sql.param(JOB_STAGE_EXPIRED)}, "
        f"progress = 100, message = {sql.param('The prepared import expired before it was started.')}, "
        f"error = {sql.param(JOB_STAGE_EXPIRED)}, finished_at = {sql.ts(now)}, updated_at = {sql.ts(now)} "
        f"WHERE status = {sql.param(JOB_STATUS_PREPARED)} AND prepared_expires_at <= {sql.ts(now)} "
        "RETURNING id, job_dir"
    )
    if _use_postgres():
        async with _pg_connection() as conn:
            rows = await conn.fetch(query, *sql.args)
    else:
        async with _sqlite_write() as db:
            cursor = await db.execute(query, sql.args)
            rows = await cursor.fetchall()
    return [(str(row["id"]), str(row["job_dir"] or "")) for row in rows]


@_cancellation_safe
async def db_list_unreleased_staging() -> list[tuple[str, str]]:
    """Ended (never started) reservations whose staged files still count."""
    sql = _Sql()
    query = f"SELECT id, job_dir FROM audio_jobs WHERE staged_bytes > 0 AND status IN ({sql.in_list(JOB_TERMINAL_STATUSES)})"
    return [(str(row["id"]), str(row["job_dir"] or "")) for row in await _fetch_all(sql, query)]


@_cancellation_safe
async def db_release_staging(job_id: str) -> bool:
    """Record that an ended reservation's staged files were removed."""
    sql = _Sql()
    query = (
        f"UPDATE audio_jobs SET staged_bytes = 0, updated_at = {sql.ts(utcnow())} "
        f"WHERE id = {sql.param(job_id)} AND status IN ({sql.in_list(JOB_TERMINAL_STATUSES)})"
    )
    return await _execute(sql, query) > 0


@_cancellation_safe
async def db_staging_usage() -> tuple[int, int]:
    """``(prepared reservations, staged bytes still on disk)``."""
    sql = _Sql()
    row = await _fetch_one(
        sql,
        "SELECT (SELECT COUNT(*) FROM audio_jobs WHERE status = "
        f"{sql.param(JOB_STATUS_PREPARED)}) AS n, "
        "(SELECT COALESCE(SUM(staged_bytes), 0) FROM audio_jobs WHERE staged_bytes > 0) AS b",
    )
    return (int(row["n"]), int(row["b"])) if row else (0, 0)


@_cancellation_safe
async def db_get_job(job_id: str) -> dict[str, Any] | None:
    """Return a full job record by id (internal; ownership is not checked)."""
    sql = _Sql()
    row = await _fetch_one(sql, f"SELECT * FROM audio_jobs WHERE id = {sql.param(job_id)}")
    return None if row is None else _job_row_to_dict(row)


@_cancellation_safe
async def db_get_job_for_principal(
    job_id: str,
    *,
    kind: str,
    user_id: str | None = None,
    capability: str | None = None,
    now: datetime | None = None,
) -> dict[str, Any] | None:
    """Return a job only to its principal.

    * The job must be of *kind* — a legacy route can never read an
      audio-import job and vice versa.
    * Account-owned jobs are visible only to the owning user.
    * Guest jobs are visible only with the matching, unexpired capability,
      which is scoped to this single job.
    * Jobs with no owner and no capability are visible to nobody.
    Knowing the job id alone never grants access.
    """
    job = await db_get_job(job_id)
    if job is None or job["kind"] != kind:
        return None
    owner = job.get("ownerUserId")
    if owner:
        return job if user_id and user_id == owner else None
    capability_hash = job.get("guestCapabilityHash")
    if not capability_hash or not capability:
        return None
    expires = _to_datetime(job.get("capabilityExpiresAt"))
    if expires is None or (now or utcnow()) >= expires:
        return None
    from workers.api.job_lifecycle import capability_matches

    return job if capability_matches(capability, capability_hash) else None


@_cancellation_safe
async def db_count_active_jobs() -> int:
    sql = _Sql()
    row = await _fetch_one(
        sql, f"SELECT COUNT(*) AS n FROM audio_jobs WHERE status IN ({sql.in_list(JOB_ACTIVE_STATUSES)})"
    )
    return int(row["n"]) if row else 0


@_cancellation_safe
async def db_update_job(job_id: str, **fields: Any) -> bool:
    """Update non-lifecycle metadata on a job (never status/lease/attempts)."""
    sql = _Sql()
    parts = _assignments(sql, fields)
    parts.append(f"updated_at = {sql.ts(utcnow())}")
    return await _execute(sql, f"UPDATE audio_jobs SET {', '.join(parts)} WHERE id = {sql.param(job_id)}") > 0


@_cancellation_safe
async def db_mark_enqueued(job_id: str, *, task_id: str | None = None, target: str | None = None) -> bool:
    """Record a (re-)enqueue of a still-queued job to *target*.

    Called *before* the message is sent, so a delivery always happens after
    ``enqueued_at`` (see :func:`db_list_recovery_candidates`).
    """
    sql = _Sql()
    now = utcnow()
    parts = [f"enqueued_at = {sql.ts(now)}", f"updated_at = {sql.ts(now)}"]
    if task_id:
        parts.append(f"task_id = {sql.param(task_id)}")
    if target:
        parts.append(f"dispatch_target = {sql.param(target)}")
    query = (
        f"UPDATE audio_jobs SET {', '.join(parts)} "
        f"WHERE id = {sql.param(job_id)} AND status = {sql.param(JOB_STATUS_QUEUED)}"
    )
    return await _execute(sql, query) > 0


@_cancellation_safe
async def db_clear_enqueued(job_id: str) -> bool:
    """Undo a hand-off record when sending the message failed."""
    sql = _Sql()
    query = (
        f"UPDATE audio_jobs SET enqueued_at = NULL, updated_at = {sql.ts(utcnow())} "
        f"WHERE id = {sql.param(job_id)} AND status = {sql.param(JOB_STATUS_QUEUED)}"
    )
    return await _execute(sql, query) > 0


@_cancellation_safe
async def db_mark_delivered(job_id: str) -> bool:
    """Record that an executor received a message for this queued job."""
    sql = _Sql()
    now = utcnow()
    query = (
        f"UPDATE audio_jobs SET last_delivery_at = {sql.ts(now)} "
        f"WHERE id = {sql.param(job_id)} AND status = {sql.param(JOB_STATUS_QUEUED)}"
    )
    return await _execute(sql, query) > 0


@_cancellation_safe
async def db_transition_job(
    job_id: str,
    expected: set[str] | tuple[str, ...] | frozenset[str],
    new_status: str,
    **fields: Any,
) -> bool:
    """Compare-and-set ``status`` from one of *expected* to *new_status*.

    Use only for transitions of jobs that no worker owns (``queued``).  Work
    owned by a running attempt must go through the fenced primitives.
    Terminal states are irreversible regardless of *expected*.
    """
    if new_status not in JOB_ALL_STATUSES:
        raise ValueError(f"Unknown job status: {new_status}")
    allowed = tuple(status for status in expected if status not in JOB_TERMINAL_STATUSES)
    if not allowed:
        return False
    now = utcnow()
    sql = _Sql()
    parts = [f"status = {sql.param(new_status)}", *_assignments(sql, fields), f"updated_at = {sql.ts(now)}"]
    if new_status in JOB_TERMINAL_STATUSES:
        parts += ["lease_owner = NULL", "lease_expires_at = NULL"]
        if "finished_at" not in fields:
            parts.append(f"finished_at = {sql.ts(now)}")
    query = (
        f"UPDATE audio_jobs SET {', '.join(parts)} "
        f"WHERE id = {sql.param(job_id)} AND status IN ({sql.in_list(allowed)})"
    )
    return await _execute(sql, query) > 0


ClaimOutcome = Literal["claimed", "not_claimable", "busy", "exhausted"]


@_cancellation_safe
async def db_claim_job(
    job_id: str,
    worker_id: str,
    lease_seconds: float,
    *,
    max_processing: int | None = None,
    max_attempts: int | None = None,
    now: datetime | None = None,
) -> tuple[ClaimOutcome, int | None]:
    """Atomically claim a queued job: ``queued -> processing`` with a lease.

    Returns ``("claimed", attempt)`` for exactly one caller.  Redelivered or
    duplicate messages get ``("not_claimable", None)``.  When *max_processing*
    is set and that many live leases exist globally, returns ``("busy", None)``
    and the job stays queued.  With *max_attempts*, a job that already used
    that many attempts is never claimed again (``("exhausted", None)``) —
    whichever way earlier attempts ended (release on shutdown or a time
    limit, lost lease), the total number of executions stays bounded.

    The lease (and the live-lease count) is measured from the decision after
    every lock wait (:func:`_decide`), so a delayed claim still grants a full
    lease and never hands out one that already expired while it waited.
    """

    def build(moment: datetime) -> tuple[_Sql, str]:
        sql = _Sql()
        sets = [
            f"status = {sql.param(JOB_STATUS_PROCESSING)}",
            "attempts = attempts + 1",
            f"lease_owner = {sql.param(worker_id)}",
            f"lease_expires_at = {sql.ts(moment + timedelta(seconds=lease_seconds))}",
            f"heartbeat_at = {sql.ts(moment)}",
            f"started_at = {sql.ts(moment)}",
            f"updated_at = {sql.ts(moment)}",
            "stage = 'starting'",
        ]
        where = [
            f"id = {sql.param(job_id)}",
            f"status = {sql.param(JOB_STATUS_QUEUED)}",
            "cancel_requested_at IS NULL",
        ]
        if max_attempts is not None:
            where.append(f"attempts < {sql.param(max_attempts)}")
        if max_processing is not None:
            where.append(
                "(SELECT COUNT(*) FROM audio_jobs AS live "
                f"WHERE live.status = {sql.param(JOB_STATUS_PROCESSING)} "
                f"AND live.lease_expires_at > {sql.ts(moment)}) < {sql.param(max_processing)}"
            )
        return sql, f"UPDATE audio_jobs SET {', '.join(sets)} WHERE {' AND '.join(where)} RETURNING attempts"

    row = await _decide(job_id, build, now=now, jobs_lock=True)
    if row is not None:
        return "claimed", int(row["attempts"])
    job = await db_get_job(job_id)
    if job and job["status"] == JOB_STATUS_QUEUED and not job["cancelRequestedAt"]:
        if max_attempts is not None and job["attempts"] >= max_attempts:
            return "exhausted", None
        if max_processing is not None:
            return "busy", None
    return "not_claimable", None


def _fence(sql: _Sql, job_id: str, attempt: int, worker_id: str) -> str:
    return (
        f"id = {sql.param(job_id)} AND status = {sql.param(JOB_STATUS_PROCESSING)} "
        f"AND attempts = {sql.param(attempt)} AND lease_owner = {sql.param(worker_id)}"
    )


@_cancellation_safe
async def db_renew_lease(job_id: str, attempt: int, worker_id: str, lease_seconds: float) -> bool:
    """Heartbeat: extend the lease of the owning attempt only.

    The new lease is measured from the decision after the lock waits
    (:func:`_decide`), not from when the heartbeat was issued.
    """

    def build(moment: datetime) -> tuple[_Sql, str]:
        sql = _Sql()
        sets = [
            f"lease_expires_at = {sql.ts(moment + timedelta(seconds=lease_seconds))}",
            f"heartbeat_at = {sql.ts(moment)}",
        ]
        fence = _fence(sql, job_id, attempt, worker_id)
        return sql, f"UPDATE audio_jobs SET {', '.join(sets)} WHERE {fence} RETURNING id"

    return await _decide(job_id, build) is not None


@_cancellation_safe
async def db_fenced_update(job_id: str, attempt: int, worker_id: str, **fields: Any) -> bool:
    """Update stage/progress metadata for the owning attempt only."""
    sql = _Sql()
    parts = [*_assignments(sql, fields), f"updated_at = {sql.ts(utcnow())}"]
    query = f"UPDATE audio_jobs SET {', '.join(parts)} WHERE {_fence(sql, job_id, attempt, worker_id)}"
    return await _execute(sql, query) > 0


@_cancellation_safe
async def db_fenced_finish(job_id: str, attempt: int, worker_id: str, new_status: str, **fields: Any) -> bool:
    """Publish the outcome of the owning attempt and release its lease.

    *new_status* is a terminal status, or ``queued`` to hand the job back
    (graceful shutdown).  A stale attempt (re-claimed by recovery) matches no
    row and therefore cannot publish.

    Any outcome other than ``cancelled`` is published only while no
    cancellation request exists — checked in the same UPDATE, so a request
    accepted before this statement can never be lost to a stale read.  A
    completion that committed first wins; the later request is then refused
    because the job is no longer active.
    """
    if new_status not in JOB_TERMINAL_STATUSES and new_status != JOB_STATUS_QUEUED:
        raise ValueError(f"Invalid finishing status: {new_status}")
    now = utcnow()
    sql = _Sql()
    parts = [
        f"status = {sql.param(new_status)}",
        *_assignments(sql, fields),
        "lease_owner = NULL",
        "lease_expires_at = NULL",
        f"updated_at = {sql.ts(now)}",
    ]
    if new_status in JOB_TERMINAL_STATUSES and "finished_at" not in fields:
        parts.append(f"finished_at = {sql.ts(now)}")
    if new_status == JOB_STATUS_QUEUED:
        parts.append("enqueued_at = NULL")
    where = _fence(sql, job_id, attempt, worker_id)
    if new_status != JOB_STATUS_CANCELLED:
        where += " AND cancel_requested_at IS NULL"
    query = f"UPDATE audio_jobs SET {', '.join(parts)} WHERE {where}"
    return await _execute(sql, query) > 0


@_cancellation_safe
async def db_request_cancel(job_id: str) -> bool:
    """Durably request cooperative cancellation of an active job."""
    now = utcnow()
    sql = _Sql()
    query = (
        f"UPDATE audio_jobs SET cancel_requested_at = COALESCE(cancel_requested_at, {sql.ts(now)}), "
        f"updated_at = {sql.ts(now)} "
        f"WHERE id = {sql.param(job_id)} AND status IN ({sql.in_list(JOB_ACTIVE_STATUSES)})"
    )
    return await _execute(sql, query) > 0


@_cancellation_safe
async def db_cancel_queued(job_id: str, message: str = "Audio import cancelled.") -> bool:
    """Atomically cancel a job that no worker has claimed (``queued`` only)."""
    return await db_transition_job(
        job_id,
        {JOB_STATUS_QUEUED},
        JOB_STATUS_CANCELLED,
        stage="cancelled",
        progress=100,
        message=message,
        error="cancelled",
    )


@_cancellation_safe
async def db_list_recovery_candidates(
    *,
    now: datetime,
    lost_enqueue_seconds: float,
    local_target: str | None = None,
    local_handoff_grace_seconds: float = 10.0,
) -> list[dict[str, Any]]:
    """Jobs needing recovery attention.

    ``queued`` jobs are re-handed-off when no message for them can still be
    outstanding, which bounds broker duplicates to one outstanding message
    per job:

    * never handed off (``enqueued_at`` is NULL: crash between insert and
      enqueue, failed send, or a job released on shutdown);
    * delivered after the last hand-off but still queued — the message was
      consumed without a claim (global processing limit was busy);
    * handed to the in-memory queue of *another* local executor instance
      (lost on restart), after a short grace period;
    * last hand-off older than *lost_enqueue_seconds* (lost broker message);
    * or carrying a cancellation request (cancelled by the sweep).

    ``processing`` jobs are candidates only when their lease has expired (no
    heartbeat) — a live long inference keeps renewing its lease.
    """
    # Parameters are bound positionally on SQLite: build the text in order.
    sql = _Sql()
    lost_cutoff = now - timedelta(seconds=lost_enqueue_seconds)
    query = f"SELECT * FROM audio_jobs WHERE (status = {sql.param(JOB_STATUS_QUEUED)} AND ("
    queued_conditions = [
        "enqueued_at IS NULL",
        "cancel_requested_at IS NOT NULL",
        "(last_delivery_at IS NOT NULL AND last_delivery_at >= enqueued_at)",
        f"enqueued_at < {sql.ts(lost_cutoff)}",
    ]
    if local_target:
        target = sql.param(local_target)
        grace_cutoff = sql.ts(now - timedelta(seconds=local_handoff_grace_seconds))
        queued_conditions.append(
            f"(dispatch_target LIKE 'local:%' AND dispatch_target <> {target} AND enqueued_at < {grace_cutoff})"
        )
    query += " OR ".join(queued_conditions)
    query += (
        f")) OR (status = {sql.param(JOB_STATUS_PROCESSING)} AND (lease_expires_at IS NULL "
        f"OR lease_expires_at < {sql.ts(now)}))"
    )
    return [_job_row_to_dict(row) for row in await _fetch_all(sql, query)]


@_cancellation_safe
async def db_fail_unschedulable(*, now: datetime, max_wait_seconds: float) -> list[str]:
    """Fail jobs that were never started within *max_wait_seconds* of creation.

    Controlled outcome for a prolonged executor/broker outage: the job does
    not wait forever, and the user sees a clear, retryable error.
    """
    cutoff = now - timedelta(seconds=max_wait_seconds)
    sql = _Sql()
    message = "No processing worker was available. Please try again later."
    query = (
        f"UPDATE audio_jobs SET status = {sql.param(JOB_STATUS_FAILED)}, stage = 'failed', progress = 100, "
        f"message = {sql.param(message)}, error = {sql.param(message)}, "
        f"finished_at = {sql.ts(now)}, updated_at = {sql.ts(now)} "
        f"WHERE status = {sql.param(JOB_STATUS_QUEUED)} AND started_at IS NULL "
        f"AND created_at < {sql.ts(cutoff)} RETURNING id"
    )
    if _use_postgres():
        async with _pg_connection() as conn:
            rows = await conn.fetch(query, *sql.args)
    else:
        async with _sqlite_write() as db:
            cursor = await db.execute(query, sql.args)
            rows = await cursor.fetchall()
    return [row["id"] for row in rows]


@_cancellation_safe
async def db_recover_expired(
    job_id: str,
    attempt: int,
    *,
    now: datetime,
    new_status: str,
    message: str,
    error: str | None = None,
) -> bool:
    """Take over a processing job whose lease expired at *attempt*.

    Fenced on the attempt and on the lease still being expired, so a worker
    that renewed its lease in the meantime is never interrupted.
    """
    if new_status not in {JOB_STATUS_QUEUED, JOB_STATUS_CANCELLED, JOB_STATUS_INTERRUPTED}:
        raise ValueError(f"Invalid recovery status: {new_status}")
    sql = _Sql()
    parts = [
        f"status = {sql.param(new_status)}",
        "lease_owner = NULL",
        "lease_expires_at = NULL",
        f"stage = {sql.param(new_status)}",
        f"message = {sql.param(message)}",
        f"updated_at = {sql.ts(now)}",
    ]
    if error is not None:
        parts.append(f"error = {sql.param(error)}")
    if new_status == JOB_STATUS_QUEUED:
        parts += ["enqueued_at = NULL", "progress = 0"]
    else:
        parts += [f"finished_at = {sql.ts(now)}", "progress = 100"]
    query = (
        f"UPDATE audio_jobs SET {', '.join(parts)} WHERE id = {sql.param(job_id)} "
        f"AND status = {sql.param(JOB_STATUS_PROCESSING)} AND attempts = {sql.param(attempt)} "
        f"AND (lease_expires_at IS NULL OR lease_expires_at < {sql.ts(now)})"
    )
    return await _execute(sql, query) > 0


# ---------------------------------------------------------------------------
# Legacy read adapter (preserves /api/audio-jobs status vocabulary)
# ---------------------------------------------------------------------------

_LEGACY_STATUS = {JOB_STATUS_QUEUED: "pending", JOB_STATUS_COMPLETED: "complete"}


def legacy_status(status: str) -> str:
    return _LEGACY_STATUS.get(status, status)


@_cancellation_safe
async def db_get_audio_job(job_id: str) -> dict[str, Any] | None:
    """Legacy adapter returning the original /api/audio-jobs field names."""
    job = await db_get_job(job_id)
    if job is None or job["kind"] != JOB_KIND_LEGACY:
        return None
    return {
        "id": job["id"],
        "fileName": job["fileName"],
        "filePath": job["filePath"],
        "jobPath": job["jobPath"],
        "status": legacy_status(job["status"]),
        "backend": job["backend"],
        "taskId": job["taskId"],
        "error": job["error"] or "",
        "createdAt": job["createdAt"],
        "ownerUserId": job["ownerUserId"],
    }


# ---------------------------------------------------------------------------
# User CRUD
# ---------------------------------------------------------------------------


@_cancellation_safe
async def db_create_user(username: str, email: str, password_hash: str) -> str:
    """Create a user and return the user ID."""
    import uuid

    user_id = uuid.uuid4().hex
    if _use_postgres():
        async with _pg_connection() as conn:
            await conn.execute(
                """INSERT INTO users (id, username, email, password_hash)
                   VALUES ($1, $2, $3, $4)
                   ON CONFLICT (username) DO NOTHING""",
                user_id,
                username,
                email,
                password_hash,
            )
    else:
        async with _sqlite_write() as db:
            await db.execute(
                "INSERT OR IGNORE INTO users (id, username, email, password_hash) VALUES (?, ?, ?, ?)",
                (user_id, username, email, password_hash),
            )
    return user_id


@_cancellation_safe
async def db_get_user_by_username(username: str) -> dict[str, Any] | None:
    """Look up a user by username."""
    if _use_postgres():
        async with _pg_connection() as conn:
            row = await conn.fetchrow(
                "SELECT id, username, email, password_hash FROM users WHERE username = $1",
                username,
            )
            if row is None:
                return None
            return {
                "id": row["id"],
                "username": row["username"],
                "email": row["email"],
                "password_hash": row["password_hash"],
            }
    db = await _sqlite_get_db()
    try:
        row = await db.execute("SELECT id, username, email, password_hash FROM users WHERE username = ?", (username,))
        result = await row.fetchone()
        if result is None:
            return None
        return {
            "id": result["id"],
            "username": result["username"],
            "email": result["email"],
            "password_hash": result["password_hash"],
        }
    finally:
        await db.close()


@_cancellation_safe
async def db_get_user_by_id(user_id: str) -> dict[str, Any] | None:
    """Look up a user by ID."""
    if _use_postgres():
        async with _pg_connection() as conn:
            row = await conn.fetchrow("SELECT id, username, email FROM users WHERE id = $1", user_id)
            if row is None:
                return None
            return {"id": row["id"], "username": row["username"], "email": row["email"]}
    db = await _sqlite_get_db()
    try:
        row = await db.execute("SELECT id, username, email FROM users WHERE id = ?", (user_id,))
        result = await row.fetchone()
        if result is None:
            return None
        return {"id": result["id"], "username": result["username"], "email": result["email"]}
    finally:
        await db.close()


# ---------------------------------------------------------------------------
# Health check
# ---------------------------------------------------------------------------


@_cancellation_safe
async def db_health() -> dict[str, Any]:
    """Return database health status."""
    if _use_postgres():
        try:
            async with _pg_connection() as conn:
                version = await conn.fetchval("SELECT version()")
                pool_stats = {"size": _pg_pool.get_size(), "free": _pg_pool.get_idle_size()} if _pg_pool else {}
                return {"status": "ok", "backend": "postgresql", "version": version, "pool": pool_stats}
        except Exception as exc:
            return {"status": "error", "backend": "postgresql", "error": str(exc)}
    return {"status": "ok", "backend": "sqlite", "path": str(SQLITE_PATH)}
