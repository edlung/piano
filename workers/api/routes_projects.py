"""Project CRUD routes."""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import APIRouter, HTTPException
from workers.api.db import (
    db_delete_project,
    db_list_projects,
    db_load_project,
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
async def list_projects():
    return await db_list_projects()


@router.post("/projects", response_model=SaveResponse | ErrorResponse)
async def save_project(project: ProjectData):
    try:
        title = (project.song or {}).get("title", "untitled")
        safe = "".join(c if c.isalnum() or c in "._-" else "-" for c in title).strip(".-") or "project"
        now = datetime.now(timezone.utc)
        project_id = f"{safe}-{now.strftime('%y%m%d-%H%M%S')}"
        project.savedAt = project.savedAt or now.isoformat()
        await db_save_project(project_id, project.model_dump())
        return SaveResponse(ok=True, id=project_id)
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@router.get("/projects/{project_id}")
async def load_project(project_id: str):
    project = await db_load_project(project_id)
    if project is None:
        raise HTTPException(status_code=404, detail=f"Project not found: {project_id}")
    return project


@router.delete("/projects/{project_id}", response_model=DeleteResponse | ErrorResponse)
async def delete_project_endpoint(project_id: str):
    deleted = await db_delete_project(project_id)
    if not deleted:
        raise HTTPException(status_code=404, detail=f"Project not found: {project_id}")
    return DeleteResponse(ok=True, id=project_id)
