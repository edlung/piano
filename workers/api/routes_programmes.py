"""Owner-scoped programmes. Only score references and review summaries may travel."""

import json
from datetime import date
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import Field, StringConstraints, model_validator

from workers.api import db
from workers.api.auth import get_current_user
from workers.api.fragments import FragmentCursor, FragmentEvent, sync_fragments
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
    archived: Bar = 0
    archived_steps: Bar = 0
    h: Bar
    s: Bar
    run: Identity | None
    step: Identity | None


class ClosePeriod(Strict):
    programme: Identity
    token: Identity
    runs: list[Identity] = Field(min_length=1, max_length=2048)
    revision: int = Field(ge=0)


class Booking(Strict):
    previous: Day | None = None
    run: Identity
    slot: int = Field(ge=0, le=2)
    bar: Bar
    day: Day | None


class Delivery(Strict):
    fragments: list[FragmentEvent] = Field(default_factory=list, max_length=32768)
    positions: dict[Identity, FragmentCursor] | None = Field(default=None, max_length=100)
    v24: bool = False
    v26: bool = False
    v27: bool = False
    close: ClosePeriod | None = None
    bookings: list[Booking] = Field(default_factory=list, max_length=512)
    cursors: dict[Identity, Cursor] | None = Field(default=None, max_length=100)
    item: Programme | None = None


class PeriodInfo(Strict):
    count: int
    runs: int
    steps: int
    bookings: dict[str, str]


class Reply(Catalogue):
    fragments: dict[str, list[FragmentEvent]] = Field(default_factory=dict)
    restarts: list[Identity] = Field(default_factory=list)
    periods: dict[str, PeriodInfo] = Field(default_factory=dict)
    capacity: int = 0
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
            c.archived != (result.periods[p.id].runs if p.id in result.periods else 0)
            or c.archived_steps != (result.periods[p.id].steps if p.id in result.periods else 0)
            or h > len(p.history)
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
    payload, meta = encode_active(full)
    if change.cursors is None:
        full = Reply(items=Catalogue.model_validate_json(payload).items, conflict=full.conflict)
    return page(full, change.cursors), payload, meta


def encode_active(full: Reply) -> tuple[str, str]:
    data = {}
    public = []
    for p in full.items:
        modern = [e.model_dump(exclude_none=False) for e in p.steps if e.proof]
        if modern:
            data[p.id] = modern
        public.append(p.model_copy(update={"steps": [e for e in p.steps if not e.proof]}))
    compatible = Catalogue(items=public)
    payload = compatible.model_dump_json(exclude={"items": {"__all__": {"steps": {"__all__": {"proof"}}}}})
    return payload, json.dumps(data, separators=(",", ":"))


class Period(Strict):
    token: Identity
    programme: Identity
    runs: list[Run]
    steps: list[Step]


class Vault(Strict):
    periods: list[Period] = Field(default_factory=list)
    bookings: dict[str, dict[str, str]] = Field(default_factory=dict)


def with_periods(raw: str, evidence: str, vault: str, change: Delivery) -> tuple[Reply, str, str, str]:
    """Split acknowledged rows from the 2.3 catalogue under the owner's write lock.

    Logical history (periods first) is paged with the same stable run/step IDs.
    A disconnected client can still append a step to an already archived run.
    """
    if not change.v24:
        if change.close or change.bookings:
            raise HTTPException(422, "Unsupported programme request")
        response, payload, meta = stored(raw, evidence, change)
        return response, payload, meta, vault
    if change.cursors is None or (change.close and change.item):
        raise HTTPException(422, "Missing cursor or independent period request")
    archive = Vault.model_validate_json(vault)
    active = Catalogue.model_validate_json(raw)
    side = json.loads(evidence)
    end = change.close
    if end and not any(p.token == end.token and p.programme == end.programme for p in archive.periods):
        program = next((p for p in active.items if p.id == end.programme), None)
        ids = set(end.runs)
        if not program or end.revision != program.revision or not ids.issubset({r.id for r in program.history}):
            raise HTTPException(409, "History changed, reload first")
        rows = [r for r in program.history if r.id in ids]
        events = [s for s in program.steps if s.id in ids]
        events.extend(Step.model_validate(s) for s in side.get(program.id, []) if s["id"] in ids)
        archive.periods.append(Period(token=end.token, programme=program.id, runs=rows, steps=events))
        program.history = [r for r in program.history if r.id not in ids]
        program.steps = [s for s in program.steps if s.id not in ids]
        side[program.id] = [s for s in side.get(program.id, []) if s["id"] not in ids]
        raw = active.model_dump_json()
        evidence = json.dumps(side)

    item = change.item
    if item:
        frozen = {r.id: (p, r) for p in archive.periods if p.programme == item.id for r in p.runs}
        existing = {s.attempt for p in archive.periods if p.programme == item.id for s in p.steps}
        events = []
        for event in item.steps:
            if event.attempt in existing:
                continue
            if event.id not in frozen:
                events.append(event)
                continue
            period, run = frozen[event.id]
            if event.slot >= len(run.rows) or (event.proof and run.rows[event.slot].ref.tempo != event.proof.target):
                raise HTTPException(422, "Missing or mismatched archived target")
            period.steps.append(event)
            existing.add(event.attempt)
        patch = item.model_copy(update={"history": [r for r in item.history if r.id not in frozen], "steps": events})
        change = change.model_copy(update={"item": patch})
    # Materialise active rows with proof metadata, without applying the 2.3 field projection.
    base = Catalogue.model_validate_json(raw)
    for p in base.items:
        p.steps.extend(Step.model_validate(s) for s in side.get(p.id, []))
    result = reconcile(base.model_dump_json(), change)
    if result.conflict:
        archive = Vault.model_validate_json(vault)
    payload, meta = encode_active(result)
    result.capacity = len(result.model_dump_json().encode())
    result.periods = {}
    for p in result.items:
        runs: dict[str, Run] = {}
        steps: dict[str, Step] = {}
        completed = 0
        for period in archive.periods:
            if period.programme != p.id:
                continue
            completed += 1
            runs.update({r.id: r for r in period.runs})
            steps.update({e.attempt: e for e in period.steps})
        counts = (len(runs), len(steps))
        runs.update({r.id: r for r in p.history})
        steps.update({e.attempt: e for e in p.steps})
        p.history = list(runs.values())
        p.steps = list(steps.values())
        if change.bookings and item and p.id == item.id and not result.conflict:
            agenda = archive.bookings.setdefault(p.id, {})
            for b in change.bookings:
                target = runs.get(b.run)
                if (
                    not target
                    or b.slot >= len(target.rows)
                    or not any(i.bar == b.bar for i in target.rows[b.slot].issues)
                ):
                    raise HTTPException(422, "Unknown appointment")
                key = f"{b.run}/{b.slot}/{b.bar}"
                if change.v27 and "previous" in b.model_fields_set and agenda.get(key) != b.previous:
                    # A second client booked this slot while this device was offline.
                    # Return the authoritative date for an explicit choice.
                    continue
                if b.day:
                    try:
                        date.fromisoformat(b.day)
                    except ValueError as exc:
                        raise HTTPException(422, "Invalid appointment") from exc
                    agenda[key] = b.day
                else:
                    agenda.pop(key, None)
            if len(agenda) > 512:
                raise HTTPException(409, "Appointment capacity reached")
        result.periods[p.id] = PeriodInfo(
            count=completed, runs=counts[0], steps=counts[1], bookings=archive.bookings.get(p.id, {})
        )
    new_vault = archive.model_dump_json()
    if len(new_vault.encode()) > 32 * 1024 * 1024:
        raise HTTPException(409, "Archive capacity reached")
    response = page(result, change.cursors)
    response.periods = result.periods
    response.capacity = result.capacity
    return response, payload, meta, new_vault


def fragment_page(raw: str, change: Delivery, response: Reply) -> str:
    if not change.v24 or change.positions is None:
        raise HTTPException(422, "Fragment cursors required")
    target = change.item.id if change.item and not response.conflict else None
    result, response.fragments, response.restarts, more = sync_fragments(
        raw,
        {p.id for p in response.items},
        target,
        [] if response.conflict else change.fragments,
        change.positions,
        change.v26,
        change.v27,
    )
    response.more |= more
    return result


@db._cancellation_safe
async def exchange(owner: str, change: Delivery) -> Reply:
    if db._use_postgres():
        async with db._pg_connection() as conn, conn.transaction():
            await conn.execute(
                "INSERT INTO piano_programmes(owner,payload) VALUES ($1,'{}') ON CONFLICT DO NOTHING", owner
            )
            raw = await conn.fetchval("SELECT payload FROM piano_programmes WHERE owner=$1 FOR UPDATE", owner)
            extra = await conn.fetchval("SELECT payload FROM piano_practice_evidence WHERE owner=$1", owner)
            periods = await conn.fetchval("SELECT payload FROM piano_programme_periods WHERE owner=$1", owner)
            response, payload, meta, periods_out = with_periods(raw, extra or "{}", periods or "{}", change)
            if change.positions is not None or change.fragments:
                old = await conn.fetchval("SELECT payload FROM piano_fragment_events WHERE owner=$1", owner) or "{}"
                events = fragment_page(old, change, response)
                if events != old:
                    await conn.execute(
                        "INSERT INTO piano_fragment_events(owner,payload) VALUES ($1,$2) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload",
                        owner,
                        events,
                    )
            if (change.item or change.close) and not response.conflict and periods_out != (periods or "{}"):
                await conn.execute(
                    "INSERT INTO piano_programme_periods(owner,payload) VALUES ($1,$2) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload",
                    owner,
                    periods_out,
                )
            if (change.item or change.close) and not response.conflict and meta != (extra or "{}"):
                await conn.execute(
                    "INSERT INTO piano_practice_evidence(owner,payload) VALUES ($1,$2) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload",
                    owner,
                    meta,
                )
            if (change.item or change.close) and not response.conflict and raw != payload:
                await conn.execute("UPDATE piano_programmes SET payload=$1 WHERE owner=$2", payload, owner)
            return response
    async with db._sqlite_write() as conn:
        row = await (await conn.execute("SELECT payload FROM piano_programmes WHERE owner=?", (owner,))).fetchone()
        raw = row[0] if row else "{}"
        extra = await (
            await conn.execute("SELECT payload FROM piano_practice_evidence WHERE owner=?", (owner,))
        ).fetchone()
        periods = await (
            await conn.execute("SELECT payload FROM piano_programme_periods WHERE owner=?", (owner,))
        ).fetchone()
        archive = periods[0] if periods else "{}"
        response, payload, meta, periods_out = with_periods(raw, extra[0] if extra else "{}", archive, change)
        if change.positions is not None or change.fragments:
            found = await (
                await conn.execute("SELECT payload FROM piano_fragment_events WHERE owner=?", (owner,))
            ).fetchone()
            prior = found[0] if found else "{}"
            events = fragment_page(prior, change, response)
            if events != prior:
                await conn.execute(
                    "INSERT INTO piano_fragment_events(owner,payload) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload",
                    (owner, events),
                )
        if (change.item or change.close) and not response.conflict and periods_out != archive:
            await conn.execute(
                "INSERT INTO piano_programme_periods(owner,payload) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload",
                (owner, periods_out),
            )
        if (change.item or change.close) and not response.conflict and meta != (extra[0] if extra else "{}"):
            await conn.execute(
                "INSERT INTO piano_practice_evidence(owner,payload) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload",
                (owner, meta),
            )
        if (change.item or change.close) and not response.conflict and raw != payload:
            await conn.execute(
                "INSERT INTO piano_programmes(owner,payload) VALUES (?,?) ON CONFLICT(owner) DO UPDATE SET payload=excluded.payload",
                (owner, payload),
            )
        return response


@router.post("/programmes", response_model_exclude_unset=True)
async def programmes(change: Delivery, user: dict[str, Any] = Depends(get_current_user)) -> Reply:  # noqa: B008
    return await exchange(user["user_id"], change)
