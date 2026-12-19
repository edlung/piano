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


class Slot(Strict):
    project: Annotated[str, StringConstraints(pattern="^[0-9a-f]{32}$")] | None = None
    score: Score
    ref: Identity | None = None
    example: Literal["scale-c", "clair", "twinkle", "jacques", "ode", "elise"] | None = None
    tempo: int = Field(ge=40, le=120)
    first: Bar
    hand: Literal["both", "right", "left"]
    last: Bar = 0
    seconds: int = Field(ge=1, le=1800)
    full: bool
    task: Cursor | None = None
    join: bool = False
    previous: Cursor | None = None


class Route(Strict):
    version: int = Field(default=0, ge=0, le=2**52)
    intent: Literal["start", "replace", "progress", "finish", "select", "queue", "warmup", "restart"] = "progress"
    parent: Identity | None = None
    ref: Identity | None = None
    promise: Cursor | None = None
    back: Cursor | None = None
    previous: Cursor | None = None
    backRef: Identity | None = None
    cause: Literal["manual", "time", "short", "done", "next"] = "next"
    origin: Literal["auto", "choice", "week", "queue", "course", "practice"] = "auto"
    line: list[Slot] = Field(default_factory=list, max_length=3)
    until: int = Field(default=0, ge=0, le=86400)
    join: bool = False
    failures: int = Field(default=0, ge=0, le=20)


class Position(Strict):
    cursor: Cursor
    route: Route | None = None


class Extra(Strict):
    current: Position | None = None
    retired: list[Identity] = Field(default_factory=list, max_length=64)
    alternatives: list[Position] = Field(default_factory=list, max_length=5)


class Reply(Ledger):
    route: Route | None = None
    alternatives: list[Position] = Field(default_factory=list)


class Delivery(Ledger):
    events: list[Entry] = Field(default_factory=list, max_length=200)
    route: Route | None = None


def rank(c: Cursor, route: Route | None, same: bool) -> tuple:
    # A timestamp is a tie breaker, never a licence to reopen a finished day.
    version = route.version if route else 0
    if same:
        return (
            c.closed,
            c.steps,
            version,
            c.elapsed,
            c.changed,
            c.model_dump_json(),
            route.model_dump_json() if route else "",
        )
    return c.started, c.changed, c.id


def merge(raw: str, delta: Delivery, now: int, extra: Extra | None = None) -> Reply:
    saved = Ledger.model_validate_json(raw) if raw != "{}" else Ledger(zone=delta.zone)
    events = {(e.id, e.at): e for e in saved.events if e.at >= now - WINDOW}
    for e in delta.events:
        if e.at >= now - WINDOW:
            events.setdefault((e.id, e.at), e)
    cursor, new = saved.cursor, delta.cursor
    meta = extra or Extra()
    # A 1.2 client can still read and update the original ledger during rollback.
    route = meta.current.route if meta.current and meta.current.cursor == cursor else None
    choices = [x for x in meta.alternatives if x.cursor.changed >= now - WINDOW]
    if new and cursor:
        incoming = delta.route
        same = cursor.id == new.id
        replaces = bool(not same and incoming and incoming.parent == cursor.id)
        obsolete = bool(not same and (new.id in meta.retired or (route and route.parent == new.id)))
        wins = not obsolete and (replaces or rank(new, incoming, same) > rank(cursor, route, same))
        winner, loser = (
            (Position(cursor=new, route=incoming), Position(cursor=cursor, route=route))
            if wins
            else (Position(cursor=cursor, route=route), Position(cursor=new, route=incoming))
        )
        if same:
            # Concurrent intervals overlap. Never add them or rewind the active clock.
            winner.cursor = winner.cursor.model_copy(update={"elapsed": max(cursor.elapsed, new.elapsed)})
        selecting = wins and incoming and incoming.intent == "select"
        if wins and replaces:
            meta.retired = [cursor.id, *[key for key in meta.retired if key not in (cursor.id, new.id)]][:64]
        if selecting:
            choices = []
        elif not replaces and not obsolete and not loser.cursor.closed:

            def target(c: Cursor) -> tuple:
                return c.project, c.score, c.block, c.first, c.last, c.hand, c.index, c.tempo

            clash = not same or (
                not winner.cursor.closed
                and cursor.steps == new.steps
                and target(cursor) != target(new)
                and (route.version if route else 0) == (incoming.version if incoming else 0)
            )
            if clash:
                choices = [loser, *[x for x in choices if x.cursor.id != loser.cursor.id]][:5]
        if winner.cursor.closed:
            choices = [item for item in choices if item.cursor.id != winner.cursor.id]
        cursor, route = winner.cursor, winner.route
    elif new:
        cursor, route = new, delta.route
    return Reply(
        events=sorted(events.values(), key=lambda e: (e.at, e.id)),
        cursor=cursor,
        zone=saved.zone,
        route=route,
        alternatives=choices,
    )


def update(raw: str, existing: str | None, data: Delivery, now: int) -> tuple[Reply, str, str]:
    meta = Extra.model_validate_json(existing) if existing else Extra()
    result = merge(raw, data, now, meta)
    current = Position(cursor=result.cursor, route=result.route) if result.cursor else None
    details = Extra(current=current, alternatives=result.alternatives, retired=meta.retired)
    # Keep the original strict 1.2 JSON schema byte-compatible.
    ledger = Ledger(events=result.events, cursor=result.cursor, zone=result.zone)
    return result, ledger.model_dump_json(), details.model_dump_json()


@db._cancellation_safe
async def sync(owner: str, data: Delivery, now: int) -> Reply:
    if db._use_postgres():
        async with db._pg_connection() as conn, conn.transaction():
            await conn.execute("INSERT INTO piano_diary(owner,ledger) VALUES ($1,'{}') ON CONFLICT DO NOTHING", owner)
            raw = await conn.fetchval("SELECT ledger FROM piano_diary WHERE owner=$1 FOR UPDATE", owner)
            old = await conn.fetchval("SELECT payload FROM piano_routes WHERE owner=$1", owner)
            result, ledger, details = update(raw, old, data, now)
            if ledger != raw:
                await conn.execute("UPDATE piano_diary SET ledger=$1 WHERE owner=$2", ledger, owner)
            if details != old:
                await conn.execute(
                    "INSERT INTO piano_routes(owner,payload) VALUES ($1,$2) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload",
                    owner,
                    details,
                )
            return result

    async with db._sqlite_write() as conn:
        row = await (await conn.execute("SELECT ledger FROM piano_diary WHERE owner=?", (owner,))).fetchone()
        side = await (await conn.execute("SELECT payload FROM piano_routes WHERE owner=?", (owner,))).fetchone()
        raw = row[0] if row else "{}"
        old = side[0] if side else None
        result, ledger, details = update(raw, old, data, now)
        if ledger != raw:
            await conn.execute(
                "INSERT INTO piano_diary(owner,ledger) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET ledger=excluded.ledger",
                (owner, ledger),
            )
        if details != old:
            await conn.execute(
                "INSERT INTO piano_routes(owner,payload) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload",
                (owner, details),
            )
        return result


@router.post("/diary", response_model=Reply)
async def synchronize(data: Delivery, current_user: dict[str, Any] = Depends(get_current_user)):  # noqa: B008
    now = int(time.time() * 1000)
    try:
        ZoneInfo(data.zone)
    except (ValueError, ZoneInfoNotFoundError) as exc:
        raise HTTPException(status_code=422, detail="Unknown time zone") from exc
    if data.route and not data.cursor:
        raise HTTPException(status_code=422, detail="Missing lesson")
    cursors = [data.cursor]
    if data.route:
        cursors.extend([data.route.promise, data.route.back, data.route.previous])
        for slot in data.route.line:
            cursors.extend([slot.task, slot.previous])
    if any(e.at > now + 300000 for e in data.events) or any(
        c and (c.changed > now + 300000 or c.started > c.changed or c.first > c.last) for c in cursors
    ):
        raise HTTPException(status_code=422, detail="Check device clock or lesson range")
    return await sync(current_user["user_id"], data, now)
