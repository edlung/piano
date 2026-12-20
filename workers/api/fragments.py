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
    kind: Literal[
        "move",
        "win",
        "miss",
        "legacy",
        "carried",
        "hint",
        "book",
        "skip",
        "chain",
        "chainSkip",
        "flowSkip",
        "chainWin",
        "chainMiss",
        "flow",
        "seamUnknown",
        "seamMiss",
        "renew",
    ]
    first: Bar
    last: Bar
    hand: Literal["left", "right", "both"]
    tempo: int = Field(ge=40, le=120)
    bridge: bool
    hold: bool
    anchor: Bar | None = Field(default=None, exclude_if=lambda value: value is None)
    index: Bar
    parents: list[Identity] = Field(max_length=64)
    when: str = Field(default="", max_length=10)

    @model_validator(mode="after")
    def consistent(self) -> "FragmentEvent":
        date.fromisoformat(self.day)
        if self.when:
            date.fromisoformat(self.when)
        if bool(self.when) != (self.kind in ("book", "skip", "chainSkip", "flowSkip")):
            raise ValueError("Invalid appointment")
        if self.anchor is not None and (
            self.kind not in ("flow", "flowSkip") or not self.first <= self.anchor <= self.last
        ):
            raise ValueError("Invalid re-entry bar")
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
    v26: bool = False,
) -> tuple[str, dict[str, list[FragmentEvent]], list[str], bool]:
    # Always called inside the same owner transaction as the attached programme.
    catalogue: dict[str, list[dict]] = json.loads(raw)
    if events:
        if not target or target not in programmes:
            raise HTTPException(422, "Unknown programme")
        rows = catalogue.setdefault(target, [])
        # Keep the 2.5 stream directly readable. Every new exercise records
        # the preceding legacy offset, so both versions can append on rollback.
        extended = catalogue.setdefault(target + "/26", []) if v26 else catalogue.get(target + "/26", [])
        seen = {r["uid"]: r for r in rows}
        seen.update({r["event"]["uid"]: r["event"] for r in extended})
        for event in events:
            data = event.model_dump()
            if event.uid in seen:
                if seen[event.uid] != data:
                    raise HTTPException(409, "Fragment event collision")
                continue
            if event.kind in {
                "chain",
                "chainWin",
                "chainMiss",
                "flow",
                "flowSkip",
                "chainSkip",
                "renew",
                "seamUnknown",
                "seamMiss",
            }:
                if not v26:
                    raise HTTPException(422, "Newer programme format required")
                extended.append({"after": len(rows), "event": data})
            else:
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
        if v26 and (extra := catalogue.get(key + "/26")):
            start = 0
            merged = []
            for record in extra:
                merged.extend(rows[start : record["after"]])
                merged.append(record["event"])
                start = record["after"]
            rows = merged + rows[start:]
        cursor = cursors.get(key)
        offset = cursor.offset if cursor else 0
        if cursor and (offset > len(rows) or (offset and rows[offset - 1]["uid"] != cursor.tail)):
            reset.append(key)
            offset = 0
        limit = 1024 if v26 else 128
        if offset < len(rows):
            reply[key] = [FragmentEvent.model_validate(x) for x in rows[offset : offset + limit]]
            more |= offset + limit < len(rows)
    return raw, reply, reset, more
