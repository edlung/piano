"""Render the real installed ensemble on the mix. No stems, sheet or metronome."""

import argparse
import asyncio
import json
import tempfile
import time
from pathlib import Path

from workers.api.host_capacity import admission, model_slot
from workers.audio_analysis.audio_import import AudioImportError, AudioToMidiService

from ..fixtures import NAMES
from ..fixtures import wav as longer
from .audio import mix
from .score import STUDIES


def analyze(i, transfer=False):
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        wav = root / "fixture.wav"
        wav.write_bytes(longer(i) if transfer else mix(i))
        try:
            result = AudioToMidiService().transcribe_to_midi(
                str(wav), "practice", root / "output", False, backend="ensemble"
            )
        except AudioImportError:
            return {"events": [], "chords": [], "tempo": 0}
        track = result.timeline_track
        grid = track.analysis.get("tempoEvents") or [dict(beat=0, bpm=track.analysis["tempo"])]

        def ms(beat):
            total = 0
            for n, item in enumerate(grid):
                end = min(beat, grid[n + 1]["beat"]) if n + 1 < len(grid) else beat
                total += (end - item["beat"]) * 60000 / item["bpm"]
                if end == beat:
                    break
            return round(total)

        notes = [
            [
                n.pitch,
                ms(n.start),
                max(1, ms(n.start + n.duration) - ms(n.start)),
                "lead" if n.hand == "right" else "bass",
            ]
            for n in track.notes
        ]
        return {
            "events": notes,
            "chords": [[c.name, round(c.start * 1000), round(c.end * 1000)] for c in result.song_ir.chords],
            "tempo": track.analysis["tempo"],
        }


async def main(transfer=False):
    indices = range(12, len(NAMES)) if transfer else range(len(STUDIES))
    for i in indices:
        async with model_slot(lambda: False):
            with admission(Path("storage"), job={"clipEnd": 30 if transfer else 12}) as ok:
                if not ok:
                    raise RuntimeError("storage")
                start = time.monotonic()
                result = analyze(i, transfer)
                print(json.dumps(dict(i=i, seconds=round(time.monotonic() - start, 2), **result)), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--transfer", action="store_true")
    asyncio.run(main(parser.parse_args().transfer))
