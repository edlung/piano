"""Shared lifecycle vocabulary, guest capabilities and public payloads.

Guest ownership uses a random capability token returned to the client once on
job creation.  The token is stored as a SHA-256 hash with an expiry and is
scoped to that single job; knowing the job id alone grants no access.
"""

from __future__ import annotations

import hashlib
import hmac
import os
import secrets
from datetime import UTC, datetime, timedelta
from typing import Any

from workers.api.db import (
    JOB_STATUS_CANCELLED,
    JOB_STATUS_COMPLETED,
    JOB_STATUS_FAILED,
    JOB_STATUS_INTERRUPTED,
    JOB_STATUS_PROCESSING,
    JOB_STATUS_QUEUED,
    JOB_TERMINAL_STATUSES,
)

QUEUED = JOB_STATUS_QUEUED
PROCESSING = JOB_STATUS_PROCESSING
COMPLETED = JOB_STATUS_COMPLETED
FAILED = JOB_STATUS_FAILED
CANCELLED = JOB_STATUS_CANCELLED
INTERRUPTED = JOB_STATUS_INTERRUPTED

TERMINAL_STATUSES = JOB_TERMINAL_STATUSES

GUEST_CAPABILITY_TTL_HOURS = int(os.getenv("GUEST_CAPABILITY_TTL_HOURS", "24"))


def new_guest_capability() -> str:
    """Return a URL-safe random capability token."""
    return secrets.token_urlsafe(32)


def hash_guest_capability(token: str) -> str:
    """Hash a capability token for durable storage."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def capability_matches(token: str, stored_hash: str) -> bool:
    """Constant-time comparison of a presented token against its stored hash."""
    return hmac.compare_digest(hash_guest_capability(token), stored_hash)


def guest_capability_expiry(now: datetime | None = None) -> datetime:
    """Return the moment at which a fresh guest capability expires."""
    base = now or datetime.now(UTC)
    return base + timedelta(hours=GUEST_CAPABILITY_TTL_HOURS)


def is_terminal(status: str) -> bool:
    return status in TERMINAL_STATUSES


def public_job_payload(job: dict[str, Any]) -> dict[str, Any]:
    """Build the public status payload for a job record.

    Ownership material (capability hash, lease owner) is never exposed.
    """
    payload: dict[str, Any] = {
        "jobId": job["id"],
        "status": job["status"],
        "stage": job.get("stage"),
        "progress": job.get("progress") or 0,
        "message": job.get("message") or "",
        "backend": job.get("backend") or "unknown",
        "attempts": job.get("attempts") or 0,
        "createdAt": job.get("createdAt") or "",
        "updatedAt": job.get("updatedAt") or "",
    }
    if job.get("error"):
        payload["error"] = job["error"]
    if job.get("cancelRequestedAt") and job["status"] not in TERMINAL_STATUSES:
        payload["cancelRequested"] = True
    if job["status"] == INTERRUPTED:
        payload["retryable"] = True
    if job["status"] == "prepared" and job.get("preparedExpiresAt"):
        payload["expiresAt"] = job["preparedExpiresAt"]
    return payload


def public_audio_import_status(job: dict[str, Any]) -> dict[str, Any]:
    """Public status for the /api/audio-import/jobs/{id} contract."""
    return public_job_payload(job)
