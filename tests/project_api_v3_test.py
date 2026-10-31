"""Canonical v3 project documents through the real project API (SOL-C07/M4).

POST/PUT/GET over HTTP with an authenticated owner must round-trip the whole
v3 document; the actual frontend ``restoreProjectState`` must then recover
the edited base arrangement, identity, revision and base harmony.  The
scenario is shared with the PostgreSQL integration test.
"""

import copy
import json
import os
import subprocess
import unittest
from pathlib import Path

from fastapi.testclient import TestClient
from job_support import TempDatabase

from workers.api import job_dispatch, rate_limit
from workers.api.auth import create_access_token

REPO = Path(__file__).resolve().parent.parent

# Edited base pitch 95 viewed at +2 transposition is clamped to 96 in the
# view; only the stored base can recover 95 (un-transposing 96 gives 94).
CANONICAL_V3 = {
    "version": 3,
    "documentId": "3d3249fe-eafb-4d03-8e85-571d04c96ab9",
    "revision": 7,
    "savedAt": "2026-10-11T10:00:00.000Z",
    "provenance": {"sourceType": "midi", "sourceUnavailable": False, "createdAt": "2026-10-11T09:00:00.000Z"},
    "song": {
        "title": "Canonical v3",
        "sourceType": "midi",
        "timeSignature": {"numerator": 6, "denominator": 8},
        "tempoEvents": [{"beat": 0, "bpm": 90}, {"beat": 12, "bpm": 120}],
        "notes": [{"id": "source1", "pitch": 93, "startBeat": 0, "durationBeats": 1}],
        "tracks": [{"id": "t1", "name": "Piano", "role": "melody", "notes": [{"id": "source1", "pitch": 93}]}],
    },
    "baseArrangement": {
        "rightHand": [{"id": "edit1", "pitch": 95, "startBeat": 0, "durationBeats": 1, "source": "manual"}],
        "leftHand": [],
        "practiceChunks": [],
        "summary": {"transposeSemitones": 0},
    },
    "arrangement": {
        "rightHand": [{"id": "edit1", "pitch": 96, "startBeat": 0, "durationBeats": 1, "source": "manual"}],
        "leftHand": [],
        "practiceChunks": [],
        "options": {"transposeSemitones": 2},
        "summary": {"transposeSemitones": 2},
    },
    "baseHarmony": {"key": {"tonic": "C", "mode": "major"}, "chords": [{"root": "C", "quality": "maj"}]},
    "harmony": {"key": {"tonic": "D", "mode": "major"}, "chords": [{"root": "D", "quality": "maj"}]},
    "progress": {"version": 1, "chunks": {}},
    "audioJob": None,
}

V3_FIELDS = (
    "version",
    "documentId",
    "revision",
    "provenance",
    "song",
    "arrangement",
    "baseArrangement",
    "harmony",
    "baseHarmony",
)


def frontend_restore(document: dict) -> dict:
    """Restore with the real apps/web/src/project-store.js (Node)."""
    script = (
        f"import {{ restoreProjectState }} from {json.dumps((REPO / 'apps/web/src/project-store.js').as_uri())};\n"
        "let raw = ''; process.stdin.on('data', (c) => (raw += c));\n"
        "process.stdin.on('end', () => { const r = restoreProjectState(JSON.parse(raw));\n"
        "  console.log(JSON.stringify({ basePitch: r.baseArrangement.rightHand[0].pitch,\n"
        "    viewPitch: r.arrangement.rightHand[0].pitch, documentId: r.documentId, revision: r.revision,\n"
        "    baseRoot: r.baseHarmony.chords[0].root, sourceUnavailable: r.song.sourceUnavailable,\n"
        "    sourceNotes: r.song.notes.length }));\n});\n"
    )
    out = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        input=json.dumps(document),
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(out.stdout)


def run_v3_roundtrip(case: unittest.TestCase, client: TestClient) -> None:
    owner = {"Authorization": f"Bearer {create_access_token({'sub': 'owner', 'username': 'owner'})}"}
    other = {"Authorization": f"Bearer {create_access_token({'sub': 'other', 'username': 'other'})}"}
    document = copy.deepcopy(CANONICAL_V3)

    created = client.post("/api/projects", json=document, headers=owner)
    case.assertEqual(created.status_code, 200, created.text)
    project_id = created.json()["id"]
    loaded = client.get(f"/api/projects/{project_id}", headers=owner).json()
    for field in V3_FIELDS:
        case.assertEqual(loaded[field], document[field], f"POST/GET lost {field}")
    restored = frontend_restore(loaded)
    case.assertEqual(
        restored,
        {
            "basePitch": 95,
            "viewPitch": 96,
            "documentId": document["documentId"],
            "revision": 7,
            "baseRoot": "C",
            "sourceUnavailable": False,
            "sourceNotes": 1,
        },
    )

    # Owner saves the next revision with a further edit.
    document["revision"] = 8
    document["baseArrangement"]["rightHand"][0]["pitch"] = 94
    updated = client.put(f"/api/projects/{project_id}", json=document, headers=owner)
    case.assertEqual(updated.status_code, 200, updated.text)
    loaded = client.get(f"/api/projects/{project_id}", headers=owner).json()
    for field in V3_FIELDS:
        case.assertEqual(loaded[field], document[field], f"PUT/GET lost {field}")
    case.assertEqual(frontend_restore(loaded)["revision"], 8)
    case.assertEqual(frontend_restore(loaded)["basePitch"], 94)

    # Stale revision, foreign document identity and other owners are refused.
    stale = client.put(f"/api/projects/{project_id}", json=document, headers=owner)
    case.assertEqual(stale.status_code, 409, "same revision again is a stale write")
    foreign = copy.deepcopy(document)
    foreign.update(revision=9, documentId="another-document")
    case.assertEqual(client.put(f"/api/projects/{project_id}", json=foreign, headers=owner).status_code, 409)
    hijack = copy.deepcopy(document)
    hijack["revision"] = 99
    case.assertEqual(client.put(f"/api/projects/{project_id}", json=hijack, headers=other).status_code, 404)
    case.assertEqual(client.get(f"/api/projects/{project_id}", headers=other).status_code, 404)
    case.assertEqual(client.get(f"/api/projects/{project_id}", headers=owner).json()["revision"], 8)

    # GET echoes the server-assigned id; such a body saves back (clean Opus
    # F10).  The URL id stays authoritative; a body id is never stored.
    echoed = client.get(f"/api/projects/{project_id}", headers=owner).json()
    case.assertEqual(echoed["id"], project_id)
    echoed["revision"] = 9
    case.assertEqual(client.put(f"/api/projects/{project_id}", json=echoed, headers=owner).status_code, 200)
    mismatched = dict(echoed, revision=10, id="some-other-project")
    case.assertEqual(client.put(f"/api/projects/{project_id}", json=mismatched, headers=owner).status_code, 200)
    reloaded = client.get(f"/api/projects/{project_id}", headers=owner).json()
    case.assertEqual((reloaded["id"], reloaded["revision"]), (project_id, 10))
    case.assertEqual(client.get("/api/projects/some-other-project", headers=owner).status_code, 404)

    # The v3 contract is explicit: no silent drops, no silent extras.
    missing = copy.deepcopy(document)
    del missing["documentId"]
    case.assertEqual(client.post("/api/projects", json=missing, headers=owner).status_code, 422)
    no_source = copy.deepcopy(document)
    del no_source["song"]["notes"]
    case.assertEqual(client.post("/api/projects", json=no_source, headers=owner).status_code, 422)
    extra = copy.deepcopy(document)
    extra["unknownAuthoritativeField"] = {"x": 1}
    case.assertEqual(client.post("/api/projects", json=extra, headers=owner).status_code, 422)
    case.assertEqual(client.post("/api/projects", json={"version": 4}, headers=owner).status_code, 422)

    # Legacy v2 snapshots remain accepted.
    legacy = {"version": 2, "song": {"title": "Legacy"}, "arrangement": {"rightHand": [], "leftHand": []}}
    legacy_created = client.post("/api/projects", json=legacy, headers=owner)
    case.assertEqual(legacy_created.status_code, 200, legacy_created.text)
    legacy_loaded = client.get(f"/api/projects/{legacy_created.json()['id']}", headers=owner).json()
    case.assertEqual(legacy_loaded["song"]["title"], "Legacy")
    # A legacy project may be upgraded in place to a v3 document.
    upgraded = copy.deepcopy(CANONICAL_V3)
    upgraded["revision"] = 1
    case.assertEqual(
        client.put(f"/api/projects/{legacy_created.json()['id']}", json=upgraded, headers=owner).status_code, 200
    )


def isolated_client() -> tuple[TestClient, tuple]:
    saved = (job_dispatch.CELERY_ENABLED, rate_limit.RATE_LIMIT_ENABLED)
    job_dispatch.CELERY_ENABLED = False
    rate_limit.RATE_LIMIT_ENABLED = False
    from workers.api.main import app

    return TestClient(app).__enter__(), saved


def close_client(client: TestClient, saved: tuple) -> None:
    client.__exit__(None, None, None)
    job_dispatch.CELERY_ENABLED, rate_limit.RATE_LIMIT_ENABLED = saved


@unittest.skipIf(os.environ.get("PIANO_SKIP_NODE") == "1", "node unavailable")
class ProjectApiV3SqliteTest(unittest.TestCase):
    def test_canonical_document_roundtrip(self):
        with TempDatabase():
            client, saved = isolated_client()
            try:
                run_v3_roundtrip(self, client)
            finally:
                close_client(client, saved)


if __name__ == "__main__":
    unittest.main()
