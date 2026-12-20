"""A mixed-version pair of cursors can replay the same ordered queue."""

import pytest
from fastapi import HTTPException
from job_support import TempDatabase
from programmes24_test import fixtures
from programmes25_test import mark
from pydantic import ValidationError

from workers.api.fragments import FragmentCursor, FragmentEvent, sync_fragments


def test_extension_order_and_interrupted_batch():
    item, _ = fixtures()
    key = item["id"]
    a, b, c = (mark(item, n) for n in range(3))
    b.update(kind="flow", anchor=1, parents=[a["uid"]])
    c.update(parents=[b["uid"]])

    def step(raw, events, new=True, cursor=None):
        data = [FragmentEvent.model_validate(e) for e in events]
        return sync_fragments(raw, {key}, key, data, {key: cursor} if cursor else {}, new)

    raw, _, _, _ = step("{}", [a, b])
    old, reply, _, _ = step(raw, [c], False)
    assert [e.uid for e in reply[key]] == [a["uid"], c["uid"]]
    updated, reply, _, _ = step(old, [a, b, c])
    assert updated == old and [e.model_dump() for e in reply[key]] == [a, b, c]
    cursor = FragmentCursor(offset=2, tail=c["uid"])
    assert step(old, [], True, cursor)[2] == [key]
    with pytest.raises(ValidationError):
        step(old, [dict(b, anchor=2)])
    with pytest.raises(HTTPException):
        step(old, [dict(b, tempo=80)])


def test_sqlite_long_queue_and_rollback():
    import asyncio

    from workers.api.routes_programmes import Delivery, exchange

    item, _ = fixtures()
    key = item["id"]
    rows = [mark(item, i) for i in range(1100)]
    rows[512].update(kind="chain", parents=[rows[511]["uid"]])

    def send(batch, **positions):
        data = Delivery.model_validate(
            dict(v24=True, v26=True, cursors={}, item=item, positions=positions, fragments=batch)
        )
        return asyncio.run(exchange("local", data))

    with TempDatabase():
        for offset in (0, 512, 512, 1024):
            send(rows[offset : offset + 512])
        start = send([])
        assert start.more and len(start.fragments[key]) == 1024
        end = send([], **{key: dict(offset=1024, tail=rows[1023]["uid"])})
        assert not end.more
        assert [e.model_dump() for e in start.fragments[key] + end.fragments[key]] == rows
