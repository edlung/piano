"""Archive/continue, offline late arrivals and legacy catalogue isolation."""

from uuid import uuid4

import pytest
from fastapi import HTTPException
from job_support import TempDatabase
from project_api_v3_test import close_client, isolated_client

from workers.api.auth import create_access_token
from workers.api.routes_programmes import Delivery, stored, with_periods


def uid():
    return str(uuid4())


def fixtures():
    ref = dict(title="Luna", remote="e" * 32, docId=uid(), edition="a", tempo=100, reading=False)
    row = dict(
        ref=ref,
        status="full",
        hits=5,
        expected=6,
        accuracy=83,
        rhythm=100,
        extras=0,
        issues=[dict(bar=1, kind="miss", hand="right", note=4, mandatory=True)],
    )
    return dict(id=uid(), refs=[ref], name="Session"), dict(id=uid(), at=101, rows=[row])


def action(**kwargs):
    return Delivery.model_validate(dict(v24=True, cursors={}, **kwargs))


def hint(run):
    proof = dict(
        phase="recall",
        parent=None,
        first=0,
        last=2,
        hand="both",
        reading=False,
        tempo=100,
        target=100,
        assisted=True,
        due="2026-12-21",
    )
    return dict(attempt=uid(), at=102, day="2026-12-21", bar=1, slot=0, result="hint", id=run["id"], proof=proof)


def test_full_then_roll_over_and_retry_from_an_offline_device():
    item, row = fixtures()
    history = [{**row, "id": uid(), "at": i + 1} for i in range(2048)]
    answer, raw, extra, vault = with_periods("{}", "{}", "{}", action(item={**item, "history": history}))
    assert len(answer.items[0].history) == 128 and answer.more
    item["revision"] = 1
    more = action(item={**item, "history": [row]})
    with pytest.raises(HTTPException) as caught:
        with_periods(raw, extra, vault, more)
    assert caught.value.status_code == 409
    close = action(close=dict(token=uid(), programme=item["id"], revision=1, runs=[history[1]["id"]]))
    for _ in range(2):
        answer, raw, extra, vault = with_periods(raw, extra, vault, close)
        assert answer.periods[item["id"]].count == 1
    _, raw, extra, vault = with_periods(raw, extra, vault, more)
    event = hint(history[1])
    for _ in range(2):
        answer, raw, extra, vault = with_periods(
            raw, extra, vault, action(item={**item, "history": [history[1]], "steps": [event]})
        )
        assert answer.periods[item["id"]].steps == 1
        assert answer.items[0].steps[0].attempt == event["attempt"]
    rows = []
    assert answer.items[0].history[0].id == history[1]["id"]
    while True:
        rows.extend(r.id for r in answer.items[0].history)
        if not answer.more:
            break
        cursor = dict(h=len(rows), s=1, run=rows[-1], step=event["attempt"], archived=1, archived_steps=1)
        change = Delivery.model_validate(dict(v24=True, cursors={item["id"]: cursor}))
        answer, _, _, _ = with_periods(raw, extra, vault, change)
    assert len(rows) == len(set(rows)) == 2049 and row["id"] in rows
    legacy = stored(raw, extra, Delivery())[0]
    assert len(legacy.items[0].history) == 2048
    assert not legacy.items[0].steps


def test_capacity_steps_catalogue_and_bytes():
    item, row = fixtures()
    # Legacy steps for the count boundary so the byte cap does not mask it.
    steps = [
        dict(attempt=uid(), at=i + 1, day="2026-12-21", bar=1, slot=0, result="win", id=row["id"]) for i in range(8192)
    ]
    _, raw, meta, vault = with_periods("{}", "{}", "{}", action(item={**item, "history": [row], "steps": steps}))
    with pytest.raises(HTTPException) as err:
        with_periods(raw, meta, vault, action(item={**item, "steps": [hint(row)]}))
    assert err.value.status_code == 409
    item["refs"][0]["edition"] = "v" * 4096
    with pytest.raises(HTTPException) as err:
        with_periods("{}", "{}", "{}", action(item={**item, "history": [{**row, "id": uid()} for _ in range(1010)]}))
    assert err.value.status_code == 409
    raw = "{}"
    for i in range(101):
        request = action(item={**item, "id": uid()})
        if i == 100:
            with pytest.raises(HTTPException) as err:
                with_periods(raw, "{}", "{}", request)
            assert err.value.status_code == 409
        else:
            _, raw, _, _ = with_periods(raw, "{}", "{}", request)


def test_database_rollback_bookings_and_owner_isolation():
    item, row = fixtures()
    with TempDatabase():
        client, saved = isolated_client()
        try:

            def send(owner="anne", **args):
                token = create_access_token({"sub": owner, "username": owner})
                return client.post(
                    "/api/practice/programmes",
                    json={"v24": True, "cursors": {}, **args},
                    headers={"Authorization": "Bearer " + token},
                )

            appointment = dict(run=row["id"], slot=0, bar=1, day="2026-12-25")
            assert (
                send(item={**item, "history": [row], "steps": [hint(row)]}, bookings=[appointment]).status_code == 200
            )
            assert send(item=item, bookings=[{**appointment, "day": "2026-13-82"}]).status_code == 422
            end = dict(token=uid(), programme=item["id"], revision=1, runs=[row["id"]])
            assert send(close=end).status_code == 200
            assert send(close=end).status_code == 200
            current = send().json()
            assert current["periods"][item["id"]]["count"] == 1
            assert current["periods"][item["id"]]["bookings"][row["id"] + "/0/1"] == "2026-12-25"
            assert len(current["items"][0]["steps"]) == 1
            assert send("zoe").json()["items"] == []
            assert send("zoe", close=end).status_code == 409
            assert not send(v24=False).json()["items"][0]["history"]
            assert len(send().json()["items"][0]["history"]) == 1
        finally:
            close_client(client, saved)
