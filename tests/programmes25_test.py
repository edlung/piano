"""The two offline queues use the same programme transaction as period closure."""

from job_support import TempDatabase
from programmes24_test import fixtures, uid
from project_api_v3_test import close_client, isolated_client

from workers.api.auth import create_access_token


def mark(item, index):
    ref = item["refs"][0]
    return dict(
        uid=uid(),
        ref={k: ref[k] for k in ("docId", "edition", "tempo", "reading")},
        at=index + 1,
        day="2026-12-21",
        kind="win",
        first=index,
        last=index,
        hand="both",
        tempo=60,
        index=index + 1,
        bridge=False,
        hold=False,
        parents=[],
        when="",
    )


def test_two_clients_retry_pages_rollback_and_no_private_data():
    item, row = fixtures()
    key = item["id"]
    with TempDatabase():
        client, saved = isolated_client()
        try:

            def send(owner="student", **args):
                token = create_access_token({"sub": owner, "username": owner})
                return client.post(
                    "/api/practice/programmes",
                    json={"v24": True, "cursors": {}, "positions": {}, **args},
                    headers={"Authorization": "Bearer " + token},
                )

            first = mark(item, 0)
            response = send(item={**item, "history": [row]}, fragments=[first])
            assert response.status_code == 200 and response.json()["fragments"][key] == [first]
            for extra in [
                dict(pitch=60),
                dict(audio="local"),
                dict(velocity=85),
                dict(day="2026-14-31"),
                dict(parents=[first["uid"]]),
            ]:
                assert send(item=item, fragments=[{**first, **extra}]).status_code == 422
            second = [mark(item, i) for i in range(1, 160)]
            assert send(item=item, fragments=second).status_code == 200
            assert send(item=item, fragments=second).status_code == 200
            assert send(item=item, fragments=[{**first, "tempo": 70}]).status_code == 409
            close = dict(token=uid(), programme=key, revision=1, runs=[row["id"]])
            assert send(close=close).status_code == 200
            old = send(positions=None).json()
            assert not old.get("fragments") and len(old["items"][0]["history"]) == 1
            page = send().json()
            assert page["more"] and len(page["fragments"][key]) == 128
            tail = page["fragments"][key][-1]["uid"]
            end = send(positions={key: dict(offset=128, tail=tail)}).json()
            assert page["fragments"][key] + end["fragments"][key] == [first, *second]
            assert not end["more"]
            drift = send(positions={key: dict(offset=128, tail=uid())}).json()
            assert drift["restarts"] == [key] and drift["fragments"] == page["fragments"]
            assert not send("second").json()["fragments"]
            assert send(fragments=[first]).status_code == 422
        finally:
            close_client(client, saved)
