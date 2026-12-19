"""Offline contracts for the Astra experiments. All transport here is fake."""

import base64
import json
from collections import Counter
from threading import Barrier

import pytest

from tools.astra_lab import client, protocol
from tools.astra_lab.five import __main__ as cli
from tools.astra_lab.five import audio, hybrid, listening, measure, multipass, plots, workshop
from tools.astra_lab.five.score import STUDIES, study


def response(reply):
    return 200, {
        "status": "completed",
        "output": [{"type": "message", "content": [{"type": "output_text", "text": json.dumps(reply)}]}],
        "usage": {"input_tokens": 37, "output_tokens": 43},
    }


def test_caps_and_offline_default(monkeypatch, tmp_path, capsys):
    def forbidden(*_):
        pytest.fail("Unexpected online access")

    monkeypatch.setattr(client, "ROOT", tmp_path)
    monkeypatch.setattr(client, "keychain", forbidden)
    monkeypatch.setattr(client, "post", forbidden)
    assert cli.CAP == 50_000_000 and client.CAP == 5_000_000
    cli.run("arrange")
    assert capsys.readouterr().out.startswith("Offline five1/arrange/0")
    assert not list(tmp_path.iterdir())
    with pytest.raises(SystemExit, match="ledger"):
        cli.run("arrange", True)


def test_batch_locks_precharges_and_caches(tmp_path, monkeypatch):
    jobs = [(f"new/{i}", workshop.arranger(i), workshop.read_arrangement) for i in range(3)]
    ledger = tmp_path / "pilot.json"
    charge = sum(protocol.ceiling(j[1]) for j in jobs)
    ledger.write_text(json.dumps({"v1/old": {"status": "ok", "reserved": 321}}))
    barrier = Barrier(3)
    sent = []

    def send(secret, payload):
        sent.append(len(payload["input"]))
        rows = json.loads(ledger.read_text())
        assert sum(v["reserved"] for v in rows.values()) == charge + 321
        assert all(rows[k]["status"] == "unknown" for k, *_ in jobs)
        assert client._batch(secret, tmp_path, jobs, cli.CAP)["new/0"]["status"] == "busy"
        barrier.wait(timeout=10)
        return response({"notes": [[67, 0, 3, 1, 90]]})

    monkeypatch.setattr(client, "post", send)
    rows = client._batch(b"never-persist", tmp_path, jobs, charge + 321)
    assert all(r["status"] == "ok" and r["reserved"] == 2460 for r in rows.values())
    assert "never-persist" not in ledger.read_text()
    again = client._batch(b"never-persist", tmp_path, jobs, cli.CAP)
    assert all(r["cached"] for r in again.values()) and len(sent) == 3
    with pytest.raises(ValueError, match="duplicate"):
        client._batch(b"fake", tmp_path, [jobs[0]] * 2, cli.CAP)
    with pytest.raises(ValueError, match="size"):
        client._batch(b"fake", tmp_path, [*jobs, ("x", {}, None)], cli.CAP)


def test_uncertain_call_keeps_reservation_with_previous_cost(tmp_path, monkeypatch):
    job = workshop.arranger(0)
    reserve = protocol.ceiling(job)
    (tmp_path / "pilot.json").write_text(json.dumps({"v1/old": {"reserved": 500, "status": "ok"}}))
    sent = []

    def timeout(*_):
        sent.append(1)
        raise TimeoutError

    monkeypatch.setattr(client, "post", timeout)
    jobs = [(name, job, workshop.read_arrangement) for name in ("a", "b")]
    for _ in range(2):
        receipt = client._batch(b"fake", tmp_path, jobs, 500 + reserve)
        assert receipt["a"]["status"] == "unknown" and receipt["a"]["reserved"] == reserve
        assert receipt["b"]["status"] == "budget"
    assert sent == [1]


def test_excess_usage_stops_future_batches(tmp_path, monkeypatch):
    def send(*_):
        return 200, {"usage": {"input_tokens": 10**6, "output_tokens": 1}}

    monkeypatch.setattr(client, "post", send)

    def submit(k):
        return client._submit(b"fake", workshop.arranger(1), tmp_path, k, workshop.read_arrangement, cli.CAP)

    assert submit("a")["status"] == "check_pricing"
    assert submit("b")["status"] == "budget"


def test_synthetic_scores_and_audio_align():
    assert len(STUDIES) == 12 and len(study(12).lead()) == 53
    assert Counter(s.style for s in STUDIES) == dict(piano=3, band=3, voice=3, dense=3)
    assert sum(len(s.lead()) for s in STUDIES) == 158
    assert Counter(n[3] for i in range(12) for n in audio.parts(i)) == dict(lead=158, bass=72, pad=96)
    for i, s in enumerate(STUDIES):
        assert listening.length(audio.mix(i)) == s.duration
        assert audio.mix(i) == audio.mix(i)
        assert all(0 <= t < t + d <= s.duration for p, t, d, h in audio.parts(i))
        assert [n[:2] for n in audio.parts(i) if n[-1] == "lead"] == [[p, s.ms(t)] for p, t, d in s.lead()]
        assert sum(len(bar) for bar in s.melody) > 0
    for bad in [-1, 13, "song.wav", False]:
        with pytest.raises(ValueError):
            study(bad)


def test_sheet_is_supplied_only_to_arranger(monkeypatch):
    monkeypatch.setattr(plots, "graph", lambda i, transfer=False: b"long" if transfer else b"diagram")
    score = workshop.arranger(0)["input"][0]["content"]
    assert len(score) == 1 and json.dumps(study(0).lead(), separators=(",", ":")) in score[0]["text"]
    for mode, types in (
        ("solo", ["input_audio"]),
        ("vision", ["input_audio", "input_image"]),
        ("chart", ["input_image"]),
        ("plain", ["input_audio"]),
        ("transfer", ["input_audio", "input_image"]),
    ):
        index = 12 if mode == "transfer" else 0
        _, _, payload, _ = listening.recognition(mode, index)
        assert payload["store"] is False
        media = payload["input"][0]["content"]
        assert [m["type"] for m in media[1:]] == types
        assert "Melody [" not in media[0]["text"] and "Chord symbols" not in media[0]["text"]
        if "input_image" in types:
            assert base64.b64decode(media[-1]["image_url"].split(",")[1]) == (b"long" if index else b"diagram")
        if mode in ("solo", "vision", "plain"):
            assert base64.b64decode(media[1]["audio_url"].split(",")[1]) == audio.mix(0)
    with pytest.raises(ValueError):
        listening.recognition("url", 0)


def test_ceiling_counts_every_medium(monkeypatch):
    monkeypatch.setattr(plots, "graph", lambda *a, **kw: b"image")
    request = listening.recognition("vision", 0)[2]
    charge = protocol.ceiling(request)
    media = request["input"][0]["content"]
    media.pop()
    assert charge - protocol.ceiling(request) == 20 * 4096
    before = protocol.ceiling(request)
    media.pop()
    assert before - protocol.ceiling(request) >= 20 * 1200
    media.append({"type": "remote_file"})
    with pytest.raises(ValueError):
        protocol.ceiling(request)


def test_independent_stems_and_repeated_notes(monkeypatch):
    monkeypatch.setattr(
        listening, "separated", lambda i: [audio.encode(audio.tracks(i)[name]) for name in listening.ROLES]
    )
    assert listening.length(listening.audio_strip(5)) == 36000
    assert listening.audio_strip(5) == listening.audio_strip(5, True)
    first = next(listening.single_tracks())
    assert [name for name, *_ in first] == list(listening.SEPARATE)
    a, b, c = [60, 12, 99, "lead"], [60, 50, 60, "lead"], [60, 51, 86, "pad"]
    assert listening.merge_tracks([[a, b], [c]]) == [a, b]
    assert listening.merge_tracks([[], [a], [c]]) == [a]


def test_multipass_has_no_ground_truth():
    pulse = dict(bpm=88, beats=3, tonic=9, minor=1, downbeat_ms=20)
    assert multipass.clock(pulse) == {"result": pulse}
    assert multipass.harmony(900, {"chords": [[0, 0, 0], [360, 4, 1]]})["result"][-1] == [360, 4, 1]
    prior = multipass.prior("tune", {"result": [[69, 240, 300, "lead"]]}, 1000)
    assert prior == [[69, 240, 300, 0]]
    contents = multipass.task("ear_arrange", 0, {"tune": prior})[2]["input"][0]["content"]
    assert len(contents) == 1 and "[69,240,300,0]" in contents[0]["text"]
    assert "72,0,4" not in contents[0]["text"]
    for call in [
        lambda: multipass.clock(dict(pulse, bpm=0)),
        lambda: multipass.harmony(800, {"chords": [[150, 1, 0], [40, 1, 0]]}),
        lambda: multipass.role_events(800, "lower", {"events": prior}),
        lambda: multipass.heard(800, {"notes": [[65, 810, 20, 1, 66]]}),
        lambda: workshop.read_arrangement({"notes": [[60, 0, 4, True, 70]]}),
        lambda: workshop.read_arrangement({"notes": []}),
        lambda: listening.read_events(800, {"events": [[60, 0, 0, 0]]}),
        lambda: listening.read_events(800, {"events": [[60, 0, 30, 3]]}),
    ]:
        with pytest.raises(ValueError):
            call()


def test_local_control_is_bound_to_fixed_input():
    rows = hybrid.local()
    assert [r["i"] for r in rows] == list(range(12))
    batches = list(hybrid.versions("local_arrange", rows))
    assert len(batches) == 4 and all(len(batch) == 3 for batch in batches)
    text = batches[0][0][2]["input"][0]["content"][0]["text"]
    assert text.endswith(json.dumps({k: rows[0][k] for k in ("tempo", "events", "chords")}, separators=(",", ":")))
    assert study(0).title not in text


def test_match_is_one_to_one_and_includes_failed_outputs():
    reference = [[60, 30, 50, "lead"], [45, 90, 500, "bass"]]
    got = [[60, 130, 50, "lead"], [60, 132, 50, "lead"], [57, 80, 500, "bass"]]
    row = measure.match(reference, got)
    assert row["hits"] == row["lead"] == 1 and row["octave"] == 1 and row["f1"] == 0.4
    assert measure.match(reference, got, 50)["hits"] == 0
    failed = measure.match(reference, [])
    assert not failed["f1"] and failed["onset_ms"] is None
    assert measure.pool([row, failed])["f1"] == round(2 / 7, 5)


def test_octave_preview_never_filters_the_original_or_uses_reference_to_decide():
    events = [[40, 10, 300, "bass"], [52, 70, 160, "pad"], [52, 71, 160, "pad"], [52, 10, 100, "lead"]]
    assert measure.octave_candidates(events) == [1]
    sources = {"vision": events, "chart": []}
    raw = measure.review(events, sources)
    assert raw["vision"]["indices"] == measure.review([], sources)["vision"]["indices"]
    assert raw["vision"]["preview"]["hits"] == 3 and len(sources["vision"]) == 4


def test_unison_sensitivity_keeps_repeats_and_counts_only_one_key_per_instant():
    assert sum(len(measure.keypresses(audio.parts(i))) for i in range(12)) == 323
    lines = [[60, 100, 150, "pad"], [60, 100, 152, "bass"], [60, 280, 130, "pad"]]
    assert measure.keypresses(lines) == lines[1:]


def test_longer_control_has_the_same_prompt_and_no_audio(monkeypatch):
    monkeypatch.setattr(plots, "graph", lambda i, transfer: b"test" if transfer else b"short")
    long, chart = [listening.recognition(mode, 13)[2]["input"][0]["content"] for mode in ("transfer", "transfer_chart")]
    assert long[::2] == chart
    assert [x["type"] for x in chart] == ["input_text", "input_image"]
    assert long[1]["type"] == "input_audio"


def test_frozen_long_baseline_counts_every_piece():
    from tools.astra_lab.five.summary import transfer

    run = transfer({})
    assert len(run["cases"]) == 24 and run["cases"][0]["i"] == 12
    assert run["aggregate"]["local"]["100"]["hits"] == 1025
    assert run["aggregate"]["vision"]["100"]["reference"] == 1092
    assert run["chart_pairs"]["100"]["local"] == 24


def test_no_unstructured_replies_in_reports(tmp_path):
    from tools.astra_lab.five.export import build, validate_records

    validate_records({"k": {"status": "ok", "reserved": 1, "result": [[60, 1, 2, "lead"]]}})
    for changed in [{"result": ["arbitrary text"]}, {"note": "text"}, {"input": "bad"}, {"result": [{"paths": 1}]}]:
        with pytest.raises(ValueError):
            validate_records({"k": {**{"status": "ok", "result": []}, **changed}})
    source = tmp_path / "bad.json"
    source.write_text('{"observations":{}}')
    with pytest.raises(ValueError, match="Incomplete"):
        build(tmp_path / "partial", source)
    assert not (tmp_path / "partial/results.json").exists()
