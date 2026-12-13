"""Private 32-day practice ledger and resumable lesson. No score or media payloads."""

import time
from typing import Annotated, Any, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from workers.api import db
from workers.api.auth import get_current_user

router = APIRouter(prefix="/api/practice")
Minutes = Literal[5, 10, 15, 20, 30]
Identity = Annotated[
    str,
    StringConstraints(
        pattern=r"^(?:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}|legacy-[0-9a-f]{16})$"
    ),
]
Score = Annotated[str, StringConstraints(pattern=r"^[0-9]{1,9}-[0-9a-z]{1,9}$")]
Kind = Literal["course", "week", "warm", "phrase", "control", "review", "free", "repair", "recital", "ear"]
Mark = Annotated[int, Field(ge=0, le=100)]
Bar = Annotated[int, Field(ge=0, le=1000000)]
Timestamp = Annotated[int, Field(gt=0, le=8640000000000000)]
WINDOW = 32 * 86400000


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Entry(Strict):
    id: Identity
    at: Timestamp
    seconds: int = Field(ge=0, le=86400)
    complete: bool
    accuracy: Mark | None = None
    rhythm: Mark | None = None
    goal: Minutes | None = None
    score: Score | None = None
    block: Kind = "free"
    session: Identity | None = None


class Cursor(Strict):
    id: Identity
    changed: Timestamp
    started: Timestamp
    closed: bool
    minutes: Minutes
    elapsed: int = Field(ge=0, le=86400)
    steps: int = Field(ge=0, le=100000)
    block: Kind
    score: Score | None = None
    project: Annotated[str, StringConstraints(pattern="^[0-9a-f]{32}$")] | None = None
    example: Literal["scale-c", "clair", "twinkle", "jacques", "ode", "elise"] | None = None
    first: Bar = 0
    last: Bar = 0
    hand: Literal["both", "right", "left"] = "both"
    mode: Literal["practice", "wait"] = "wait"
    tempo: int = Field(default=100, ge=25, le=200)
    target: int = Field(default=100, ge=25, le=200)
    lead: bool = False
    style: Literal["classic", "pop", "jazz"] = "classic"
    level: Literal["new", "return", "regular"] = "new"
    index: int = Field(default=1, ge=0, le=8)
    week: Identity | None = None
    aim: Literal["time", "piece", "ear"] = "piece"
    deferred: bool = False


class Ledger(Strict):
    events: list[Entry] = Field(default_factory=list)
    cursor: Cursor | None = None
    zone: str = Field(default="UTC", min_length=1, max_length=64)


class Delivery(Ledger):
    events: list[Entry] = Field(default_factory=list, max_length=200)


def merge(raw: str, delta: Delivery, now: int) -> Ledger:
    saved = Ledger.model_validate_json(raw) if raw != "{}" else Ledger(zone=delta.zone)
    # Immutable attempts. A duplicate delivery from an old tab cannot replace a mark.
    events = {(e.id, e.at): e for e in saved.events if e.at >= now - WINDOW}
    for e in delta.events:
        if e.at >= now - WINDOW:
            events.setdefault((e.id, e.at), e)
    cursor = saved.cursor
    new = delta.cursor
    if new and (
        not cursor
        or (new.changed, new.closed, new.steps, new.elapsed, new.id)
        > (cursor.changed, cursor.closed, cursor.steps, cursor.elapsed, cursor.id)
    ):
        cursor = new
    return Ledger(events=sorted(events.values(), key=lambda e: (e.at, e.id)), cursor=cursor, zone=saved.zone)


@db._cancellation_safe
async def sync(owner: str, data: Delivery, now: int) -> Ledger:
    if db._use_postgres():
        async with db._pg_connection() as conn, conn.transaction():
            await conn.execute("INSERT INTO piano_diary(owner,ledger) VALUES ($1,'{}') ON CONFLICT DO NOTHING", owner)
            raw = await conn.fetchval("SELECT ledger FROM piano_diary WHERE owner=$1 FOR UPDATE", owner)
            result = merge(raw, data, now)
            if result.model_dump_json() != raw:
                await conn.execute("UPDATE piano_diary SET ledger=$1 WHERE owner=$2", result.model_dump_json(), owner)
            return result

    async with db._sqlite_write() as conn:
        cursor = await conn.execute("SELECT ledger FROM piano_diary WHERE owner=?", (owner,))
        row = await cursor.fetchone()
        previous = row[0] if row else "{}"
        result = merge(previous, data, now)
        if result.model_dump_json() != previous:
            await conn.execute(
                "INSERT INTO piano_diary(owner,ledger) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET ledger=excluded.ledger",
                (owner, result.model_dump_json()),
            )
        return result


@router.post("/diary", response_model=Ledger)
async def synchronize(data: Delivery, current_user: dict[str, Any] = Depends(get_current_user)):  # noqa: B008
    now = int(time.time() * 1000)
    try:
        ZoneInfo(data.zone)
    except (ValueError, ZoneInfoNotFoundError) as exc:
        raise HTTPException(status_code=422, detail="Unknown time zone") from exc
    if any(e.at > now + 300000 for e in data.events) or (
        data.cursor
        and (
            data.cursor.changed > now + 300000
            or data.cursor.started > data.cursor.changed
            or data.cursor.first > data.cursor.last
        )
    ):
        raise HTTPException(status_code=422, detail="Check device clock or lesson range")
    return await sync(current_user["user_id"], data, now)
