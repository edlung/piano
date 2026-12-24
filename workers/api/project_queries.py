"""Project persistence. Connections and transaction boundaries are shared with the queue."""

from __future__ import annotations

import json
import sqlite3
from collections.abc import Awaitable, Callable
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass
from typing import Any, Literal

import aiosqlite


def _project_title_and_type(data: dict[str, Any]) -> tuple[str, str]:
    song = data.get("song") or {}
    title = song.get("title") or "Untitled"
    source_type = song.get("sourceType") or "midi"
    return title, source_type


def _project_data(raw: Any, project_id: str) -> dict[str, Any]:
    project: dict[str, Any] = json.loads(raw) if isinstance(raw, str) else dict(raw)
    project["id"] = project_id
    return project


@dataclass(frozen=True)
class ProjectQueries:
    _use_postgres: Callable[[], bool]
    _pg_connection: Callable[[], AbstractAsyncContextManager[Any]]
    _sqlite_get_db: Callable[[], Awaitable[aiosqlite.Connection]]
    _sqlite_write: Callable[[], AbstractAsyncContextManager[aiosqlite.Connection]]
    _now: Callable[[], str]
    _ts_out: Callable[[Any], str]

    def _project_summary_from_row(self, row: Any) -> dict[str, Any]:
        return {
            "id": row["id"],
            "title": row["title"],
            "sourceType": row["source_type"],
            "savedAt": self._ts_out(row["updated_at"]),
            "sourceKey": row["source_key"] if isinstance(row["source_key"], str) else None,
        }

    async def db_practice_overview(self, user_id: str) -> list[dict[str, Any]]:
        """Return only compact study summaries. Never load MIDI tracks, audio or takes."""
        if self._use_postgres():
            async with self._pg_connection() as conn:
                rows = await conn.fetch(
                    "SELECT id,title,data->>'documentId' AS doc, "
                    "data#>>'{provenance,lesson,journal}' AS journal FROM projects "
                    "WHERE user_id=$1 ORDER BY created_at, id",
                    user_id,
                )
        else:
            db = await self._sqlite_get_db()
            try:
                cur = await db.execute(
                    "SELECT id,title,json_extract(data,'$.documentId') AS doc, "
                    "json_extract(data,'$.provenance.lesson.journal') AS journal FROM projects "
                    "WHERE user_id=? ORDER BY created_at, id",
                    (user_id,),
                )
                rows = await cur.fetchall()
            finally:
                await db.close()
        result = []
        for row in rows:
            try:
                journal = json.loads(row["journal"]) if isinstance(row["journal"], str) else None
            except ValueError:
                journal = None
            result.append(
                dict(
                    id=row["id"],
                    title=row["title"],
                    documentId=row["doc"],
                    journal=journal if isinstance(journal, dict) else None,
                )
            )
        return result

    async def db_list_projects(self, user_id: str | None = None) -> list[dict[str, Any]]:
        if self._use_postgres():
            async with self._pg_connection() as conn:
                if user_id:
                    rows = await conn.fetch(
                        "SELECT id, title, source_type, updated_at, data#>>'{provenance,sourceKey}' AS source_key "
                        "FROM projects WHERE user_id = $1 ORDER BY updated_at DESC",
                        user_id,
                    )
                else:
                    rows = await conn.fetch(
                        "SELECT id, title, source_type, updated_at, data#>>'{provenance,sourceKey}' AS source_key "
                        "FROM projects ORDER BY updated_at DESC"
                    )
                return [self._project_summary_from_row(row) for row in rows]
        db = await self._sqlite_get_db()
        try:
            if user_id:
                rows = await db.execute(
                    "SELECT id, title, source_type, updated_at, json_extract(data,'$.provenance.sourceKey') AS source_key "
                    "FROM projects WHERE user_id = ? ORDER BY updated_at DESC",
                    (user_id,),
                )
            else:
                rows = await db.execute(
                    "SELECT id, title, source_type, updated_at, json_extract(data,'$.provenance.sourceKey') AS source_key "
                    "FROM projects ORDER BY updated_at DESC"
                )
            return [self._project_summary_from_row(row) for row in await rows.fetchall()]
        finally:
            await db.close()

    async def db_create_project(self, project_id: str, data: dict[str, Any], user_id: str) -> bool:
        """Create a new project. Returns False when the id already exists.

        There is no upsert here: an existing id can never be claimed or
        overwritten through the create path.
        """
        title, source_type = _project_title_and_type(data)
        if self._use_postgres():
            async with self._pg_connection() as conn:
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
        now = self._now()
        try:
            async with self._sqlite_write() as db:
                cursor = await db.execute(
                    "INSERT INTO projects (id, title, source_type, data, user_id, created_at, updated_at) "
                    "VALUES (?, ?, ?, ?, ?, ?, ?)",
                    (project_id, title, source_type, json.dumps(data), user_id, now, now),
                )
                return cursor.rowcount > 0
        except sqlite3.IntegrityError:
            return False

    async def db_update_project(
        self,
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
        # A previous client may still be sending a queued position update.
        # Retain the compact journal atomically under the same revision guard.
        provenance = data.get("provenance")
        lesson = provenance.get("lesson") if isinstance(provenance, dict) else None
        preserve = document_id is not None and isinstance(lesson, dict) and "journal" not in lesson
        if self._use_postgres():
            payload = "$3::jsonb"
            if preserve:
                payload = (
                    "CASE WHEN data#>'{provenance,lesson,journal}' IS NULL THEN $3::jsonb ELSE "
                    "jsonb_set($3::jsonb,'{provenance,lesson,journal}',data#>'{provenance,lesson,journal}') END"
                )
            args: list[Any] = [title, source_type, json.dumps(data), project_id, user_id]
            guard = ""
            if document_id is not None and revision is not None:
                args += [document_id, revision]
                guard = (
                    " AND (data->>'documentId' IS NULL OR data->>'documentId' = $6)"
                    " AND COALESCE((data->>'revision')::int, 0) < $7"
                )
            async with self._pg_connection() as conn:
                result = await conn.execute(
                    f"UPDATE projects SET title = $1, source_type = $2, data = {payload}, updated_at = NOW() "
                    f"WHERE id = $4 AND user_id = $5{guard}",
                    *args,
                )
            updated = result == "UPDATE 1"
        else:
            payload = "?"
            if preserve:
                payload = (
                    "CASE WHEN json_type(data,'$.provenance.lesson.journal')='object' THEN "
                    "json_set(?3,'$.provenance.lesson.journal',json_extract(data,'$.provenance.lesson.journal')) "
                    "ELSE ?3 END"
                )
            sqlite_args: list[Any] = [title, source_type, json.dumps(data), self._now(), project_id, user_id]
            guard = ""
            if document_id is not None and revision is not None:
                sqlite_args += [document_id, revision]
                guard = (
                    " AND (json_extract(data, '$.documentId') IS NULL OR json_extract(data, '$.documentId') = ?)"
                    " AND COALESCE(CAST(json_extract(data, '$.revision') AS INTEGER), 0) < ?"
                )
            async with self._sqlite_write() as db:
                cursor = await db.execute(
                    f"UPDATE projects SET title = ?, source_type = ?, data = {payload}, updated_at = ? "
                    f"WHERE id = ? AND user_id = ?{guard}",
                    sqlite_args,
                )
                updated = cursor.rowcount > 0
        if updated:
            return "updated"
        exists = await self.db_get_project_for_user(project_id, user_id)
        return "conflict" if exists is not None else "missing"

    async def db_load_project(self, project_id: str) -> dict[str, Any] | None:
        """Low-level project read (no ownership check).

        Routes must use :func:`db_get_project_for_user` so ownership is enforced.
        """
        if self._use_postgres():
            async with self._pg_connection() as conn:
                row = await conn.fetchrow("SELECT data FROM projects WHERE id = $1", project_id)
                return None if row is None else _project_data(row["data"], project_id)
        db = await self._sqlite_get_db()
        try:
            row = await db.execute("SELECT data FROM projects WHERE id = ?", (project_id,))
            result = await row.fetchone()
            return None if result is None else _project_data(result["data"], project_id)
        finally:
            await db.close()

    async def db_delete_project(self, project_id: str) -> bool:
        if self._use_postgres():
            async with self._pg_connection() as conn:
                result = await conn.execute("DELETE FROM projects WHERE id = $1", project_id)
                return bool(result == "DELETE 1")
        async with self._sqlite_write() as db:
            cursor = await db.execute("DELETE FROM projects WHERE id = ?", (project_id,))
            return cursor.rowcount > 0

    async def db_get_project_for_user(self, project_id: str, user_id: str) -> dict[str, Any] | None:
        """Load a project only if it belongs to *user_id* (404 for both cases)."""
        if self._use_postgres():
            async with self._pg_connection() as conn:
                row = await conn.fetchrow(
                    "SELECT data FROM projects WHERE id = $1 AND user_id = $2",
                    project_id,
                    user_id,
                )
                return None if row is None else _project_data(row["data"], project_id)
        db = await self._sqlite_get_db()
        try:
            row = await db.execute(
                "SELECT data FROM projects WHERE id = ? AND user_id = ?",
                (project_id, user_id),
            )
            result = await row.fetchone()
            return None if result is None else _project_data(result["data"], project_id)
        finally:
            await db.close()

    async def db_delete_project_for_user(self, project_id: str, user_id: str) -> bool:
        """Delete a project only if it belongs to *user_id*."""
        if self._use_postgres():
            async with self._pg_connection() as conn:
                result = await conn.execute(
                    "DELETE FROM projects WHERE id = $1 AND user_id = $2",
                    project_id,
                    user_id,
                )
                return bool(result == "DELETE 1")
        async with self._sqlite_write() as db:
            cursor = await db.execute(
                "DELETE FROM projects WHERE id = ? AND user_id = ?",
                (project_id, user_id),
            )
            return cursor.rowcount > 0
