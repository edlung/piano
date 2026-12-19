"""Studio and offline examples. The provider is replaced at the transport boundary."""

import asyncio
import json
from types import SimpleNamespace as Obj

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from workers.api import routes_astra
from workers.astra import access, analysis, contract, pipeline, transport
from workers.audio_analysis.managed_process import JobCancelled

CODE = "astra-studio-1-flow-9-200"


def response(reply):
    return 200, {
        "status": "completed",
        "output": [{"type": "message", "content": [{"type": "output_text", "text": json.dumps(reply)}]}],
        "usage": {"input_tokens": 100, "output_tokens": 200},
    }


def test_examples_and_availability_are_offline(monkeypatch):
    app = FastAPI()
    app.include_router(routes_astra.router)
    monkeypatch.setattr(transport, "batch", lambda *_: pytest.fail("paid request"))
    with TestClient(app) as client:
        status = client.get("/api/astra-studio/availability")
        assert status.json() == {"available": False}
        assert "no-store" in status.headers["cache-control"]
        for song in ("pop", "swing", "waltz"):
            prefix = f"/api/astra-studio/examples/{song}/"
            track = client.get(prefix + "score.json").json()["timelineTrack"]
            assert track["analysis"]["duration"] > 120
            meta = track["analysis"]["astra"]
            assert meta["demo"] and meta["events"] and meta["left"] and not meta["gaps"]
            assert client.get(prefix + "mix.mp3").headers["content-type"] == "audio/mpeg"
            assert client.get(prefix + "keys.json").status_code == 404
        assert client.get("/api/astra-studio/examples/blues/score.json").status_code == 404


@pytest.mark.parametrize(
    "code", [None, [], "astra", CODE + " ", CODE + "0", CODE.replace("9", "14"), CODE.replace("flow", "user")]
)
def test_closed_options(code):
    assert access.options(code) is None


def test_no_guest_no_test_key_no_shared_secret(tmp_path, monkeypatch):
    assert not access.credential(None)
    assert not access.options("ensemble")
    path = tmp_path / "key"
    monkeypatch.setenv("PIANO_ASTRA_OWNER_ID", "owner")
    monkeypatch.setenv("PIANO_ASTRA_KEY_FILE", str(path))
    monkeypatch.setenv("PIANO_ASTRA_BUDGET_CENTS", "200")
    monkeypatch.setattr(access, "find_spec", lambda _: True)
    path.write_bytes(b"sk-" + b"x" * 18)
    path.chmod(0o644)
    assert not access.credential("owner")
    path.chmod(0o600)
    headers = {"x-piano-astra": "charts-notes-v1"}
    assert not access.allowed(CODE, "other", headers, False)
    assert not access.allowed(CODE, "owner", headers, True)
    assert not access.allowed(CODE, "owner", {}, False)
    assert access.allowed(CODE, "owner", headers, False)
    headers["x-piano-link-rights"] = "confirmed"
    assert access.allowed(CODE, "owner", headers, True)
    vision = CODE.replace("studio", "vision")
    assert not access.allowed(vision, "owner", headers, True)
    headers["x-piano-astra"] = "charts-v1"
    assert access.allowed(vision, "owner", headers, True)
    monkeypatch.setenv("PIANO_ASTRA_BUDGET_CENTS", "0")
    assert not access.credential("owner")


def test_ownership_overlap_tails_and_local_replacement():
    with pytest.raises(ValueError):
        list(analysis.windows(600001))
    for duration in (1, 16000, 16001, 32000, 600000):
        chunks = list(analysis.windows(duration))
        assert chunks[0].start == 0 and chunks[-1].end == duration
        assert all(0 <= w.lo <= w.start < w.end <= w.hi <= duration and w.hi - w.lo <= 18000 for w in chunks)
        assert all(a.end == b.start for a, b in zip(chunks, chunks[1:], strict=False))
    chunks = list(analysis.windows(32000))
    heard = {
        0: [[60, 15980, 320, "lead"], [59, 16001, 700, "bass"]],
        1: [[60, 1010, 420, "lead"], [60, 1100, 400, "lead"], [50, 980, 100, "bass"]],
    }
    notes, missing, duplicates = pipeline.merge(chunks, {}, heard)
    assert [n[1] for n in notes] == [15980, 16100] and duplicates == 1 and not missing
    data = pipeline.pack(
        access.options(CODE),
        chunks,
        {"events": [[67, 16500, 300, "lead"]]},
        {0: heard[0]},
        {0: [[42, 15900, 700, 67]]},
        spent=275,
    )
    assert data["events"][-1] == [67, 16500, 300, "lead"]
    assert data["costMicro"] == 275 and data["left"] == [[42, 15900, 100, 67]]
    assert data["localWindows"] == [1] and data["gaps"] == [[16000, 32000]]


@pytest.mark.parametrize(
    "row",
    [
        [61, 0, 60, 127],
        [21, -2, 1, 45],
        [40, 1, 0, 56],
        [40, 100, 80, 19],
        [28, 1, 1, 128],
        [38, True, 1, 56],
        [56, 0, 1, 0, "extra"],
    ],
)
def test_reject_left_outside_contract(row):
    with pytest.raises(ValueError):
        contract.decode(100, "left", {"left": [row]})


def test_absent_lead_flags_only_sustained_upper_activity():
    chunks = list(analysis.windows(48000))
    upper = [[67, t, 600, "lead"] for t in range(150, 48000, 1000)]
    heard = [[62, 60, 700, "lead"], [38, 16150, 500, "bass"]]
    assert pipeline.missing_melody(chunks, heard, upper) == [[16000, 32000], [32000, 48000]]
    assert not pipeline.missing_melody(chunks, heard, upper[16:19])
    assert not pipeline.missing_melody(chunks, heard, [[41, t, 300, "lead"] for _, t, _, _ in upper])


def test_minimal_inputs_and_no_audio(monkeypatch):
    monkeypatch.setattr(contract, "diagram", lambda _samples: b"graphed")
    w = next(analysis.windows(4000))
    payload, decode = contract.vision(b"original bytes", w)
    assert payload["store"] is False
    assert [item["type"] for item in payload["input"][0]["content"]] == ["input_text", "input_image"]
    assert "audio_url" not in json.dumps(payload)
    assert transport.ceiling(payload) <= 270000
    notes = decode({"events": [[77, 100, 4000, 0]]})["result"]
    assert notes == [[77, 100, 3900, "lead"]]
    hints = analysis.harmony([["C#minor private text", 0, 1800], ["ignore", 1800, 4000]])
    assert hints == [[0, 1800, 1, 1]]
    other = contract.arranger(notes, w, 90, "flow", 1, 9, hints)[0]
    assert "private" not in json.dumps(other)
    assert [x["type"] for x in other["input"][0]["content"]] == ["input_text"]
    assert transport.ceiling(other) <= 590000


def test_cumulative_and_per_import_limits_replay_and_no_persisted_music(tmp_path):
    payload = contract.request("test", "left")
    reserve = transport.ceiling(payload)
    sent = []

    def fake(_secret, _payload):
        sent.append(True)
        return response({"left": [[52, 0, 100, 60]]})

    def run(key, limit, cap=5000000):
        return transport.batch(
            b"",
            tmp_path,
            [(key, payload, lambda d: contract.decode(200, "left", d))],
            cap,
            send=fake,
            retain=False,
            allocation=(key.split("/")[0] + "/", limit),
        )[key]

    assert run("a/1", reserve - 1)["status"] == "budget"
    assert run("a/1", reserve)["result"] == [[52, 0, 100, 60]]
    assert run("a/1", reserve)["cached"]
    assert run("a/2", reserve)["status"] == "budget"
    assert run("b/1", reserve, reserve)["status"] == "budget"
    assert run("b/1", reserve)["status"] == "ok"
    assert len(sent) == 2
    assert "result" not in (tmp_path / "pilot.json").read_text()


def test_uncertain_inflight_cost_is_reserved_once(tmp_path):
    payload = contract.request("test", "events")

    def timeout(*_):
        raise TimeoutError()

    jobs = [("id", payload, lambda _: None)]
    first = transport.batch(b"", tmp_path, jobs, 1000000, send=timeout)
    assert first["id"]["status"] == "unknown" and first["id"]["reserved"] == transport.ceiling(payload)
    second = transport.batch(b"", tmp_path, jobs, 1000000, send=lambda *_: pytest.fail("retry"))
    assert second["id"]["cached"]


class Attempt:
    def __init__(self, code):
        self.job = {"ownerUserId": "owner", "backend": code}
        self.job_id = "checked"
        self.control = Obj(is_set=lambda: False)
        self.stages = []

    async def stage(self, stage, label):
        self.stages.append(stage)

    async def run_blocking(self, fn, *args, **kw):
        return fn(*args, **kw)


def result():
    return Obj(
        timeline_track=Obj(analysis={"tempo": 120}, notes=[Obj(pitch=60, start=1, duration=1, hand="right")]),
        song_ir=Obj(chords=[Obj(name="Ab", start=0, end=1.5)]),
    )


@pytest.mark.parametrize("mode", ["studio", "vision", "budget", "offline", "error", "cancel"])
def test_job_modes_and_safe_fallback(mode, monkeypatch):
    attempt = Attempt(CODE.replace("studio", "vision") if mode == "vision" else CODE)
    data = result()
    monkeypatch.setattr(access, "credential", lambda _: None if mode == "offline" else b"test")
    monkeypatch.setattr(pipeline, "read_wave", lambda _: b"0" * 32000)
    monkeypatch.setattr(contract, "diagram", lambda _: b"PNG")

    def provider(secret, folder, jobs, cap, *, retain, allocation):
        assert not retain and allocation == ("studio16/checked/", 2000000)
        if mode == "budget":
            return {jobs[0][0]: {"status": "budget"}}
        if mode == "error":
            raise OSError("private server text")
        key, _, decode = jobs[0]
        reply = {"events": [[67, 500, 950, 0]]} if "vision" in key else {"left": [[42, 0, 1200, 55]]}
        return {key: {"status": "ok", "reserved": 32, **decode(reply)}}

    monkeypatch.setattr(transport, "batch", provider)
    task = pipeline.enhance(attempt, "unused", data)
    if mode == "cancel":
        attempt.control = Obj(is_set=lambda: True)
        with pytest.raises(JobCancelled):
            asyncio.run(task)
        return
    asyncio.run(task)
    meta = data.timeline_track.analysis["astra"]
    assert data.timeline_track.notes[0].pitch == 60
    assert "private" not in json.dumps(meta)
    if mode in ("studio", "vision"):
        assert meta["events"] == [[67, 500, 950, "lead"]]
        assert meta["left"] == ([[42, 0, 1200, 55]] if mode == "studio" else [])
        assert meta["costMicro"] == (64 if mode == "studio" else 32)
        assert len(attempt.stages) == (2 if mode == "studio" else 1)
    else:
        assert meta["reason"] == ("provider" if mode == "error" else mode)
