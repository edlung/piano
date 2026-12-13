import time
import uuid

from job_support import TempDatabase
from project_api_v3_test import close_client, isolated_client

from workers.api.auth import create_access_token


def test_ledger_is_scoped_idempotent_and_rejects_score_material():
    with TempDatabase():
        client, saved = isolated_client()
        try:
            url = "/api/practice/diary"

            def send(owner, /, **data):
                token = create_access_token({"sub": owner, "username": owner})
                return client.post(url, json=data, headers={"Authorization": "Bearer " + token})

            now = int(time.time() * 1000)
            events = [
                dict(id=str(uuid.uuid4()), at=now - i, seconds=61, complete=True, accuracy=95, goal=15)
                for i in range(50)
            ]
            cursor = dict(
                id=str(uuid.uuid4()),
                started=now - 1000,
                changed=now,
                minutes=15,
                elapsed=75,
                block="course",
                steps=2,
                closed=False,
                index=3,
            )
            assert client.post(url, json={}).status_code in {401, 403}
            assert send("A", events=events[:30], cursor=cursor, zone="Europe/Oslo").status_code == 200
            second = send("A", events=events[10:], cursor={**cursor, "steps": 1, "changed": now - 50}).json()
            assert len(second["events"]) == 50 and second["cursor"]["steps"] == 2
            assert second["zone"] == "Europe/Oslo"
            assert send("B").json()["events"] == []
            assert send("B").json()["cursor"] is None
            assert send("A", events=events).json() == second
            for invalid in (
                {"owner": "A"},
                {"events": [{**events[0], "title": "private.wav"}]},
                {"cursor": {**cursor, "score": "private.mid"}},
                {"cursor": {**cursor, "first": 3}},
                {"events": [{**events[0], "id": "/local/path"}]},
                {"zone": "invalid/zone"},
                {"events": [{**events[0], "at": now + 600000}]},
            ):
                assert send("B", **invalid).status_code == 422
        finally:
            close_client(client, saved)
