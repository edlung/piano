"""Offline model comparison on synthetic performances. Run from the project root."""

from __future__ import annotations

import json
import tempfile
import time
from pathlib import Path

import mido
import numpy as np
import soundfile as sf

from workers.audio_analysis.audio_import import AudioToMidiService

SAMPLES = Path("storage/static/piano/salamander-multi")
VOICES = {48: "C3", 51: "Ds3", 54: "Fs3", 57: "A3", 60: "C4", 63: "Ds4", 66: "Fs4", 69: "A4", 72: "C5"}
CHORDS = [
    [48, 63, 69],
    [54, 60, 69],
    [57, 63, 72],
    [51, 60, 66],
    [48, 63, 69],
    [54, 60, 69],
    [57, 63, 72],
    [48, 63, 69],
]
CASES = {
    "melody": [(0.2 + i, p, 0.8) for i, p in enumerate([60, 63, 66, 69, 72, 69, 63, 60])],
    "chords": [(0.2 + i, p, 0.8) for i, keys in enumerate(CHORDS) for p in keys],
    "staccato": [(0.2 + 0.5 * i, p, 0.22) for i, p in enumerate([60] * 4 + [63] * 4 + [69] * 4 + [60] * 4)],
}


def render(reference, wav: Path) -> None:
    voices = {k: sf.read(SAMPLES / f"{name}v11.ogg", always_2d=True) for k, name in VOICES.items()}
    sr = voices[60][1]
    if not all(t[1] == sr for t in voices.values()):
        raise ValueError("Mixed sample rates")
    seconds = max(9, 1 + max((sec + dur for sec, _, dur in reference), default=0))
    track = np.zeros(int(sr * seconds))
    for sec, pitch, dur in reference:
        start = int(sec * sr)
        voice = voices[pitch][0][: int(dur * sr)].mean(axis=1)
        voice[-int(sr * 0.06) :] *= np.linspace(1, 0, int(sr * 0.06))
        track[start : start + len(voice)] += voice
    sf.write(wav, 0.80 * track / max(abs(track)), sr, format="WAV")


def measure(result, reference, tolerance=0.1):
    bpm = result.timeline_track.analysis["tempo"]
    tempo = result.timeline_track.analysis.get("tempoEvents") or [{"beat": 0, "bpm": bpm}]

    def seconds(beat):
        elapsed = 0.0
        for index, point in enumerate(tempo):
            end = min(beat, tempo[index + 1]["beat"]) if index + 1 < len(tempo) else beat
            elapsed += (end - point["beat"]) * 60 / point["bpm"]
            if end == beat:
                break
        return elapsed

    notes = [(n.pitch, seconds(n.start)) for n in result.timeline_track.notes]
    remaining = set(range(len(notes)))
    for sec, pitch, _ in reference:
        match = min(((abs(notes[j][1] - sec), j) for j in remaining if notes[j][0] == pitch), default=None)
        if match and match[0] <= tolerance:
            remaining.remove(match[1])
    matched = len(notes) - len(remaining)
    midi = mido.MidiFile(result.midi_path)
    observed = []
    for track in midi.tracks:
        tick = 0
        for msg in track:
            tick += msg.time
            if msg.type == "note_on" and msg.velocity:
                if track.name == "Chord Guide":
                    raise ValueError("Guide must contain labels only")
                observed.append((msg.note, tick))
    expected = sorted((n.pitch, round(n.start * midi.ticks_per_beat)) for n in result.timeline_track.notes)
    if len(observed) != len(expected) or any(
        p != q or abs(i - j) > 1 for (p, i), (q, j) in zip(sorted(observed), expected, strict=True)
    ):
        raise ValueError("MIDI disagrees with lesson notes")
    return {
        "expected": len(reference),
        "matched": matched,
        "missing": len(reference) - matched,
        "extra": len(remaining),
        "unmatched": [notes[j] for j in sorted(remaining)],
    }


def main() -> None:
    results = []
    with tempfile.TemporaryDirectory(prefix="piano-model-test-") as tmp:
        for name, reference in CASES.items():
            wav = Path(tmp) / f"{name}.wav"
            render(reference, wav)
            for engine in ("piano_transcription", "transkun"):
                folder = Path(tmp) / f"{name}_{engine}"
                folder.mkdir()
                start = time.monotonic()
                result = AudioToMidiService().transcribe_to_midi(
                    str(wav), name, folder, run_demucs=False, backend=engine
                )
                results.append(
                    {
                        "case": name,
                        "model": engine,
                        "seconds": round(time.monotonic() - start, 2),
                        **measure(result, reference),
                    }
                )
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
