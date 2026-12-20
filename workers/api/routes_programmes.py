"""Owner-scoped programmes. Only score references and review summaries may travel."""

import json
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


class Proof(Strict):
    phase: Literal["short1", "short2", "context", "recall", "practice"]
    parent: Identity | None
    first: Bar
    last: Bar
    tempo: int = Field(ge=40, le=120)
    target: int = Field(ge=40, le=120)
    reading: bool
    assisted: bool
    hold: bool = False
    hand: Literal["both", "left", "right"]
    due: Day | None = None


class Step(Strict):
    attempt: Identity
    id: Identity
    slot: int = Field(ge=0, le=2)
    bar: Bar
    at: Timestamp
    day: Day
    result: Literal["win", "fail", "defer", "hint", "pace"]
    proof: Proof | None = None

    @model_validator(mode="after")
    def valid_range(self) -> "Step":
        p = self.proof
        if p and (not p.first <= self.bar <= p.last or p.parent == self.attempt):
            raise ValueError("Invalid step")
        if self.result == "pace" and (not p or p.phase != "practice"):
            raise ValueError("Missing practice target")
        return self


class Programme(Strict):
    id: Identity
    name: str = Field(min_length=1, max_length=80)
    refs: list[Part] = Field(min_length=1, max_length=3)
    revision: int = Field(default=0, ge=0)
    history: list[Run] = Field(default_factory=list, max_length=2048)
    steps: list[Step] = Field(default_factory=list, max_length=8192)


class Catalogue(Strict):
    items: list[Programme] = Field(default_factory=list, max_length=100)


class Cursor(Strict):
    h: Bar
    s: Bar
    run: Identity | None
    step: Identity | None


class Delivery(Strict):
    cursors: dict[Identity, Cursor] | None = Field(default=None, max_length=100)
    item: Programme | None = None


class Reply(Catalogue):
    conflict: bool = False
    more: bool = False
    reset: list[Identity] = Field(default_factory=list)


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
        old_runs = {r.id: r for r in previous.history}
        old_steps = {e.attempt: e for e in previous.steps}
        runs = old_runs | {k: v for k, v in runs.items() if k not in old_runs}
        events = old_steps | {k: v for k, v in events.items() if k not in old_steps}
    for step in item.steps:
        if step.proof:
            target = runs.get(step.id)
            if (
                change.cursors is None
                or not target
                or step.slot >= len(target.rows)
                or target.rows[step.slot].ref.tempo != step.proof.target
            ):
                raise HTTPException(422, "Missing or mismatched target")
    if (not previous and len(data.items) >= 100) or len(runs) > 2048 or len(events) > 8192:
        raise HTTPException(409, "Programme capacity reached")
    item = item.model_copy(
        update={"revision": revision, "history": list(runs.values()), "steps": list(events.values())}
    )
    result = Reply(items=[item, *[p for p in data.items if p.id != item.id]])
    if len(result.model_dump_json().encode()) > 4 * 1024 * 1024:
        raise HTTPException(409, "Programme storage full")
    return result


def page(result: Reply, cursors: dict[str, Cursor] | None) -> Reply:
    if cursors is None:
        return result
    items = []
    reset = []
    more = False
    for p in result.items:
        c = cursors.get(p.id)
        h, s = (c.h, c.s) if c else (0, 0)
        if c and (
            h > len(p.history)
            or s > len(p.steps)
            or (h and p.history[h - 1].id != c.run)
            or (s and p.steps[s - 1].attempt != c.step)
        ):
            reset.append(p.id)
            h = s = 0
        more |= h + 128 < len(p.history) or s + 256 < len(p.steps)
        items.append(p.model_copy(update={"history": p.history[h : h + 128], "steps": p.steps[s : s + 256]}))
    return Reply(items=items, conflict=result.conflict, reset=reset, more=more)


def stored(raw: str, evidence: str, change: Delivery) -> tuple[Reply, str, str]:
    # Old servers must be able to open and update their catalogue on rollback.
    # Keep the complete 2.3 events alongside it in the same transaction.
    base = Catalogue.model_validate_json(raw)
    side = json.loads(evidence)
    for p in base.items:
        p.steps.extend(Step.model_validate(e) for e in side.get(p.id, []))
    full = reconcile(base.model_dump_json(), change)
    data = {}
    public = []
    for p in full.items:
        modern = [e.model_dump(exclude_none=False) for e in p.steps if e.proof]
        if modern:
            data[p.id] = modern
        public.append(p.model_copy(update={"steps": [e for e in p.steps if not e.proof]}))
    compatible = Catalogue(items=public)
    payload = compatible.model_dump_json(exclude={"items": {"__all__": {"steps": {"__all__": {"proof"}}}}})
    if change.cursors is None:
        full = Reply(items=public, conflict=full.conflict)
    return page(full, change.cursors), payload, json.dumps(data, separators=(",", ":"))


@db._cancellation_safe
async def exchange(owner: str, change: Delivery) -> Reply:
    if db._use_postgres():
        async with db._pg_connection() as conn, conn.transaction():
            await conn.execute(
                "INSERT INTO piano_programmes(owner,payload) VALUES ($1,'{}') ON CONFLICT DO NOTHING", owner
            )
            raw = await conn.fetchval("SELECT payload FROM piano_programmes WHERE owner=$1 FOR UPDATE", owner)
            extra = await conn.fetchval("SELECT payload FROM piano_practice_evidence WHERE owner=$1", owner)
            response, payload, meta = stored(raw, extra or "{}", change)
            if change.item and not response.conflict and meta != (extra or "{}"):
                await conn.execute(
                    "INSERT INTO piano_practice_evidence(owner,payload) VALUES ($1,$2) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload",
                    owner,
                    meta,
                )
            if change.item and not response.conflict and raw != payload:
                await conn.execute("UPDATE piano_programmes SET payload=$1 WHERE owner=$2", payload, owner)
            return response
    async with db._sqlite_write() as conn:
        row = await (await conn.execute("SELECT payload FROM piano_programmes WHERE owner=?", (owner,))).fetchone()
        raw = row[0] if row else "{}"
        extra = await (
            await conn.execute("SELECT payload FROM piano_practice_evidence WHERE owner=?", (owner,))
        ).fetchone()
        response, payload, meta = stored(raw, extra[0] if extra else "{}", change)
        if change.item and not response.conflict and meta != (extra[0] if extra else "{}"):
            await conn.execute(
                "INSERT INTO piano_practice_evidence(owner,payload) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload",
                (owner, meta),
            )
        if change.item and not response.conflict and raw != payload:
            await conn.execute(
                "INSERT INTO piano_programmes(owner,payload) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload",
                (owner, payload),
            )
        return response


@router.post("/programmes", response_model_exclude_unset=True)
async def programmes(change: Delivery, user: dict[str, Any] = Depends(get_current_user)) -> Reply:  # noqa: B008
    return await exchange(user["user_id"], change)
