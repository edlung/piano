"""Async SQLite database layer for the Piano API."""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import aiosqlite

DB_PATH = Path("storage/piano.db")
DB_PATH.parent.mkdir(parents=True, exist_ok=True)


async def get_db() -> aiosqlite.Connection:
    """Return an async SQLite connection with row factory enabled."""
    db = await aiosqlite.connect(str(DB_PATH))
    db.row_factory = aiosqlite.Row
    return db


async def init_db() -> None:
    """Create tables if they don't exist."""
    db = await get_db()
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
# Project CRUD
# ---------------------------------------------------------------------------


async def db_list_projects() -> list[dict]:
    db = await get_db()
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


async def db_save_project(project_id: str, data: dict) -> None:
    title = (data.get("song") or {}).get("title", "Untitled")
    source_type = (data.get("song") or {}).get("sourceType", "midi")
    now = datetime.now(timezone.utc).isoformat()
    db = await get_db()
    try:
        await db.execute(
            """INSERT OR REPLACE INTO projects (id, title, source_type, data, created_at, updated_at)
               VALUES (?, ?, ?, ?, COALESCE((SELECT created_at FROM projects WHERE id=?), ?), ?)""",
            (project_id, title, source_type, json.dumps(data), project_id, now, now),
        )
        await db.commit()
    finally:
        await db.close()


async def db_load_project(project_id: str) -> dict | None:
    db = await get_db()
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
    db = await get_db()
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
    job_id: str, file_name: str, file_path: str, job_path: str, backend: str, status: str = "complete"
) -> None:
    db = await get_db()
    try:
        await db.execute(
            """INSERT OR REPLACE INTO audio_jobs (id, file_name, file_path, job_path, status, backend, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?)""",
            (job_id, file_name, file_path, job_path, status, backend, datetime.now(timezone.utc).isoformat()),
        )
        await db.commit()
    finally:
        await db.close()
