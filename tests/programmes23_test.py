"""A newer server keeps the 2.2 catalogue readable throughout rollback."""

import json
import uuid

import pytest
from fastapi import HTTPException

from workers.api.routes_programmes import Delivery, stored


def uid():
    return str(uuid.uuid4())


def test_programme_pages_retry_lost_ack_rollback_and_recovery():
    ref = dict(title="Luna", remote="e" * 32, docId=uid(), edition="v3", tempo=100, reading=True)
    row = dict(
        ref=ref,
        status="full",
        hits=5,
        expected=6,
        accuracy=83,
        extras=0,
        rhythm=95,
        issues=[dict(bar=1, kind="miss", hand="right", mandatory=True, note=4)],
    )
    runs = [dict(id=uid(), at=i + 1, rows=[row]) for i in range(260)]
    ident = uid()
    base = dict(id=ident, refs=[ref], name="Luna")

    def change(item, cursors=None):
        return Delivery.model_validate(dict(item=item, cursors=cursors))

    first, raw, side = stored("{}", "{}", change({**base, "history": runs}, {}))
    assert first.more and len(first.items[0].history) == 128

    def cursor(count, step=None):
        return {ident: dict(h=count, s=int(step is not None), run=runs[count - 1]["id"], step=step)}

    middle, _, _ = stored(raw, side, change(None, cursor(128)))
    last, _, _ = stored(raw, side, change(None, cursor(256)))
    assert middle.more and not last.more
    assert [r.id for page in [first, middle, last] for r in page.items[0].history] == [r["id"] for r in runs]
    step = dict(
        attempt=uid(),
        id=runs[-1]["id"],
        slot=0,
        bar=1,
        at=330,
        day="2026-12-20",
        result="hint",
        proof=dict(
            phase="short1",
            parent=None,
            first=0,
            last=1,
            tempo=80,
            target=100,
            hand="both",
            assisted=True,
            reading=False,
        ),
    )
    patch = {**base, "revision": 1, "steps": [step]}
    packet = change(patch, cursor(260))
    assert len(packet.model_dump_json().encode()) < 4096
    for _ in range(2):
        response, raw, side = stored(raw, side, packet)
        assert len(response.items[0].steps) == 1 and not response.items[0].history
    response, _, _ = stored(raw, side, change(None, cursor(260, step["attempt"])))
    assert not response.items[0].steps
    bad = cursor(260)
    bad[ident]["run"] = uid()
    response, _, _ = stored(raw, side, change(None, bad))
    assert response.reset == [ident] and response.more
    # Server 2.2 can write another run, without touching the 2.3 evidence.
    legacy = json.loads(raw)
    assert not legacy["items"][0]["steps"]
    extra = {**runs[0], "id": uid()}
    legacy["items"][0]["history"].insert(0, extra)
    raw = json.dumps(legacy)
    response, _, _ = stored(raw, side, change(None, cursor(260)))
    assert response.reset == [ident] and response.items[0].steps[0].proof.assisted
    assert response.items[0].history[0].id == extra["id"]
    assert not stored(raw, side, change(None))[0].items[0].steps
    with pytest.raises(HTTPException) as err:
        stored(raw, side, change({**patch, "steps": [{**step, "id": uid(), "attempt": uid()}]}, {}))
    assert err.value.status_code == 422
    with pytest.raises(ValueError):
        change({**patch, "steps": [{**step, "proof": {**step["proof"], "notes": [60, 72]}}]}, {})


def test_limits_are_checked_before_publishing_deltas():
    ref = dict(title="Luna", remote="a" * 32, docId=uid(), edition="v1", tempo=100, reading=True)
    row = dict(ref=ref, status="full", hits=6, expected=6, extras=0, accuracy=100, rhythm=None, issues=[])
    item = dict(id=uid(), name="Session", refs=[ref])
    history = [dict(id=uid(), at=i + 1, rows=[row]) for i in range(2048)]
    _, raw, side = stored("{}", "{}", Delivery.model_validate({"item": {**item, "history": history}, "cursors": {}}))
    with pytest.raises(HTTPException) as err:
        stored(
            raw,
            side,
            Delivery.model_validate(
                {"item": {**item, "revision": 1, "history": [dict(id=uid(), at=2050, rows=[row])]}, "cursors": {}}
            ),
        )
    assert err.value.status_code == 409
