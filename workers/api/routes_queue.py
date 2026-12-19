"""Pre-lesson drafts. This endpoint cannot write diary positions or practice time."""

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends
from pydantic import Field, StringConstraints, model_validator

from workers.api import db
from workers.api.auth import get_current_user
from workers.api.routes_diary import Bar, Identity, Minutes, Score, Strict

router = APIRouter(prefix="/api/practice")


class Piece(Strict):
    ref: Identity
    score: Score
    project: Annotated[str, StringConstraints(pattern="^[0-9a-f]{32}$")] | None = None
    example: Literal["scale-c", "clair", "twinkle", "jacques", "ode", "elise"] | None = None
    tempo: int = Field(ge=40, le=120)
    hand: Literal["both", "right", "left"]
    first: Bar
    last: Bar
    seconds: int = Field(ge=1, le=1800)
    full: bool


class Draft(Strict):
    minutes: Minutes
    pinned: bool
    line: list[Piece] = Field(min_length=1, max_length=3)

    @model_validator(mode="after")
    def validate_line(self) -> "Draft":
        if len({p.ref for p in self.line}) != len(self.line) or any(p.last < p.first for p in self.line):
            raise ValueError("Invalid selection")
        if sum(p.seconds for p in self.line) > self.minutes * 60:
            raise ValueError("Invalid duration")
        return self


class Version(Strict):
    revision: int = Field(default=0, ge=0, le=2**52)
    draft: Draft | None = None


class Delivery(Version):
    write: bool = False


class Reply(Version):
    conflict: bool = False


def reconcile(raw: str, change: Delivery) -> Reply:
    old = Version.model_validate_json(raw)
    if not change.write or change.draft == old.draft:
        return Reply(**old.model_dump())
    if old.revision != change.revision:
        return Reply(**old.model_dump(), conflict=True)
    return Reply(revision=old.revision + 1, draft=change.draft)


@db._cancellation_safe
async def exchange(owner: str, change: Delivery) -> Reply:
    def merge(raw: str) -> tuple[Reply, str]:
        current = reconcile(raw, change)
        return current, current.model_dump_json(exclude={"conflict"})

    if db._use_postgres():
        async with db._pg_connection() as conn, conn.transaction():
            await conn.execute("INSERT INTO piano_queues(owner,payload) VALUES ($1,'{}') ON CONFLICT DO NOTHING", owner)
            raw = await conn.fetchval("SELECT payload FROM piano_queues WHERE owner=$1 FOR UPDATE", owner)
            response, payload = merge(raw)
            if change.write and not response.conflict and raw != payload:
                await conn.execute("UPDATE piano_queues SET payload=$1 WHERE owner=$2", payload, owner)
            return response
    async with db._sqlite_write() as conn:
        row = await (await conn.execute("SELECT payload FROM piano_queues WHERE owner=?", (owner,))).fetchone()
        raw = row[0] if row else "{}"
        response, payload = merge(raw)
        if change.write and not response.conflict and raw != payload:
            await conn.execute(
                "INSERT INTO piano_queues(owner,payload) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload",
                (owner, payload),
            )
        return response


@router.post("/queue")
async def queue(change: Delivery, user: dict[str, Any] = Depends(get_current_user)) -> Reply:  # noqa: B008
    return await exchange(user["user_id"], change)
