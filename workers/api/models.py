"""Pydantic models for the Piano API."""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel


class ProjectData(BaseModel):
    """Full project snapshot sent by the frontend."""

    version: int = 2
    savedAt: str | None = None
    song: dict[str, Any] | None = None
    arrangement: dict[str, Any] | None = None
    harmony: dict[str, Any] | None = None
    progress: dict[str, Any] | None = None
    audioJob: dict[str, Any] | None = None


class ProjectSummary(BaseModel):
    """Lightweight project listing entry."""

    id: str
    title: str
    savedAt: str = ""
    sourceType: str = "midi"


class SaveResponse(BaseModel):
    ok: bool
    id: str


class DeleteResponse(BaseModel):
    ok: bool
    id: str


class ErrorResponse(BaseModel):
    ok: bool = False
    error: str


class AudioJobResponse(BaseModel):
    ok: bool
    job: dict[str, Any]
    jobPath: str
    inputPath: str
    backend: str = "unknown"


# ---------------------------------------------------------------------------
# Auth models
# ---------------------------------------------------------------------------


class UserCreate(BaseModel):
    username: str
    password: str
    email: str = ""


class UserResponse(BaseModel):
    id: str
    username: str
    email: str = ""


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user_id: str
    username: str
