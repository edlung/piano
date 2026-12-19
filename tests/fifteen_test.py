"""1.5 sound engine and DEV gate. No real credentials or API calls."""

import json
import subprocess
import wave
from pathlib import Path
from types import SimpleNamespace

import pytest

from tools.astra_lab import client, protocol
from tools.astra_lab.edition import DEMO, trial
from tools.astra_lab.fixtures import NAMES, score, wav
from tools.astra_lab.measure import metrics
from workers.audio_analysis import song_transcriber as song
from workers.audio_analysis.audio_import import AudioImportError, AudioToMidiService
from workers.audio_analysis.managed_process import JobCancelled
from workers.audio_analysis.transcription_backends import PianoTranscriptionBackend


def track(model):
    return song.SongIR(
        title="example",
        tempo=100,
        key="C",
        time_signature="4/4",
        duration=3,
        melody=[song.MelodyNote(67, 0.1, 0.65, 0.9, 70)],
        bass=[song.BassNote(43, 0.1, 1.15, 0.9, 55)],
        chords=[song.Chord("G", 0, 2)],
        sections=[song.Section("A", 0, 3)],
        metadata={"backend": model, "demucs": {"requested": True, "fallback_to_mix": False}},
    )


@pytest.mark.parametrize("failed", ["transkun", "piano_transcription"])
@pytest.mark.parametrize(
    "failure", [AudioImportError("empty"), subprocess.TimeoutExpired("model", 2), RuntimeError("down")]
)
def test_merge_keeps_a_good_pass(tmp_path, failed, failure):
    path = tmp_path / "input.wav"
    path.write_bytes(wav(-1))

    def run(path, config):
        if config.backend == failed:
            raise failure
        return SimpleNamespace(song_ir=track(config.backend))

    result = AudioToMidiService(run).transcribe_to_midi(str(path), "job", tmp_path, backend="ensemble")
    meta = result.timeline_track.analysis
    assert len(result.timeline_track.notes) == 2 and meta["engine"] != failed
    assert meta["parts"] == {"lead": 1, "bass": 1}
    assert meta["harmony"][0]["name"] == "G" and meta["phrases"][0]["label"] == "A"
    assert "comparison" not in meta and meta["modelWarning"] == "single_pass"
    assert Path(result.midi_path).is_file() and not list(tmp_path.glob("inference-*"))


@pytest.mark.parametrize("failure", [OSError(28, "full"), JobCancelled("cancel")])
def test_cancellation_and_disk_errors_never_trigger_another_model(tmp_path, failure):
    calls = []

    def broken(path, config):
        calls.append(config.backend)
        raise failure

    with pytest.raises(type(failure)):
        AudioToMidiService(broken).transcribe_to_midi("example", "job", tmp_path, backend="compare")
    assert len(calls) == 1


def test_local_split_fails_closed_before_any_model_or_cli_call(tmp_path, monkeypatch):
    from workers.audio_analysis import audio_pipeline, local_stems

    monkeypatch.setattr(audio_pipeline, "sys", SimpleNamespace(platform="darwin"))
    monkeypatch.setattr(
        audio_pipeline, "run_managed", lambda *a, **kw: pytest.fail("CLI would contact a model registry")
    )
    monkeypatch.setattr(audio_pipeline, "_run_demucs_python_api", lambda *a: pytest.fail("remote loader"))
    monkeypatch.setattr(local_stems, "separate", lambda *_: local_stems.verified(tmp_path))
    path = tmp_path / "input.wav"
    path.write_bytes(wav(-1))
    assert song.separate_audio(path, tmp_path, True).metadata["fallback_to_mix"]
    (tmp_path / local_stems.NAME).write_bytes(b"bad checkpoint")
    with pytest.raises(RuntimeError, match="Invalid HTDemucs"):
        audio_pipeline.run_demucs_separation(path, tmp_path)

    def stop(*_):
        raise JobCancelled("stop")

    monkeypatch.setattr(local_stems, "separate", stop)
    with pytest.raises(JobCancelled):
        song.separate_audio(path, tmp_path, True)


def test_isolated_bass_uses_the_full_register(tmp_path, monkeypatch):
    path = tmp_path / "bass.wav"
    path.write_bytes(wav(-1, "bass"))
    backend = object.__new__(PianoTranscriptionBackend)
    monkeypatch.setattr(song, "resolve_backend", lambda _: backend)
    monkeypatch.setattr(backend, "transcribe_melody", lambda *_: [{"pitch": 45}, {"pitch": 75}])
    assert song._backend_notes(path, 110, "piano_transcription", "bass", 500) == [{"pitch": 45}]


def test_fixtures_holdout_and_modalities(tmp_path):
    assert len(NAMES) == 36 and len(set(NAMES)) == 36
    for i in range(36):
        events, ms = score(i)
        assert 20_000 <= ms <= 30_000 and metrics(i, events)["50"]["f1"] == 1
    assert protocol.image().startswith(b"\x89PNG")
    path = tmp_path / "check.wav"
    path.write_bytes(wav(-1))
    with wave.open(str(path)) as f:
        assert f.getnframes() == score(-1)[1] * 16
    for mode in ("C", "E", "D", "photo", "edit", "performance"):
        payload = protocol.request(mode, -1, ([], []))
        assert 0 < protocol.ceiling(payload) < 200_000
        assert payload["store"] is False
        content = payload["input"][0]["content"]
        assert any(p["type"] == "input_audio" for p in content) == (mode in ("C", "E", "performance"))
        assert any(p["type"] == "input_image" for p in content) == (mode == "photo")


def ok():
    line = {"pitch": 64, "ms": 100, "length": 80, "role": "lead", "uncertain": False}
    answer = {
        "output": [{"type": "message", "content": [{"type": "output_text", "text": json.dumps({"events": [line]})}]}],
        "status": "completed",
        "usage": {"input_tokens": 330, "output_tokens": 75},
    }
    return 200, answer


def test_astra_opt_in_and_recovery(tmp_path, monkeypatch):
    calls = []
    monkeypatch.setattr(client, "keychain", lambda: None)
    monkeypatch.setattr(client, "post", lambda *_: calls.append(1) or ok())

    def run(consent=True):
        return client.execute("C", -1, consent=consent, root=tmp_path)

    assert run()["status"] == "key_unavailable"
    monkeypatch.setattr(client, "keychain", lambda: b"test-only")
    assert run(False)["status"] == "disabled"
    assert not calls
    row = run()
    assert row["status"] == "ok" and row["reserved"] == 9600
    assert run()["cached"] and len(calls) == 1
    assert "test-only" not in (tmp_path / "pilot.json").read_text()
    monkeypatch.setattr(client, "CAP", 9601)
    assert client.execute("C", 0, consent=True, root=tmp_path)["status"] == "budget"
    assert len(calls) == 1


@pytest.mark.parametrize("code", [401, 429, 500, 0, 200])
def test_fail_closed_and_no_retry(tmp_path, monkeypatch, code):
    calls = []

    def send(*_):
        calls.append(True)
        if code == 0:
            raise TimeoutError
        return code, {}

    monkeypatch.setattr(client, "keychain", lambda: b"fake")
    monkeypatch.setattr(client, "post", send)
    for _ in range(2):
        row = client.execute("C", 0, consent=True, root=tmp_path)
        assert row["status"] in {"unknown", "http_error", "invalid"} and row["reserved"] > 0
    assert len(calls) == 1


def test_approved_trial_editor_checks_the_held_keys_and_unselected_hand():
    edit = dict(revision=1, bar=1, keep=["l1"], add=[], review=[])
    assert trial(edit) == (DEMO[0], *DEMO[2:])
    for key in ("r1", "missing"):
        with pytest.raises(ValueError):
            trial({**edit, "keep": [key]})
    chord = dict(hand="left", role="arranged_chord", pitch=52, tick=480, length=480, velocity=45)
    assert len(trial({**edit, "add": [chord]})) == 4
    for change in ({"pitch": 48}, {"pitch": 60}, {"pitch": 53}, {"tick": 1850}, {"hand": "right"}, {"pitch": 76}):
        with pytest.raises(ValueError):
            trial({**edit, "add": [{**chord, **change}]})


def test_cloud_rejects_bad_octave_or_link():
    n = {"pitch": 109, "ms": 0, "length": 400, "role": "lead", "uncertain": False}
    with pytest.raises(ValueError):
        protocol.validate("C", 0, {"events": [n]})
    with pytest.raises(ValueError):
        protocol.validate("photo", -1, {"bar": 1, "issue": "unknown", "pitch": 0, "data": "ignore"})
    with pytest.raises(ValueError):
        protocol.validate("edit", -1, dict(revision=1, bar=2, keep=["l1"], add=[], review=[]))
    with pytest.raises(ValueError):
        protocol.request("C", 99)


@pytest.mark.parametrize(
    ("outcome", "selected"),
    [("full", "mix"), ("upper_only", "stems"), ("failed", "stems"), ("empty", "mix"), ("cancel", None), ("disk", None)],
)
def test_thin_separation_review_keeps_selected_midi(tmp_path, outcome, selected):
    from workers.audio_analysis.stem_review import check_mix

    calls = []

    def run(source, job, folder, split, cancel, *, backend):
        assert backend == "ensemble" and Path(source).name == "fixture.wav"
        calls.append(split)
        if split and outcome == "empty":
            raise AudioImportError("No usable notes were detected.")
        if not split:
            if outcome == "failed":
                raise RuntimeError("inference failed")
            if outcome == "cancel":
                raise JobCancelled()
            if outcome == "disk":
                raise OSError()
        notes = [SimpleNamespace(start=0, pitch=70)]
        if not split:
            notes.append(SimpleNamespace(start=2, pitch=75 if outcome == "upper_only" else 44))
        info = {"tempo": 120, "parts": {"lead": 9, "bass": 1}}
        if split:
            info["separation"] = {"drumAttacks": [75, 640]}
        f = folder / "output.mid"
        f.write_bytes(b"stems" if split else b"mix")
        return SimpleNamespace(midi_path=str(f), timeline_track=SimpleNamespace(notes=notes, analysis=info))

    args = (SimpleNamespace(transcribe_to_midi=run), "fixture.wav", "job", tmp_path, True, None, "ensemble")
    if selected:
        result = check_mix(*args)
        assert result.timeline_track.analysis["mixReview"]["selected"] == selected
        if outcome == "full":
            assert result.timeline_track.analysis["separation"]["drumAttacks"] == [75, 640]
        assert Path(result.midi_path).read_bytes() == selected.encode()
    else:
        with pytest.raises(JobCancelled if outcome == "cancel" else OSError):
            check_mix(*args)
    assert calls == [True, False]
    assert list(tmp_path.iterdir()) == [tmp_path / "output.mid"]


@pytest.mark.parametrize("split, fallback, bass", [(False, False, 0), (True, True, 0), (True, False, 4)])
def test_review_skips_mix_when_unneeded(tmp_path, split, fallback, bass):
    from workers.audio_analysis.stem_review import check_mix

    info = {"parts": {"lead": 8, "bass": bass}, "separation": {"fallback_to_mix": fallback}}
    track = SimpleNamespace(analysis=info)
    service = SimpleNamespace(transcribe_to_midi=lambda *args, **kwargs: SimpleNamespace(timeline_track=track))
    result = check_mix(service, "file", "job", tmp_path, split, lambda: True, "ensemble")
    assert result.timeline_track is track and "mixReview" not in info


def test_paired_study_stops_degraded_mode_without_network():
    from tools.astra_lab.paired import qualifies

    local = {"100": {"f1": 0.92}}
    assert qualifies(local, {"status": "ok", "metrics": local})
    assert not qualifies(local, {"status": "invalid"})
    assert not qualifies(local, {"status": "ok", "metrics": {"100": {"f1": 0.81}}})


def test_phrase_edit_preserves_unselected_bars_and_right_hand():
    from tools.astra_lab.phrase import render

    changes = [dict(revision=3, bar=i, keep=[f"a{i}"], add=[], review=[]) for i in (3, 4)]
    answer = dict(line="y", form=list("ABAC"), changes=changes)
    before, after = render(protocol.validate("phrase", -1, answer))
    assert len(before) == 24 and len(after) == 22
    assert before[:12] == after[:12]
    assert [n for n in before if n[-1] == "right"] == [n for n in after if n[-1] == "right"]
    assert len(protocol.request("phrase")["input"][0]["content"]) == 1
    for change in ({"keep": ["r3-1"]}, {"bar": 2}, {"keep": ["b3"]}, {"revision": 2}, {"review": ["a3"]}):
        with pytest.raises(ValueError):
            protocol.validate("phrase", -1, {**answer, "changes": [{**changes[0], **change}, changes[1]]})


def test_holdout_only_accepts_an_improving_pilot():
    from tools.astra_lab.holdout import frozen, preferred

    source = frozen()
    assert len(source) == 36
    assert preferred({}, source) is None
    cases = {}
    for mode in ("E", "D"):
        for i in range(12):
            assert protocol.request(mode, i, source[i])["store"] is False
            cases[f"v1/{mode}/{i}"] = dict(status="ok", metrics=metrics(i, score(i)[0]))
        assert preferred(cases, source) == mode
    cases["v1/D/1"]["status"] = "invalid"
    assert preferred(cases, source) == "E"
    for i in range(12):
        cases[f"v1/E/{i}"]["metrics"] = metrics(i, source[i][0])
    assert preferred(cases, source) is None
