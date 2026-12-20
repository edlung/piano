import uuid

from job_support import TempDatabase
from project_api_v3_test import close_client, isolated_client

from workers.api.auth import create_access_token


def test_programmes_merge_offline_events_across_devices_without_accepting_recordings():
    with TempDatabase():
        client, saved = isolated_client()
        try:
            url = "/api/practice/programmes"

            def send(owner, item=None):
                token = create_access_token({"sub": owner, "username": owner})
                return client.post(url, json={"item": item}, headers={"Authorization": "Bearer " + token})

            def ident():
                return str(uuid.uuid4())

            ref = dict(title="Luna", remote="a" * 32, docId=ident(), edition="v1", tempo=100, reading=True)
            ref2 = {**ref, "title": "Sol", "docId": ident(), "remote": "b" * 32}
            base = dict(id=ident(), name="Concert", refs=[ref, ref2])
            row = dict(
                ref=ref,
                status="full",
                hits=5,
                expected=6,
                accuracy=83,
                extras=0,
                rhythm=94,
                issues=[dict(bar=2, kind="miss", hand="right", mandatory=True, note=4)],
            )
            a = dict(id=ident(), at=100, rows=[row])
            b = dict(id=ident(), at=200, rows=[row])
            step = dict(attempt=ident(), id=a["id"], slot=0, bar=2, at=300, day="2026-12-31", result="win")
            assert client.post(url, json={}).status_code in (401, 403)
            assert send("A", base).json()["items"][0]["revision"] == 1
            for run in (a, b, b, a):
                assert send("A", {**base, "revision": 1, "history": [run], "steps": [step]}).status_code == 200
            p = send("A").json()["items"][0]
            assert {r["id"] for r in p["history"]} == {a["id"], b["id"]}
            assert len(p["history"]) == 2 and len(p["steps"]) == 1
            assert send("B").json()["items"] == []
            assert send("A", {**base, "refs": [ref2, ref], "revision": 1}).json()["items"][0]["revision"] == 2
            assert send("A", {**base, "revision": 1}).json()["conflict"]
            for extra in (
                {"audio": "hidden"},
                {"notes": []},
                {"owner": "A"},
                {"history": [{**a, "rows": [{**row, "hits": 0}]}]},
            ):
                assert send("B", {**base, **extra}).status_code == 422
            assert send("B").json()["items"] == []
        finally:
            close_client(client, saved)
