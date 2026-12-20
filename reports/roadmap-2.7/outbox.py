"""Exercise all three streams in a temporary SQLite database, without a network server."""

import asyncio
import os
import sys
import tempfile
from pathlib import Path
from uuid import uuid4


async def measure():
    from programmes24_test import fixtures
    from programmes25_test import mark

    from workers.api import db
    from workers.api.routes_programmes import Delivery, exchange

    db._migrate_sqlite(db.SQLITE_PATH)
    item, row = fixtures()
    key = item["id"]
    data = [{**row, "id": str(uuid4()), "at": i + 1} for i in range(2000)]

    async def send(events, pos=None, runs=None):
        change = Delivery.model_validate(
            dict(
                v24=True,
                v26=True,
                v27=True,
                item={**item, "history": runs or []},
                cursors={} if runs else {key: dict(h=2000, s=0, run=data[-1]["id"], step=None)},
                positions={key: pos} if pos else {},
                fragments=events,
            )
        )
        answer = await exchange("synthetic-27", change)
        assert not answer.conflict
        return len(change.model_dump_json().encode()), answer

    await send([], runs=data)
    item["revision"] = 1
    cursor = None
    ids = []
    for start in range(0, 65536, 512):
        batch = []
        for i in range(start, start + 512):
            e = mark(item, 0)
            # Older readers can follow the old events. Every other group contains
            # a 2.7 entry and its dependent event, then resumes the shared stream.
            e.update(at=100000 + i, kind="flow" if i % 7 == 0 else "move", parents=ids[-1:] if i % 4 else [])
            if i % 8 == 2:
                e.update(kind="flowStart", guide=5, anchor=0, returnTo=dict(mode="part", first=0, last=1, hand="both"))
            ids.append(e["uid"])
            batch.append(e)
        if start == 0:
            n, first = await send(batch[:1])
            assert n <= 4096
            print("2000 results + one event", n, "bytes", flush=True)
        if start == 32768:
            await send(batch, cursor)
        _, response = await send(batch, cursor)
        assert [e.uid for e in response.fragments[key]] == ids[-512:]
        cursor = dict(offset=len(ids), tail=ids[-1])
        if len(ids) % 16384 == 0:
            print(len(ids), "confirmed", flush=True)
    cursor = None
    received = []
    while True:
        _, response = await send([], cursor)
        received.extend(e.uid for e in response.fragments[key])
        cursor = dict(offset=len(received), tail=received[-1])
        if not response.more:
            break
    assert received == ids
    print("SQLite · 65536 events, service cursor, retry and second client in order OK")


if __name__ == "__main__":
    repo = Path(__file__).resolve().parents[2]
    sys.path[:0] = [str(repo), str(repo / "tests")]
    with tempfile.TemporaryDirectory(prefix="piano-outbox-27-") as tmp:
        os.environ.update(APP_ENV="test", DATABASE_URL="sqlite:///" + str(Path(tmp) / "events.db"))
        asyncio.run(measure())
