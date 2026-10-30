"""Staged-source cleanup for prepared (not yet started) audio imports.

Files are removed only by the caller that *won* the fencing transition that
ended the reservation (explicit cancel or expiry), so a concurrent start can
never lose its source.  Deletion is confined to the server's import storage
root; a path outside it is refused and stays counted.  A failed deletion
keeps ``staged_bytes`` in the quota and is retried by the periodic sweep, so
the physical cleanup bound is the prepared TTL plus the sweep interval.  A
directory that is already absent (removed just before a crash) counts as
removed, so its charge is released by the retry.

The staging directory of an upload is owned by its durable ``receiving`` row
from before the first byte is written (see ``routes_audio_import``); a crash
during intake therefore leaves a charged row that expires and is swept like
any other reservation.
"""

from __future__ import annotations

import asyncio
import logging
import shutil
from datetime import datetime
from pathlib import Path

from workers.api.db import db_end_prepared, db_expire_prepared, db_list_unreleased_staging, db_release_staging, utcnow

logger = logging.getLogger("piano.prepared_storage")


def remove_staged(job_dir: str, root: Path) -> bool:
    """Delete a reservation directory inside *root*; True when nothing remains."""
    if not job_dir:
        return True
    path = Path(job_dir).resolve()
    base = root.resolve()
    if path == base or not path.is_relative_to(base):
        logger.error("Refusing to delete staged path outside %s: %s", base, path)
        return False
    try:
        shutil.rmtree(path)
    except FileNotFoundError:
        pass  # already gone (e.g. removed before a crash): idempotent success
    except OSError:
        logger.warning("Could not remove staged files %s; will retry", path, exc_info=True)
        return False
    return not path.exists()


async def release_staging(job_id: str, job_dir: str, root: Path) -> bool:
    """Remove an ended reservation's files and release its quota bytes."""
    if await asyncio.to_thread(remove_staged, job_dir, root):
        await db_release_staging(job_id)
        return True
    return False


async def end_prepared(job_id: str, root: Path, *, stage: str, message: str) -> bool:
    """End an unstarted reservation and clean up its files (winner only)."""
    job_dir = await db_end_prepared(job_id, stage=stage, message=message)
    if job_dir is None:
        return False
    await release_staging(job_id, job_dir, root)
    return True


async def sweep_prepared(root: Path, *, now: datetime | None = None) -> list[tuple[str, str]]:
    """Expire overdue reservations and retry pending cleanups."""
    actions: list[tuple[str, str]] = []
    for job_id, job_dir in await db_expire_prepared(now=now or utcnow()):
        actions.append((job_id, "expired"))
        await release_staging(job_id, job_dir, root)
    for job_id, job_dir in await db_list_unreleased_staging():
        if await release_staging(job_id, job_dir, root):
            actions.append((job_id, "staging_released"))
    return actions
