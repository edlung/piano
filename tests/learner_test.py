from types import SimpleNamespace

from job_support import TempDatabase
from project_api_v3_test import close_client, isolated_client

from workers.api.auth import create_access_token
from workers.audio_analysis.ensemble import consensus


def test_private_course_merge():
    with TempDatabase():
        client, saved = isolated_client()
        try:
            url = "/api/practice/learner"

            def send(who, **fields):
                token = create_access_token({"sub": who, "username": who})
                return client.post(url, json=fields, headers={"Authorization": "Bearer " + token})

            assert client.post(url, json={}).status_code in {401, 403}
            assert send("one", style="pop", changed=2, marks={"pop-1": 100}).status_code == 200
            data = send("one", style="jazz", changed=1, marks={"pop-1": 86, "classic-2": 96}).json()
            assert data["style"] == "pop" and data["marks"] == {"pop-1": 100, "classic-2": 96}
            assert send("two").json()["marks"] == {}
            for bad in ({"marks": {"pop-9": 99}}, {"owner": "one"}, {"level": "other"}, {"minutes": 3}):
                assert send("two", **bad).status_code == 422
        finally:
            close_client(client, saved)


def test_octave_evidence_only_in_merged_dense_chord():
    def assess(pitches, single, merge=True, shift=0.0):
        notes = [
            SimpleNamespace(
                pitch=p,
                id=str(p),
                start=shift if p == 72 else 0,
                duration=1,
                velocity=75 if p == 72 else 88,
                hand="right",
            )
            for p in pitches
        ]
        info = {"primaryOnly": [str(p) for p in single], "alternateOnly": [], "suspect": []}
        track = SimpleNamespace(analysis={"tempo": 120, "comparison": info}, notes=notes)
        consensus(track, merge, SimpleNamespace)
        return info.get("filteredPrimary", [])

    chord = [60, 64, 72, 74]
    assert assess([60, 72], [72]) == []
    assert assess(chord, [72], False) == []
    assert assess(chord, []) == []
    assert assess(chord, [72], shift=0.32) == []
    assert assess(chord, [72, 64]) == []
    assert assess(chord, [72])[0]["pitch"] == 72
