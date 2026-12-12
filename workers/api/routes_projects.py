"""Project CRUD routes — protected by auth and owner-guarded updates.

Creation always assigns a collision-resistant UUID.  Updating an existing
project is only possible when the authenticated user owns it; the same 404 is
returned for missing and foreign projects so existence is not leaked.
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from workers.api.auth import get_current_user
from workers.api.db import (
    db_create_project,
    db_delete_project_for_user,
    db_get_project_for_user,
    db_list_projects,
    db_practice_overview,
    db_update_project,
)
from workers.api.models import (
    DeleteResponse,
    ErrorResponse,
    ProjectDocumentV3,
    ProjectPayload,
    ProjectSummary,
    SaveResponse,
)

router = APIRouter(prefix="/api")


@router.get("/practice/overview")
async def practice_overview(current_user: dict[str, Any] = Depends(get_current_user)):  # noqa: B008
    """Profile-wide weekly totals and repertoire, including projects not opened here."""
    return await db_practice_overview(user_id=current_user["user_id"])


@router.get("/projects", response_model=list[ProjectSummary])
async def list_projects(current_user: dict[str, Any] = Depends(get_current_user)):  # noqa: B008
    """List projects owned by the authenticated user."""
    return await db_list_projects(user_id=current_user["user_id"])


@router.post("/projects", response_model=SaveResponse | ErrorResponse)
async def save_project(
    project: ProjectPayload,
    current_user: dict[str, Any] = Depends(get_current_user),  # noqa: B008
):
    """Create a new project owned by the authenticated user.

    The generated id is a random UUID — two saves with the same title (even in
    the same second) can never collide or overwrite each other.
    """
    try:
        project_id = uuid.uuid4().hex
        project.savedAt = project.savedAt or datetime.now(UTC).isoformat()
        created = await db_create_project(project_id, project.model_dump(), user_id=current_user["user_id"])
        if not created:
            # UUID collision is astronomically unlikely; retry once defensively.
            project_id = uuid.uuid4().hex
            created = await db_create_project(project_id, project.model_dump(), user_id=current_user["user_id"])
            if not created:
                raise HTTPException(status_code=409, detail="Could not allocate a unique project id.")
        return SaveResponse(ok=True, id=project_id)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.put("/projects/{project_id}", response_model=SaveResponse | ErrorResponse)
async def update_project(
    project_id: str,
    project: ProjectPayload,
    current_user: dict[str, Any] = Depends(get_current_user),  # noqa: B008
):
    """Update an existing project only when the current user owns it.

    A canonical v3 document must keep its ``documentId`` and carry a higher
    ``revision`` than the stored one; otherwise 409 (stale/foreign write).
    """
    try:
        project.savedAt = project.savedAt or datetime.now(UTC).isoformat()
        guard: dict[str, Any] = {}
        if isinstance(project, ProjectDocumentV3):
            guard = {"document_id": project.documentId, "revision": project.revision}
        outcome = await db_update_project(project_id, project.model_dump(), user_id=current_user["user_id"], **guard)
        if outcome == "missing":
            raise HTTPException(status_code=404, detail=f"Project not found: {project_id}")
        if outcome == "conflict":
            raise HTTPException(
                status_code=409,
                detail="Project was changed elsewhere (stale revision or different document).",
            )
        return SaveResponse(ok=True, id=project_id)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc


@router.get("/projects/{project_id}")
async def load_project(
    project_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),  # noqa: B008
):
    """Load a project by ID. Only the owner can access it."""
    project = await db_get_project_for_user(project_id, user_id=current_user["user_id"])
    if project is None:
        raise HTTPException(status_code=404, detail=f"Project not found: {project_id}")
    return project


@router.delete("/projects/{project_id}", response_model=DeleteResponse | ErrorResponse)
async def delete_project_endpoint(
    project_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),  # noqa: B008
):
    """Delete a project by ID. Only the owner can delete it."""
    deleted = await db_delete_project_for_user(project_id, user_id=current_user["user_id"])
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Project not found: {project_id}")
    return DeleteResponse(ok=True, id=project_id)
