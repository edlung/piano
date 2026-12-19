"""Run A or B with a fixed splitter for non-solo cases. Only the worker checkout varies."""

import asyncio
import json
import tempfile
import time
from pathlib import Path
from unittest.mock import patch

from workers.api.host_capacity import model_slot
from workers.audio_analysis import song_transcriber
from workers.audio_analysis.audio_import import AudioImportError, AudioToMidiService

from .fixtures import NAMES, wav
from .measure import metrics


def infer(i):
    with tempfile.TemporaryDirectory() as scratch:
        folder = Path(scratch)
        source = folder / "mix.wav"
        source.write_bytes(wav(i))
        stems = {}
        for name, role in (("vocals", "lead"), ("bass", "bass"), ("other", "pad"), ("drums", "silent")):
            stems[name] = folder / (name + ".wav")
            stems[name].write_bytes(wav(i, role))
        with patch.object(song_transcriber, "run_demucs_separation", return_value=stems):
            try:
                job = AudioToMidiService().transcribe_to_midi(
                    str(source), "fixture", folder / "out", run_demucs=i >= 0 and i % 4 != 0, backend="ensemble"
                )
            except AudioImportError:
                return [], [], []
        track = job.timeline_track
        points = track.analysis.get("tempoEvents") or [{"beat": 0, "bpm": track.analysis["tempo"]}]

        def ms(beat):
            total = 0.0
            for k, point in enumerate(points):
                hi = min(beat, points[k + 1]["beat"]) if k + 1 < len(points) else beat
                total += (hi - point["beat"]) * 60000 / point["bpm"]
                if hi == beat:
                    break
            return round(total)

        events = [[n.pitch, ms(n.start), max(1, ms(n.start + n.duration) - ms(n.start)), n.hand] for n in track.notes]
        chords = [[c.name, round(c.start * 1000), round(c.end * 1000)] for c in job.song_ir.chords]
        return events, chords, [round(t * 1000) for t in job.song_ir.beat_grid[:140]]


async def run():
    for i, name in enumerate(NAMES):
        async with model_slot(lambda: False):
            before = time.monotonic()
            events, chords, _ = infer(i)
            print(
                json.dumps(
                    dict(
                        case=name,
                        elapsed=round(time.monotonic() - before, 2),
                        events=events,
                        chords=chords,
                        status="ok" if events else "no_notes",
                        metrics=metrics(i, events),
                    )
                ),
                flush=True,
            )


if __name__ == "__main__":
    asyncio.run(run())
