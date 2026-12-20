"""Measure programme delivery in memory, using only generated events and no database."""

from uuid import UUID

from fastapi import HTTPException

from workers.api.routes_programmes import Delivery, stored


def uid(n):
    return str(UUID(int=n))


ref = dict(title="Luna", remote="e" * 32, docId=uid(5000), edition="v3", tempo=100, reading=False)
row = dict(ref=ref, status="full", hits=6, expected=6, accuracy=100, extras=0, rhythm=100, issues=[])
base = dict(id=uid(5001), refs=[ref], name="Luna")
history = [dict(id=uid(i), at=i, rows=[row]) for i in range(1, 2050)]


def change(start, end):
    cursors = {}
    if start:
        cursors[base["id"]] = dict(h=start, s=0, run=history[start - 1]["id"], step=None)
    data = {**base, "history": history[start:end], "revision": int(bool(start))}
    return Delivery.model_validate(dict(item=data, cursors=cursors))


raw, side = "{}", "{}"
for start, end in ((0, 2000), (2000, 2001), (2001, 2048), (2048, 2049)):
    request = change(start, end)
    try:
        page, raw, side = stored(raw, side, request)
    except HTTPException as e:
        if e.status_code != 409:
            raise
        print(end, e.status_code, e.detail)
        continue
    print(
        end,
        "request",
        len(request.model_dump_json().encode()),
        "catalogue",
        len(raw.encode()),
        "rows in reply",
        len(page.items[0].history),
    )
page, _, _ = stored(raw, side, Delivery.model_validate({"item": None}))
print("Still readable", len(page.items[0].history))
