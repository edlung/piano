"""Append-only keyboard summaries. The 2.4 tables remain readable on rollback."""

import json
from datetime import date
from typing import Literal

from fastapi import HTTPException
from pydantic import Field, model_validator

from workers.api.routes_diary import Bar, Identity, Strict, Timestamp


class PracticeRef(Strict):
    docId: str = Field(min_length=1, max_length=160)
    edition: str = Field(min_length=1, max_length=4096)
    tempo: int = Field(ge=40, le=120)
    reading: bool


class FragmentEvent(Strict):
    uid: Identity
    ref: PracticeRef
    at: Timestamp
    day: str = Field(pattern=r"^\d{4}-\d\d-\d\d$")
    kind: Literal["move", "win", "miss", "legacy", "carried", "hint", "book", "skip"]
    first: Bar
    last: Bar
    hand: Literal["left", "right", "both"]
    tempo: int = Field(ge=40, le=120)
    bridge: bool
    hold: bool
    index: Bar
    parents: list[Identity] = Field(max_length=64)
    when: str = Field(default="", max_length=10)

    @model_validator(mode="after")
    def consistent(self) -> "FragmentEvent":
        date.fromisoformat(self.day)
        if self.when:
            date.fromisoformat(self.when)
        if bool(self.when) != (self.kind in ("book", "skip")):
            raise ValueError("Invalid appointment")
        if (
            not 0 <= self.last - self.first <= 7
            or self.uid in self.parents
            or (self.bridge and self.last != self.first + 1)
        ):
            raise ValueError("Invalid fragment")
        return self


class FragmentCursor(Strict):
    offset: Bar
    tail: Identity | None


def sync_fragments(
    raw: str,
    programmes: set[str],
    target: str | None,
    events: list[FragmentEvent],
    cursors: dict[str, FragmentCursor],
) -> tuple[str, dict[str, list[FragmentEvent]], list[str], bool]:
    # Always called inside the same owner transaction as the attached programme.
    catalogue: dict[str, list[dict]] = json.loads(raw)
    if events:
        if not target or target not in programmes:
            raise HTTPException(422, "Unknown programme")
        rows = catalogue.setdefault(target, [])
        seen = {r["uid"]: r for r in rows}
        for event in events:
            data = event.model_dump()
            if event.uid in seen:
                if seen[event.uid] != data:
                    raise HTTPException(409, "Fragment event collision")
                continue
            rows.append(data)
            seen[event.uid] = data
        raw = json.dumps(catalogue, ensure_ascii=False, separators=(",", ":"))
        if len(raw.encode()) > 32 * 1024 * 1024:
            raise HTTPException(409, "Fragment history capacity reached")
    reply: dict[str, list[FragmentEvent]] = {}
    reset: list[str] = []
    more = False
    for key in programmes:
        rows = catalogue.get(key, [])
        cursor = cursors.get(key)
        offset = cursor.offset if cursor else 0
        if cursor and (offset > len(rows) or (offset and rows[offset - 1]["uid"] != cursor.tail)):
            reset.append(key)
            offset = 0
        if offset < len(rows):
            reply[key] = [FragmentEvent.model_validate(x) for x in rows[offset : offset + 128]]
            more |= offset + 128 < len(rows)
    return raw, reply, reset, more
