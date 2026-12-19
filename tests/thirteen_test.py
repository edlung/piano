"""Regression checks for saved lessons, release rollback and snapshot headroom."""

import sqlite3
import time
import uuid
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from tools import daily_snapshot
from workers.api import host_capacity as host
from workers.api.routes_diary import Cursor, Delivery, Ledger, Route, update
from workers.api.snapshot_budget import MIB, estimate, required_bytes


def position(now, **kwargs):
    return Cursor(
        id=str(uuid.uuid4()),
        started=now - 1000,
        changed=now,
        steps=2,
        elapsed=90,
        minutes=5,
        closed=False,
        block="phrase",
        first=4,
        last=7,
        score="8-xyz",
        **kwargs,
    )


@pytest.mark.parametrize("reverse", [False, True])
def test_no_rewind_or_double_count_and_rollback(reverse):
    now = int(time.time() * 1000)
    current = position(now)
    complete = current.model_copy(update={"closed": True, "steps": 3})
    late = current.model_copy(update={"changed": now + 9000, "elapsed": 107})
    end = Delivery(cursor=complete, route=Route(version=4, promise=current, intent="finish"))
    old = Delivery(cursor=late, route=Route(version=5))
    ledger, meta = "{}", None
    for item in ([end, old] if reverse else [old, end]) * 2:
        value, ledger, meta = update(ledger, meta, item, now)
    assert value.cursor.closed and value.cursor.steps == 3 and value.cursor.elapsed == 107
    assert value.route.promise.first == 4
    assert Ledger.model_validate_json(ledger).cursor == value.cursor
    assert not value.alternatives
    fresh = position(now - 30000)
    data = Delivery(cursor=fresh, route=Route(version=6, parent=complete.id, intent="restart"))
    value, ledger, meta = update(ledger, meta, data, now)
    value, ledger, meta = update(ledger, meta, old, now)
    assert value.cursor.id == fresh.id and not value.alternatives


def test_choice_and_explicit_replacement():
    now = int(time.time() * 1000)
    a, b = position(now), position(now + 1)
    _, ledger, meta = update("{}", None, Delivery(cursor=a), now)
    reply, ledger, meta = update(ledger, meta, Delivery(cursor=b), now)
    assert reply.cursor.id == b.id and reply.alternatives[0].cursor.id == a.id
    selection = Delivery(cursor=a, route=Route(version=2, intent="select", parent=b.id))
    reply, ledger, meta = update(ledger, meta, selection, now)
    assert reply.cursor == a and not reply.alternatives
    changed = a.model_copy(update={"first": 1, "last": 3})
    reply, ledger, meta = update(ledger, meta, Delivery(cursor=changed, route=Route(version=3, intent="replace")), now)
    assert reply.cursor.first == 1
    reply, _, _ = update(ledger, meta, Delivery(cursor=a.model_copy(update={"changed": now + 70000})), now)
    assert reply.cursor.first == 1


def test_storage_boundary_and_concurrent_uploads(tmp_path):
    pytest.importorskip("fcntl")
    db = tmp_path / "trainer/storage/piano.db"
    db.parent.mkdir(parents=True)
    with sqlite3.connect(db) as connection:
        connection.execute("CREATE TABLE audio_jobs(id,status,file_path,job_path,job_dir)")
    minimum = required_bytes(db)
    assert minimum == daily_snapshot.required_bytes(db)
    cost = estimate(8 * MIB)
    assert estimate(0, {"clipStart": 10, "clipEnd": 20}) < estimate() < estimate(0, {"runDemucs": True})
    volume = SimpleNamespace(free=minimum - 1)
    folder = tmp_path / "snapshots"
    with (
        patch.object(host, "protected_database", return_value=db),
        patch.object(host, "shared_directory", return_value=tmp_path / "locks"),
        patch.object(host.shutil, "disk_usage", return_value=volume),
    ):
        assert not host.capacity(db.parent)["snapshotReady"]
        assert daily_snapshot.run(db, folder) == "low-space"
        volume.free += 1
        assert host.capacity(db.parent)["snapshotReady"]
        volume.free += cost - 1
        with host.admission(db.parent, 8 * MIB) as one:
            assert not one
        volume.free += 1
        with host.admission(db.parent, 8 * MIB) as one:
            assert one
            with host.admission(db.parent, 8 * MIB) as two:
                assert not two
            volume.free += cost
            with host.admission(db.parent, 8 * MIB) as two:
                assert two
        assert not list((tmp_path / "locks").iterdir())
        assert daily_snapshot.run(db, folder) == "ok"
