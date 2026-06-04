"""Async database layer for the Piano API.

Supports PostgreSQL (via DATABASE_URL env var) and SQLite (fallback).
Uses asyncpg for PostgreSQL with connection pooling.
"""

from __future__ import annotations

import json
import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, AsyncIterator

import aiosqlite

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------

DATABASE_URL = os.getenv("DATABASE_URL", "").strip()

# SQLite fallback
SQLITE_PATH = Path("storage/piano.db")
SQLITE_PATH.parent.mkdir(parents=True, exist_ok=True)

# PostgreSQL connection pool (lazy-initialised)
_pg_pool: Any = None  # asyncpg.Pool


def _use_postgres() -> bool:
    """Return True if DATABASE_URL starts with 'postgres'."""
    return DATABASE_URL.startswith("postgres") if DATABASE_URL else False


# ---------------------------------------------------------------------------
# Connection management
# ---------------------------------------------------------------------------


@asynccontextmanager
async def _pg_connection() -> AsyncIterator[Any]:
    """Yield an asyncpg connection from the pool."""
    global _pg_pool
    if _pg_pool is None:
        import asyncpg
        _pg_pool = await asyncpg.create_pool(
            DATABASE_URL,
            min_size=2,
            max_size=10,
            command_timeout=30,
        )
    async with _pg_pool.acquire() as conn:
        yield conn


async def _pg_init() -> None:
    """Create PostgreSQL tables if they don't exist."""
    async with _pg_connection() as conn:
        await conn.execute("""
            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL DEFAULT 'Untitled',
                source_type TEXT NOT NULL DEFAULT 'midi',
                data JSONB NOT NULL DEFAULT '{}',
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        """)
        await conn.execute("""
            CREATE TABLE IF NOT EXISTS audio_jobs (
                id TEXT PRIMARY KEY,
                file_name TEXT NOT NULL,
                file_path TEXT NOT NULL,
                job_path TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                backend TEXT,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        """)
        # Index for fast lookups
        await conn.execute("""
            CREATE INDEX IF NOT EXISTS idx_projects_updated
            ON projects (updated_at DESC)
        """)
        await conn.execute("""
            CREATE INDEX IF NOT EXISTS idx_audio_jobs_created
            ON audio_jobs (created_at DESC)
        """)


async def _sqlite_get_db() -> aiosqlite.Connection:
    """Return an async SQLite connection with row factory enabled."""
    db = await aiosqlite.connect(str(SQLITE_PATH))
    db.row_factory = aiosqlite.Row
    return db


async def _sqlite_init() -> None:
    """Create SQLite tables if they don't exist."""
    db = await _sqlite_get_db()
    try:
        await db.executescript("""
            CREATE TABLE IF NOT EXISTS projects (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL DEFAULT 'Untitled',
                source_type TEXT NOT NULL DEFAULT 'midi',
                data JSON NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS audio_jobs (
                id TEXT PRIMARY KEY,
                file_name TEXT NOT NULL,
                file_path TEXT NOT NULL,
                job_path TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                backend TEXT,
                created_at TEXT NOT NULL
            );
        """)
        await db.commit()
    finally:
        await db.close()


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------


async def init_db() -> None:
    """Initialise database tables. Called on FastAPI startup."""
    if _use_postgres():
        await _pg_init()
        print(f"[db] PostgreSQL connected: {DATABASE_URL.split('@')[1] if '@' in DATABASE_URL else DATABASE_URL}")
    else:
        await _sqlite_init()
        print(f"[db] SQLite: {SQLITE_PATH}")


async def close_db() -> None:
    """Close connection pool. Called on FastAPI shutdown."""
    global _pg_pool
    if _pg_pool is not None:
        await _pg_pool.close()
        _pg_pool = None
        print("[db] PostgreSQL pool closed")


# ---------------------------------------------------------------------------
# Project CRUD
# ---------------------------------------------------------------------------


async def db_list_projects() -> list[dict[str, Any]]:
    if _use_postgres():
        async with _pg_connection() as conn:
            rows = await conn.fetch(
                "SELECT id, title, source_type, updated_at FROM projects ORDER BY updated_at DESC"
            )
            return [
                {
                    "id": row["id"],
                    "title": row["title"],
                    "sourceType": row["source_type"],
                    "savedAt": row["updated_at"].isoformat() if row["updated_at"] else "",
                }
                for row in rows
            ]
    # SQLite
    db = await _sqlite_get_db()
    try:
        rows = await db.execute(
            "SELECT id, title, source_type, updated_at FROM projects ORDER BY updated_at DESC"
        )
        return [
            {
                "id": row["id"],
                "title": row["title"],
                "sourceType": row["source_type"],
                "savedAt": row["updated_at"],
            }
            for row in await rows.fetchall()
        ]
    finally:
        await db.close()


async def db_save_project(project_id: str, data: dict[str, Any]) -> None:
    title = (data.get("song") or {}).get("title", "Untitled")
    source_type = (data.get("song") or {}).get("sourceType", "midi")
    if _use_postgres():
        async with _pg_connection() as conn:
            await conn.execute("""
                INSERT INTO projects (id, title, source_type, data, created_at, updated_at)
                VALUES ($1, $2, $3, $4::jsonb, NOW(), NOW())
                ON CONFLICT (id) DO UPDATE SET
                    title = EXCLUDED.title,
                    source_type = EXCLUDED.source_type,
                    data = EXCLUDED.data,
                    updated_at = NOW()
            """, project_id, title, source_type, json.dumps(data))
    else:
        now = datetime.now(timezone.utc).isoformat()
        db = await _sqlite_get_db()
        try:
            await db.execute(
                """INSERT OR REPLACE INTO projects (id, title, source_type, data, created_at, updated_at)
                   VALUES (?, ?, ?, ?, COALESCE((SELECT created_at FROM projects WHERE id=?), ?), ?)""",
                (project_id, title, source_type, json.dumps(data), project_id, now, now),
            )
            await db.commit()
        finally:
            await db.close()


async def db_load_project(project_id: str) -> dict[str, Any] | None:
    if _use_postgres():
        async with _pg_connection() as conn:
            row = await conn.fetchrow(
                "SELECT data FROM projects WHERE id = $1", project_id
            )
            if row is None:
                return None
            project = json.loads(row["data"]) if isinstance(row["data"], str) else row["data"]
            project["id"] = project_id
            return project
    # SQLite
    db = await _sqlite_get_db()
    try:
        row = await db.execute("SELECT data FROM projects WHERE id = ?", (project_id,))
        result = await row.fetchone()
        if result is None:
            return None
        project = json.loads(result["data"])
        project["id"] = project_id
        return project
    finally:
        await db.close()


async def db_delete_project(project_id: str) -> bool:
    if _use_postgres():
        async with _pg_connection() as conn:
            result = await conn.execute(
                "DELETE FROM projects WHERE id = $1", project_id
            )
            # asyncpg returns the command tag as a string like "DELETE 1"
            return "DELETE 1" in result
    # SQLite
    db = await _sqlite_get_db()
    try:
        cursor = await db.execute("DELETE FROM projects WHERE id = ?", (project_id,))
        await db.commit()
        return cursor.rowcount > 0
    finally:
        await db.close()


# ---------------------------------------------------------------------------
# Audio job CRUD
# ---------------------------------------------------------------------------


async def db_save_audio_job(
    job_id: str,
    file_name: str,
    file_path: str,
    job_path: str,
    backend: str,
    status: str = "complete",
) -> None:
    if _use_postgres():
        async with _pg_connection() as conn:
            await conn.execute("""
                INSERT INTO audio_jobs (id, file_name, file_path, job_path, status, backend, created_at)
                VALUES ($1, $2, $3, $4, $5, $6, NOW())
                ON CONFLICT (id) DO UPDATE SET
                    file_name = EXCLUDED.file_name,
                    file_path = EXCLUDED.file_path,
                    job_path = EXCLUDED.job_path,
                    status = EXCLUDED.status,
                    backend = EXCLUDED.backend
            """, job_id, file_name, file_path, job_path, status, backend)
    else:
        db = await _sqlite_get_db()
        try:
            await db.execute(
                """INSERT OR REPLACE INTO audio_jobs (id, file_name, file_path, job_path, status, backend, created_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (job_id, file_name, file_path, job_path, status, backend, datetime.now(timezone.utc).isoformat()),
            )
            await db.commit()
        finally:
            await db.close()


# ---------------------------------------------------------------------------
# Health check
# ---------------------------------------------------------------------------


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
