"""A 2.7 exchange can be resumed by a second device, including after a downgrade."""

from job_support import TempDatabase
from programmes24_test import fixtures, uid
from programmes25_test import mark
from project_api_v3_test import close_client, isolated_client

from workers.api.auth import create_access_token


def test_return_reports_dates_and_legacy_readers():
    item, run = fixtures()
    key = item["id"]
    entry = {
        **mark(item, 0),
        "kind": "flowWin",
        "guide": 5,
        "anchor": 0,
        "returnTo": dict(first=0, last=1, mode="chain", hand="both"),
    }
    gap = dict(
        hand="right",
        bar=1,
        missed=1,
        beats=None,
        first=5,
        back=2,
        streak=2,
        again=False,
        longest=1,
        longestBar=1,
        longestBeats=None,
        stable=None,
        stableBar=None,
    )
    summary = {
        **mark(item, 0),
        "uid": run["id"],
        "kind": "review",
        "at": run["at"],
        "reports": [dict(slot=0, flow=[gap])],
    }
    date = dict(run=run["id"], slot=0, bar=1, day="2026-12-22", previous=None)
    with TempDatabase():
        client, saved = isolated_client()
        try:

            def send(owner="first", **kwargs):
                token = create_access_token({"sub": owner, "username": owner})
                return client.post(
                    "/api/practice/programmes",
                    json=dict({"v24": True, "v26": True, "v27": True, "positions": {}, "cursors": {}}, **kwargs),
                    headers={"Authorization": "Bearer " + token},
                )

            first = send(item={**item, "history": [run]}, fragments=[entry, summary], bookings=[date])
            assert first.status_code == 200, first.text
            assert send(v27=False).json()["fragments"] == {}
            assert send("other").json()["items"] == []
            assert send("other").json()["fragments"] == {}
            item["revision"] = 1
            retry = send(item=item, fragments=[entry, summary], bookings=[{**date, "day": "2026-12-23"}]).json()
            assert retry["periods"][key]["bookings"][run["id"] + "/0/1"] == date["day"]
            assert retry["fragments"][key] == [entry, summary]
            update = send(item=item, bookings=[{**date, "previous": date["day"], "day": "2026-12-23"}]).json()
            assert update["periods"][key]["bookings"][run["id"] + "/0/1"] == "2026-12-23"
            assert send(positions={key: dict(offset=1, tail=entry["uid"])}).json()["fragments"][key] == [summary]
            for bad in [
                {**entry, "guide": 16},
                {**entry, "returnTo": {**entry["returnTo"], "last": 8}},
                {**summary, "reports": [dict(slot=0, flow=[{**gap, "pitch": 60}])]},
            ]:
                assert send(item=item, fragments=[{**bad, "uid": uid()}]).status_code == 422
            assert send().json()["fragments"][key] == [entry, summary]
        finally:
            close_client(client, saved)
