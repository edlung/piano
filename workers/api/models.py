"""Pydantic models for the Piano API."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Discriminator, Field, Tag

PROJECT_DOCUMENT_VERSION = 3


class ProjectData(BaseModel):
    """Legacy (v1/v2) project snapshot — kept for backwards compatibility.

    Unknown fields are ignored exactly as before; v3 documents never use this
    model (see :data:`ProjectPayload`).
    """

    version: Literal[1, 2] = 2
    savedAt: str | None = None
    song: dict[str, Any] | None = None
    arrangement: dict[str, Any] | None = None
    harmony: dict[str, Any] | None = None
    progress: dict[str, Any] | None = None
    audioJob: dict[str, Any] | None = None


class ProjectSongV3(BaseModel):
    """Immutable source of a v3 document: source notes/tracks are required.

    Other song attributes (tempo, meter, format, provenance flags, ...) are
    preserved verbatim.
    """

    model_config = ConfigDict(extra="allow")

    title: str | None = None
    sourceType: str | None = None
    notes: list[dict[str, Any]]
    tracks: list[dict[str, Any]]


class ProjectDocumentV3(BaseModel):
    """Canonical v3 project document (apps/web/src/project-store.js).

    Every top-level field is declared; unknown top-level fields are rejected
    (422) instead of being silently dropped, so authoritative document state
    can never disappear on the way to the database.  ``id`` is the
    server-assigned project id that GET echoes back; it is accepted so a GET
    body can be saved again, but never stored (the URL id is authoritative).
    """

    model_config = ConfigDict(extra="forbid")

    id: str | None = Field(default=None, exclude=True)
    version: Literal[3]
    documentId: str = Field(min_length=1)
    revision: int = Field(ge=1)
    savedAt: str | None = None
    provenance: dict[str, Any]
    song: ProjectSongV3
    arrangement: dict[str, Any] | None = None
    baseArrangement: dict[str, Any] | None = None
    harmony: dict[str, Any] | None = None
    baseHarmony: dict[str, Any] | None = None
    progress: dict[str, Any] | None = None
    audioJob: dict[str, Any] | None = None


def _project_version_tag(value: Any) -> str:
    version = value.get("version", 2) if isinstance(value, dict) else getattr(value, "version", 2)
    return "v3" if version == PROJECT_DOCUMENT_VERSION else "legacy"


# Request body for project create/update: v3 documents validate strictly,
# anything else must be a legacy v1/v2 snapshot (other versions -> 422).
ProjectPayload = Annotated[
    Annotated[ProjectData, Tag("legacy")] | Annotated[ProjectDocumentV3, Tag("v3")],
    Discriminator(_project_version_tag),
]


class ProjectSummary(BaseModel):
    """Lightweight project listing entry."""

    id: str
    title: str
    savedAt: str = ""
    sourceType: str = "midi"
    # The same file opened on another device is recognised by its contents.
    sourceKey: str | None = None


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
