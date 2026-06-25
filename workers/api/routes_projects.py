"""Project CRUD routes — protected by auth."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from workers.api.auth import get_current_user
from workers.api.db import (
    db_delete_project_for_user,
    db_get_project_for_user,
    db_list_projects,
    db_save_project,
)
from workers.api.models import (
    DeleteResponse,
    ErrorResponse,
    ProjectData,
    ProjectSummary,
    SaveResponse,
)

router = APIRouter(prefix="/api")


@router.get("/projects", response_model=list[ProjectSummary])
async def list_projects(current_user: dict[str, Any] = Depends(get_current_user)):  # noqa: B008
    """List projects owned by the authenticated user."""
    return await db_list_projects(user_id=current_user["user_id"])


@router.post("/projects", response_model=SaveResponse | ErrorResponse)
async def save_project(
    project: ProjectData,
    current_user: dict[str, Any] = Depends(get_current_user),  # noqa: B008
):
    """Save a project snapshot. Associated with the authenticated user."""
    try:
        title = (project.song or {}).get("title", "untitled")
        safe = "".join(c if c.isalnum() or c in "._-" else "-" for c in title).strip(".-") or "project"
        now = datetime.now(UTC)
        project_id = f"{safe}-{now.strftime('%y%m%d-%H%M%S')}"
        project.savedAt = project.savedAt or now.isoformat()
        await db_save_project(project_id, project.model_dump(), user_id=current_user["user_id"])
        return SaveResponse(ok=True, id=project_id)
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
