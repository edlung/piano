"""Offline integration for link preflight, isolated drums and consented edits."""

import json
from types import SimpleNamespace
from uuid import uuid4

import numpy as np
import pytest
import soundfile as sf
from fastapi import FastAPI
from fastapi.testclient import TestClient
from pydantic import ValidationError

from workers.api import routes_astra
from workers.astra import access, analysis, contract, phrase, transport
from workers.audio_analysis import video_info
from workers.audio_analysis.drum_guide import drum_attacks

API = "/api/astra-studio/"
CONSENT = {"X-Piano-Astra": "selected-notes-v1"}


@pytest.fixture
def web(monkeypatch):
    app = FastAPI()
    app.include_router(routes_astra.router)
    monkeypatch.setattr(transport, "batch", lambda *a, **kw: pytest.fail("unexpected request"))
    with TestClient(app) as client:
        yield client


def test_offline_examples(web):
    for name in ("pop", "swing", "waltz"):
        cases = web.get(API + "examples/" + name + "/edits.json").json()
        assert len(cases) == 5
        for row in cases:
            values = phrase.Phrase.model_validate(row["phrase"])
            payload, check = phrase.arrange(values)
            assert not payload["store"]
            assert check({"bars": row["plan"]})["result"] == row["plan"]
            with pytest.raises(ValueError):
                check({"bars": row["plan"][:-1]})
            with pytest.raises(ValidationError):
                phrase.Phrase.model_validate({**row["phrase"], "title": "private"})
            with pytest.raises(ValidationError):
                phrase.Phrase.model_validate({**row["phrase"], "bars": row["phrase"]["bars"] * 3})


def test_owner_and_fresh_permission(web, monkeypatch):
    row = web.get(API + "examples/pop/edits.json").json()[0]
    body = dict(operation=str(uuid4()), phrase=row["phrase"])
    url = API + "edit"
    assert web.post(url, json=body, headers=CONSENT).status_code == 403
    web.app.dependency_overrides[routes_astra.get_current_user_optional] = lambda: {"user_id": "owner"}
    monkeypatch.setattr(routes_astra, "credential", lambda owner: b"fixture" if owner == "owner" else None)
    assert web.post(url, json=body).status_code == 403
    assert web.post(url, json={**body, "url": "unused"}, headers=CONSENT).status_code == 422
    states = iter(["ok", "cached", "budget", "invalid"])

    def fake(_secret, _path, jobs, limit, *, retain, allocation):
        key, payload, check = jobs[0]
        assert not retain and allocation == ("score16/" + body["operation"] + "/", 500000)
        assert key == allocation[0] and body["operation"] not in str(payload)
        state = next(states)
        result = check({"bars": row["plan"]}) if state == "ok" else {}
        return {key: dict(status=state, cached=state == "cached", reserved=24000, **result)}

    monkeypatch.setattr(transport, "batch", fake)
    res = web.post(url, json=body, headers=CONSENT)
    assert "no-store" in res.headers["cache-control"]
    assert res.json() == {"plan": row["plan"], "costMicro": 24000}
    for code in (409, 409, 503):
        assert web.post(url, json=body, headers=CONSENT).status_code == code


def test_preflight_requires_rights_and_never_downloads(web, monkeypatch):
    calls = []
    video = "01234567890"

    def fake(cmd, timeout):
        assert timeout <= 35 and "--ignore-config" in cmd and "--skip-download" in cmd
        assert cmd[-1] == "https://www.youtube.com/watch?v=" + video
        calls.append(cmd)
        return SimpleNamespace(
            stdout=json.dumps(dict(id=video, title="  My\n  song ", duration=181.1, live_status="not_live"))
        )

    monkeypatch.setattr(video_info, "run_managed", fake)
    url = API + "video"
    body = {"url": "https://youtu.be/" + video + "?t=42"}
    assert web.post(url, json=body).status_code == 403
    headers = {"X-Piano-Link-Rights": "confirmed"}
    for invalid in ["https://example.org/" + video, "https://youtu.be/abc"]:
        assert web.post(url, headers=headers, json={"url": invalid}).status_code == 422
    assert not calls
    assert web.post(url, headers=headers, json=body).json() == {"title": "My song", "duration": 182}
    assert len(calls) == 1


def test_percussion_is_a_numeric_guide(tmp_path):
    code = "astra-studio-1-flow-9-200"
    assert access.options(code + "-parts").parts and not access.options(code).parts
    assert access.options(code + "-parts-other") is None
    path = tmp_path / "test.wav"
    data = np.zeros(32000)
    sf.write(path, data, 16000)
    assert drum_attacks(path) == []
    for t in (200, 250, 700, 1670):
        data[16 * t : 16 * t + 100] = 0.75
    sf.write(path, data, 16000)
    hits = drum_attacks(path)
    assert len(hits) == 3 and hits[1:] == [700, 1670]
    w = list(analysis.windows(32000))[1]
    payload, _ = contract.arranger([], w, 110, "flow", 1, 9, [], [500, w.start + 100, *range(w.end, w.end + 100)])
    prompt = payload["input"][0]["content"][0]["text"]
    assert '"accentsMs":[100]' in prompt
