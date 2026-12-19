"""Offline 1.4 diagnostic. The ideal-source condition bypasses Demucs, never the note recognizers."""

import argparse
import json
import os
import shutil
import tempfile
from pathlib import Path
from unittest.mock import patch

import mido
import numpy as np
import soundfile as sf

from tools.benchmark_piano import SAMPLES, measure
from workers.audio_analysis import song_transcriber
from workers.audio_analysis.audio_import import AudioImportError, AudioToMidiService

RATE = 44100
LEAD = [(0.25 + i / 2, p, 0.41) for i, p in enumerate([67, 72, 71, 67, 69, 72, 76, 72, 69, 69, 72, 77, 74, 71, 69, 67])]
BASS = [(0.25 + i, p, 0.86) for i, p in enumerate([48, 48, 45, 45, 41, 41, 43, 43])]
PAD = [
    (0.25 + 2 * i, p, 1.84)
    for i, chord in enumerate([(55, 60, 64), (57, 60, 64), (57, 60, 65), (55, 59, 62)])
    for p in chord
]


def render(notes, voice):
    out = np.zeros(9 * RATE)
    for start, pitch, length in notes:
        i = round(start * RATE)
        t = np.arange(round(length * RATE)) / RATE
        f = 440 * 2 ** ((pitch - 69) / 12)
        if voice == "piano":
            root = round(pitch / 3) * 3
            label = ["C", "Ds", "Fs", "A"][root % 12 // 3] + str(root // 12 - 1)
            data, sr = sf.read(SAMPLES / f"{label}v11.ogg", always_2d=True)
            sample = np.interp(t * sr * 2 ** ((pitch - root) / 12), np.arange(len(data)), data.mean(axis=1))
        else:
            phase = 2 * np.pi * f * t
            if voice == "lead":
                phase += f * 0.0025 * np.sin(2 * np.pi * 5 * t)
                sample = np.sin(phase) + 0.5 * np.sin(2 * phase) + 0.22 * np.sin(3 * phase)
            elif voice == "bass":
                sample = (np.sin(phase) + 0.35 * np.sin(2 * phase)) * np.exp(-2.5 * t)
            else:
                sample = (np.sin(phase) + 0.5 * np.sin(1.003 * phase)) * np.minimum(t / 0.06, 1)
            sample *= np.minimum(t / 0.018, 1)
        sample *= np.minimum((length - t) / 0.055, 1)
        out[i : i + len(t)] += sample / np.max(np.abs(sample))
    return out


def create_inputs(folder):
    rng = np.random.default_rng(150)
    drums = np.zeros(9 * RATE)
    for j in range(32):
        t = np.arange(round(0.2 * RATE)) / RATE
        i = round((0.25 + 0.25 * j) * RATE)
        hit = rng.normal(0, 0.08, len(t)) * np.exp(-55 * t)
        if j % 4 == 0:
            hit += 0.65 * np.sin(2 * np.pi * (48 * t + 4 * (1 - np.exp(-25 * t)))) * np.exp(-16 * t)
        elif j % 4 == 2:
            hit += rng.normal(0, 0.2, len(t)) * np.exp(-18 * t)
        drums[i : i + len(t)] += hit
    parts = {
        "vocals": 0.8 * render(LEAD, "lead"),
        "bass": 0.57 * render(BASS, "bass"),
        "other": 0.20 * render(PAD, "pad"),
        "drums": drums,
    }
    mix = sum(parts.values())
    gain = 0.9 / np.max(np.abs(mix))
    for name, samples in {**parts, "mix": mix}.items():
        sf.write(folder / f"{name}.wav", gain * samples, RATE)
    keys = {
        "vocals": render(LEAD, "piano"),
        "bass": render(BASS, "piano"),
        "other": np.zeros_like(mix),
        "drums": np.zeros_like(mix),
    }
    piano = sum(keys.values())
    for name, samples in {"sum": piano, **keys}.items():
        path = "piano" if name == "sum" else f"piano-{name}"
        sf.write(folder / f"{path}.wav", samples * 0.9 / np.max(np.abs(piano)), RATE)
    return {
        "mix": {name: folder / f"{name}.wav" for name in parts},
        "piano": {name: folder / f"piano-{name}.wav" for name in keys},
    }


def score(result, groups):
    # Check the app's timeline against the written file, then read real MIDI times, including tempo changes.
    ref = [note for group in groups.values() for note in group]
    measure(result, ref)
    events = []
    now = 0.0
    for msg in mido.MidiFile(result.midi_path):
        now += msg.time
        if msg.type == "note_on" and msg.velocity > 0:
            events.append((msg.note, now))
    free = set(range(len(events)))
    report = {"midi_attacks": len(events)}
    for label, notes in groups.items():
        hits = 0
        for at, pitch, _ in notes:
            best = min(((abs(events[k][1] - at), k) for k in free if events[k][0] == pitch), default=None)
            if best and best[0] <= 0.100:
                free.remove(best[1])
                hits += 1
        report[label] = {"matched": hits, "expected": len(notes)}
    report["unmatched"] = len(free)
    return report


def probe(folder, save):
    parts = create_inputs(folder)
    if save:
        for file in ("mix.wav", "piano.wav"):
            shutil.copyfile(folder / file, save / file)
    for case, source, groups in (
        ("piano", "piano", {"lead": LEAD, "bass": BASS}),
        ("mix", "mix", {"lead": LEAD, "bass": BASS, "pad": PAD}),
        ("ideal_parts", "mix", {"lead": LEAD, "bass": BASS, "pad": PAD}),
        ("bass_as_input", "bass", {"bass": BASS}),
        ("piano_parts", "piano", {"lead": LEAD, "bass": BASS}),
        ("piano_bass_as_input", "piano-bass", {"bass": BASS}),
    ):
        for model in ("piano_transcription", "transkun", "ensemble"):
            target = folder / case / model
            use_parts = case in {"ideal_parts", "piano_parts"}
            with patch.object(song_transcriber, "run_demucs_separation", return_value=parts.get(source)) as split:
                try:
                    result = AudioToMidiService().transcribe_to_midi(
                        str(folder / f"{source}.wav"), case, target, run_demucs=use_parts, backend=model
                    )
                except AudioImportError as error:
                    if str(error) != "No usable notes were detected.":
                        raise
                    assert split.call_count == int(use_parts)
                    print(json.dumps({"case": case, "model": model, "error": "no_usable_notes"}), flush=True)
                    continue
                assert split.call_count == int(use_parts)
                assert result.analysis["demucs"]["fallback_to_mix"] == (not use_parts)
            if save:
                shutil.copyfile(result.midi_path, save / f"{case}-{model}.mid")
            print(json.dumps({"case": case, "model": model, **score(result, groups)}), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--save", type=Path, help="New output directory for local listening only")
    dest = parser.parse_args().save
    if dest:
        dest.mkdir(exist_ok=False)
    os.environ.update(AUDIO_MODEL_DEVICE="cpu", AUDIO_MODEL_THREADS="4")
    with tempfile.TemporaryDirectory(prefix="song-probe-") as temp:
        probe(Path(temp), dest)
