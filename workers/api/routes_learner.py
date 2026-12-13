"""Account-scoped course progress, independent of saved pieces and raw attempts."""

import time
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from workers.api import db
from workers.api.auth import get_current_user

router = APIRouter(prefix="/api/practice")
Step = Annotated[str, StringConstraints(pattern=r"^(classic|pop|jazz)-[1-8]$")]
Mark = Annotated[int, Field(strict=True, ge=85, le=100)]


class Learner(BaseModel):
    model_config = ConfigDict(extra="forbid")
    level: Literal["new", "return", "regular"] = "new"
    style: Literal["classic", "pop", "jazz"] = "classic"
    goal: Literal["piece", "time", "ear"] = "piece"
    minutes: Literal[5, 10, 15, 20, 30] = 10
    changed: int = Field(0, ge=0, strict=True)
    marks: dict[Step, Mark] = Field(default_factory=dict, max_length=24)


def merge(raw: str, incoming: Learner) -> Learner:
    saved = Learner.model_validate_json(raw)

    # The same (timestamp, settings) ordering is used by the offline client.
    def order(v):
        return (v.changed, v.level, v.style, v.goal, v.minutes)

    winner = max(saved, incoming, key=order)
    marks = dict(saved.marks)
    for key, value in incoming.marks.items():
        marks[key] = max(marks.get(key, 0), value)
    return winner.model_copy(update={"marks": marks})


@db._cancellation_safe
async def sync(owner: str, payload: Learner) -> Learner:
    if db._use_postgres():
        async with db._pg_connection() as conn, conn.transaction():
            await conn.execute(
                "INSERT INTO piano_learners(owner,profile) VALUES ($1,'{}') ON CONFLICT DO NOTHING", owner
            )
            raw = await conn.fetchval("SELECT profile FROM piano_learners WHERE owner=$1 FOR UPDATE", owner)
            result = merge(raw, payload)
            if result.model_dump_json() != raw:
                await conn.execute(
                    "UPDATE piano_learners SET profile=$1 WHERE owner=$2", result.model_dump_json(), owner
                )
            return result

    async with db._sqlite_write() as conn:
        cursor = await conn.execute("SELECT profile FROM piano_learners WHERE owner=?", (owner,))
        row = await cursor.fetchone()
        previous = row[0] if row else "{}"
        result = merge(previous, payload)
        if result.model_dump_json() != previous:
            await conn.execute(
                "INSERT INTO piano_learners(owner,profile) VALUES (?,?) "
                "ON CONFLICT(owner) DO UPDATE SET profile=excluded.profile",
                (owner, result.model_dump_json()),
            )
        return result


@router.post("/learner", response_model=Learner)
async def synchronize(payload: Learner, current_user: dict[str, Any] = Depends(get_current_user)):  # noqa: B008
    if payload.changed > time.time() * 1000 + 300000:
        raise HTTPException(status_code=422, detail="Check device clock")
    return await sync(current_user["user_id"], payload)
