"""Owner-scoped programmes. Only score references and review summaries may travel."""

from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, StringConstraints, model_validator

from workers.api import db
from workers.api.auth import get_current_user
from workers.api.routes_diary import Bar, Identity, Mark, Strict, Timestamp

router = APIRouter(prefix="/api/practice")
Day = Annotated[str, StringConstraints(pattern=r"^\d{4}-\d\d-\d\d$")]


class Part(Strict):
    title: str = Field(max_length=512)
    remote: Annotated[str, StringConstraints(pattern="^[0-9a-f]{32}$")]
    docId: str = Field(min_length=1, max_length=160)
    edition: str = Field(min_length=1, max_length=4096)
    tempo: int = Field(ge=40, le=120)
    reading: bool


class Issue(Strict):
    bar: Bar
    kind: Literal["miss", "extra", "late", "early"]
    hand: Literal["both", "left", "right"]
    mandatory: bool
    note: Bar | None = None  # index in the pinned score, never the performed pitch


class Row(Strict):
    ref: Part
    status: Literal["full", "silent", "stopped", "wrong", "partial"]
    hits: Bar
    expected: int = Field(gt=0, le=1000000)
    extras: Bar
    accuracy: Mark | None
    rhythm: Mark | None
    issues: list[Issue] = Field(max_length=4096)

    @model_validator(mode="after")
    def evidence(self) -> "Row":
        if self.hits > self.expected or (
            self.status == "full" and (5 * self.hits < 4 * self.expected or self.accuracy is None)
        ):
            raise ValueError("Inconsistent coverage")
        if self.status == "silent" and (self.hits or self.extras):
            raise ValueError("Unexpected input")
        return self


class Run(Strict):
    id: Identity
    at: Timestamp
    rows: list[Row] = Field(min_length=1, max_length=3)


class Step(Strict):
    attempt: Identity
    id: Identity
    slot: int = Field(ge=0, le=2)
    bar: Bar
    at: Timestamp
    day: Day
    result: Literal["win", "fail", "defer", "hint"]


class Programme(Strict):
    id: Identity
    name: str = Field(min_length=1, max_length=80)
    refs: list[Part] = Field(min_length=1, max_length=3)
    revision: int = Field(default=0, ge=0)
    history: list[Run] = Field(default_factory=list, max_length=2048)
    steps: list[Step] = Field(default_factory=list, max_length=8192)


class Catalogue(Strict):
    items: list[Programme] = Field(default_factory=list, max_length=100)


class Delivery(Strict):
    item: Programme | None = None


class Reply(Catalogue):
    conflict: bool = False


def reconcile(raw: str, change: Delivery) -> Reply:
    """Revisions protect the programme order. Runs and exercises are immutable sets."""
    data = Catalogue.model_validate_json(raw)
    item = change.item
    if not item:
        return Reply(items=data.items)
    previous = next((p for p in data.items if p.id == item.id), None)
    same = previous and previous.refs == item.refs and previous.name == item.name
    if not same and item.revision != (previous.revision if previous else 0):
        return Reply(items=data.items, conflict=True)
    revision = (previous.revision if previous else 0) + (0 if same else 1)
    runs = {r.id: r for r in item.history}
    events = {e.attempt: e for e in item.steps}
    if previous:
        runs.update({r.id: r for r in previous.history})
        events.update({e.attempt: e for e in previous.steps})
    if (not previous and len(data.items) >= 100) or len(runs) > 2048 or len(events) > 8192:
        raise HTTPException(409, "Programme capacity reached")
    item = item.model_copy(
        update={"revision": revision, "history": list(runs.values()), "steps": list(events.values())}
    )
    result = Reply(items=[item, *[p for p in data.items if p.id != item.id]])
    if len(result.model_dump_json().encode()) > 4 * 1024 * 1024:
        raise HTTPException(409, "Programme storage full")
    return result


@db._cancellation_safe
async def exchange(owner: str, change: Delivery) -> Reply:
    def merge(raw: str) -> tuple[Reply, str]:
        current = reconcile(raw, change)
        return current, current.model_dump_json(exclude={"conflict"})

    if db._use_postgres():
        async with db._pg_connection() as conn, conn.transaction():
            await conn.execute(
                "INSERT INTO piano_programmes(owner,payload) VALUES ($1,'{}') ON CONFLICT DO NOTHING", owner
            )
            raw = await conn.fetchval("SELECT payload FROM piano_programmes WHERE owner=$1 FOR UPDATE", owner)
            response, payload = merge(raw)
            if change.item and not response.conflict and raw != payload:
                await conn.execute("UPDATE piano_programmes SET payload=$1 WHERE owner=$2", payload, owner)
            return response
    async with db._sqlite_write() as conn:
        row = await (await conn.execute("SELECT payload FROM piano_programmes WHERE owner=?", (owner,))).fetchone()
        raw = row[0] if row else "{}"
        response, payload = merge(raw)
        if change.item and not response.conflict and raw != payload:
            await conn.execute(
                "INSERT INTO piano_programmes(owner,payload) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload",
                (owner, payload),
            )
        return response


@router.post("/programmes")
async def programmes(change: Delivery, user: dict[str, Any] = Depends(get_current_user)) -> Reply:  # noqa: B008
    return await exchange(user["user_id"], change)
