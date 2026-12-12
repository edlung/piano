"""Short repeated attacks and guide annotations must survive MIDI conversion."""

from pathlib import Path

import mido

from workers.audio_analysis import song_transcriber as st


def test_repeated_short_notes_have_independent_attacks():
    cfg = st.TranscriptionConfig(quantize_grid=1 / 64, merge_gap_seconds=0.015, min_note_seconds=0.03)
    events = [st.MelodyNote(60, s, s + 0.125, 0.9, 80) for s in (0, 2, 4, 6)]
    events.append(st.MelodyNote(61, 8, 8.125, 0.9, 80))
    clean = st.cleanup_notes(events, 60, cfg)
    assert [n.start for n in clean] == [0, 2, 4, 6, 8]
    assert len(st.cleanup_notes(clean, 60, cfg)) == len(clean)
    parts = [st.MelodyNote(60, a, b, 0.9, 80) for a, b in [(0, 0.5), (0.501, 1)]]
    assert len(st.cleanup_notes(parts, 60, cfg)) == 1


def test_guide_is_metadata_only(tmp_path: Path):
    from tests.song_transcriber_test import _demo_song_ir

    song = _demo_song_ir()
    for writer in (st._export_midi_with_mido, st._export_midi_stdlib):
        path = tmp_path / "notes.mid"
        writer(song, path)
        tracks = mido.MidiFile(path).tracks
        assert any(event.type == "text" for event in tracks[-1])
        assert not any(event.type == "note_on" for event in tracks[-1])
        assert sum(event.type == "note_on" for track in tracks for event in track) == len(song.melody) + len(song.bass)
