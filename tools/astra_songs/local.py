"""Run the installed 1.5 ensemble, without disclosing the reference notes."""

import asyncio
import json
import sys
from pathlib import Path
from time import monotonic

from workers.api.host_capacity import admission, model_slot
from workers.astra.pipeline import local_data
from workers.audio_analysis.audio_import import AudioToMidiService


def analyze(path):
    output = path.parent / (path.stem + "-ensemble")
    result = AudioToMidiService().transcribe_to_midi(str(path), "practice", output, False, backend="ensemble")
    return local_data(result)


async def run(files):
    for name in files:
        path = Path(name)
        async with model_slot(lambda: False):
            with admission(Path("storage"), job={"clipEnd": 600}) as ok:
                if not ok:
                    raise RuntimeError("capacity")
                start = monotonic()
                result = analyze(path)
                result["seconds"] = round(monotonic() - start, 2)
                path.with_suffix(".local.json").write_text(json.dumps(result))
                print(path.stem, len(result["events"]), result["seconds"], flush=True)


if __name__ == "__main__":
    asyncio.run(run(sys.argv[1:]))
