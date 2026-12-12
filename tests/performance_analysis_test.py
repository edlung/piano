from types import SimpleNamespace as Object
from unittest.mock import AsyncMock, patch

import mido
import numpy as np
import pytest
import soundfile as sf

from tests.song_transcriber_test import _demo_song_ir
from workers.api import db
from workers.audio_analysis import performance_analysis as music
from workers.audio_analysis.audio_import import build_timeline_track
from workers.audio_analysis.song_transcriber import _export_midi_stdlib, _export_midi_with_mido


def note(pitch, beat, velocity=90):
    return Object(id=f"{pitch}-{beat}", pitch=pitch, start=beat, velocity=velocity, duration=0.5, hand="right")


def test_alignment_one_to_one_across_tempos_and_a_real_octave():
    primary = Object(analysis={"tempo": 120}, notes=[note(48, 0), note(60, 0, 42), note(67, 0.04, 55), note(48, 0.1)])
    alternate = Object(analysis={"tempo": 60}, notes=[note(48, 0), note(60, 0.08), note(73, 1)])
    result = music.compare(primary, alternate)
    assert result["matched"] == 2
    assert result["primaryOnly"] == ["67-0.04", "48-0.1"]
    assert result["suspect"] == ["67-0.04"]
    assert result["alternateOnly"][0]["start"] == 2
    assert result["alternateOnly"][0]["duration"] == 1
    assert len(primary.notes) == 4


def test_padded_tail_is_outside_playable_recording():
    song = _demo_song_ir()
    song.duration = 0.45
    track = build_timeline_track(song, "job_clip")
    assert {n.pitch for n in track.notes} == {45, 69}
    assert max(n.start + n.duration for n in track.notes) == pytest.approx(0.45 * song.tempo / 60)


def test_hands_are_separated_by_chord_gaps():
    notes = [note(p, 0) for p in (36, 43, 58, 62, 65)]
    music.separate_hands(notes, 120)
    assert [n.hand for n in notes] == ["left", "left", "right", "right", "right"]


def test_isolate_pedal_owners_and_release_at_clip_end():
    control = Object(number=64, time=0.5, value=82)
    program = Object(number=7, time=0.1, value=110)
    midi = Object(
        instruments=[
            Object(is_drum=False, control_changes=[program, control]),
            Object(is_drum=True, control_changes=[control]),
        ]
    )
    with music.capture_pedal() as first:
        music.collect_pedal(midi)
        with music.capture_pedal() as second:
            music.collect_pedal(midi)
            music.collect_pedal(midi)
        assert len(first) == 1
        assert len(second) == 2
    music.collect_pedal(midi)
    assert len(first) == 1
    assert music.pedal_curve(second + [(0.7, 70), (2, 0)], 1, 120) == [
        {"beat": 1, "value": 127},
        {"beat": 2, "value": 0},
    ]


def test_waveform_is_bounded_and_normalized(tmp_path):
    path = tmp_path / "peaks.wav"
    sf.write(path, np.concatenate((np.zeros(16000), np.full(16000, 0.3))), 16000)
    peaks = music.envelope(str(path))
    assert len(peaks) <= 480
    assert peaks[0] == 0 and max(peaks) == 100


@pytest.mark.parametrize("export", [_export_midi_stdlib, _export_midi_with_mido])
def test_midi_preserves_pedal_for_both_hands(export, tmp_path):
    song = _demo_song_ir()
    song.metadata["pedal"] = [{"beat": 0.5, "value": 127}, {"beat": 2, "value": 0}]
    path = tmp_path / "pedal.mid"
    export(song, path)
    events = []
    midi = mido.MidiFile(path)
    for track in midi.tracks:
        tick = 0
        for msg in track:
            tick += msg.time
            if msg.type == "control_change" and msg.control == 64:
                events.append((tick / midi.ticks_per_beat, msg.channel, msg.value))
    assert sorted(events) == [(0.5, 0, 127), (0.5, 1, 127), (2, 0, 0), (2, 1, 0)]


@pytest.mark.asyncio
async def test_timing_summary_does_not_disclose_jobs_or_count_negative_durations():
    rows = [
        {"started_at": "2026-12-12T09:00:10+00:00", "finished_at": f"2026-12-12T09:00:{second}+00:00"}
        for second in ("16", "05", "12")
    ]
    with patch.object(db, "_fetch_all", AsyncMock(return_value=rows)):
        assert await db.db_processing_times() == {"count": 2, "lastSeconds": 6, "meanSeconds": 4}
