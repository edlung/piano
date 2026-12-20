from types import SimpleNamespace

import mido
import numpy as np
import pytest

from workers.api.host_metrics import memory
from workers.audio_analysis.audio_import import AudioToMidiService, TimelineMidiNote
from workers.audio_analysis.ensemble import apply_tempo, consensus, infer_tempo, silent_tail, write_timeline
from workers.audio_analysis.performance_analysis import compare
from workers.audio_analysis.song_transcriber import separate_audio


def note(key, beat, volume=92):
    return TimelineMidiNote(f"{key}at{beat}", key, beat, 0.9, volume, "right")


def test_recurring_partials_require_a_repeated_same_attack_in_a_confirmed_chord():
    def run(*, repeat=True, witness=True, shift=0.0, volume=76, duration=0.7, merge=True):
        rows = []
        ids = []
        for at in [0, 4] if repeat else [0]:
            top = note(76, at + shift, volume)
            top.duration = duration
            ids.append(top.id)
            rows.extend([note(64, at, 78), top])
            if witness:
                rows.append(note(55, at))
        info = {"primaryOnly": ids, "alternateOnly": [], "suspect": []}
        track = SimpleNamespace(id="p", analysis={"tempo": 120, "comparison": info}, notes=rows)
        consensus(track, merge, TimelineMidiNote)
        return info.get("filteredPrimary", [])

    assert [n["pitch"] for n in run()] == [76, 76]
    for kwargs in (
        dict(witness=False),
        dict(shift=0.2),
        dict(repeat=False),
        dict(volume=95),
        dict(duration=3),
        dict(merge=False),
    ):
        assert not run(**kwargs)


def test_wide_and_upper_witnesses_keep_bare_octaves_and_independent_voices():
    def filtered(witness, velocity=83, length=0.25):
        rows, ids = [], []
        for at in [0, 4]:
            upper = note(76, at, 75)
            ids.append(upper.id)
            other = note(witness, at, velocity)
            other.duration = length
            rows.extend([note(64, at, 70), upper, other])
        info = {"primaryOnly": ids, "alternateOnly": [], "suspect": []}
        track = SimpleNamespace(id="p", analysis={"tempo": 120, "comparison": info}, notes=rows)
        consensus(track, True, TimelineMidiNote)
        return [n["pitch"] for n in info.get("filteredPrimary", [])]

    assert filtered(46) == filtered(79) == [76, 76]
    assert not filtered(52) and not filtered(79, 70) and not filtered(79, length=1.1)


def test_primary_only_is_reviewable_and_merge_rejects_an_overlapping_same_key():
    original = [note(60, 0), note(72, 0.03, 42), note(67, 1)]
    track = SimpleNamespace(id="take", notes=original, analysis={"tempo": 120})
    second = SimpleNamespace(
        notes=[note(60, 0), note(60, 0.4), note(67, 1), note(58, 3), note(55, 4, 15)],
        analysis={"tempo": 120},
    )
    info = track.analysis["comparison"] = compare(track, second)
    consensus(track, False, TimelineMidiNote)
    assert track.notes == original
    risk = track.analysis["errorRisk"]
    assert risk[original[1].id] > risk[original[0].id]
    consensus(track, True, TimelineMidiNote)
    assert [n.pitch for n in track.notes] == [60, 67, 58]
    assert info["merged"] == {"removed": 1, "added": 1}
    assert info["filteredPrimary"] == [
        dict(id="72at0.03", pitch=72, start=0.03, duration=0.9, velocity=42, hand="right")
    ]
    assert info["alternateOnly"][1]["addedId"] == track.notes[-1].id


def test_only_exact_silence_excludes_unconfirmed_attacks(tmp_path):
    import soundfile as sf

    path = tmp_path / "decay.wav"
    audio = np.zeros((32000, 2))
    audio[:1000] = 0.3
    audio[7999, 1] = 1e-7
    sf.write(path, audio, 8000, subtype="FLOAT")
    assert silent_tail(str(path)) == 1.0
    track = SimpleNamespace(
        id="take", notes=[note(60, 0), note(72, 0), note(64, 1.99, 18), note(52, 2.1)], analysis={"tempo": 120}
    )
    other = SimpleNamespace(
        notes=[note(60, 0), note(72, 0), note(66, 1.0), note(66, 1.3), note(51, 2.5)], analysis={"tempo": 120}
    )
    track.analysis["comparison"] = compare(track, other)
    consensus(track, True, TimelineMidiNote, silent_from=silent_tail(str(path)))
    assert [n.pitch for n in track.notes] == [60, 72, 66, 64]
    assert track.analysis["comparison"]["silentTail"] == ["52at2.1"]
    audio[-100, 0] = 1e-10
    sf.write(path, audio, 8000, subtype="FLOAT")
    assert silent_tail(str(path)) is None
    assert silent_tail(str(tmp_path / "absent.wav")) is None


def test_variable_tempo_matches_original_seconds_in_midi_and_pedal(tmp_path):
    attacks = [i * 0.5 for i in range(8)] + [4 + i * 0.6 for i in range(10)]
    assert infer_tempo([i / 2 for i in range(23)], 120) == [(0.0, 120)]
    assert infer_tempo(attacks, 120) == [(0, 120), (4.0, 100)]
    track = SimpleNamespace(
        notes=[note(60, t * 2) for t in attacks],
        analysis={"tempo": 120, "durationBeats": 20, "pedal": [{"value": 127, "beat": 8}, {"value": 0, "beat": 14}]},
    )
    track.analysis["comparison"] = {"filteredPrimary": [dict(start=7, duration=2.2)]}
    apply_tempo(track)
    assert track.analysis["comparison"]["filteredPrimary"] == [dict(start=7, duration=2)]
    assert track.analysis["durationBeats"] == 18
    assert track.analysis["pedal"][1]["beat"] == 13
    path = tmp_path / "tempo.mid"
    write_timeline(track, str(path))
    onsets, pedal = [], []
    position = 0
    for message in mido.MidiFile(path):
        position += message.time
        if message.type == "note_on":
            onsets.append(position)
        if message.type == "control_change" and message.channel == 0:
            pedal.append(position)
    assert onsets == pytest.approx(attacks, abs=0.003)
    assert pedal == pytest.approx([4, 7], abs=0.003)


def test_chunk_seam_assigns_attacks_and_pedals_to_one_window(tmp_path, monkeypatch):
    import sys
    from types import ModuleType

    from workers.audio_analysis.neural_inference import transcribe_primary

    saved = {}
    fake = ModuleType("piano_transcription_inference.inference")
    monkeypatch.setattr(fake, "write_events_to_midi", lambda **kw: saved.update(kw), raising=False)
    monkeypatch.setitem(sys.modules, fake.__name__, fake)

    def infer(audio, path):
        assert len(audio) <= 1000 and path is None
        left = int(audio[0]) / 10
        events = [{"onset_time": t - left, "offset_time": t + 0.4 - left} for t in (89.9, 90.0, 90.5)]
        return {"est_note_events": events, "est_pedal_events": events[:1]}

    transcribe_primary(SimpleNamespace(transcribe=infer), np.arange(1350), 10, tmp_path / "test.mid")
    assert [n["onset_time"] for n in saved["note_events"]] == pytest.approx([89.9, 90.0, 90.5])
    assert len(saved["pedal_events"]) == 1


def test_scratch_is_scoped_to_the_attempt_and_fallback_uses_original(tmp_path):
    original = tmp_path / "song.wav"
    original.write_bytes(b"original")
    paths = separate_audio(original, tmp_path, False)
    assert paths.other == paths.bass == paths.drums == paths.vocals == str(original)
    assert not list((tmp_path / "stems").iterdir())

    def failed_transcriber(_path, config):
        (config.output_dir / "scratch.wav").write_bytes(b"x")
        raise RuntimeError("sample failure")

    with pytest.raises(RuntimeError, match="sample failure"):
        AudioToMidiService(failed_transcriber).transcribe_to_midi(str(original), "test", tmp_path, backend="ensemble")
    assert not list(tmp_path.glob("inference-*"))
    assert original.read_bytes() == b"original"


def test_vm_stat_uses_page_size_and_does_not_double_count_purgeable():
    text = (
        "page size of 16384 bytes\nPages free: 64.\nPages inactive: 128.\nPages speculative: 64.\nPages purgeable: 64."
    )
    assert memory(text, 16 << 30) == {"totalMiB": 16384, "availableMiB": 4}
    assert memory("unavailable", 1) == {}
