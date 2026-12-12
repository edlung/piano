"""Small real-model release gate using bundled recordings and local weights."""

import tempfile
import time
from pathlib import Path

from tools.benchmark_piano import CASES, measure, render
from workers.audio_analysis.audio_import import AudioToMidiService


def main() -> None:
    reference = CASES["staccato"]
    with tempfile.TemporaryDirectory(prefix="quality-") as tmp:
        wav = Path(tmp) / "piano.wav"
        render(reference, wav)
        start = time.monotonic()
        result = AudioToMidiService().transcribe_to_midi(
            str(wav), "quality", Path(tmp), run_demucs=False, backend="ensemble"
        )
        report = measure(result, reference)
        comparison = result.timeline_track.analysis["comparison"]
        print("Piano quality", report, comparison["merged"], round(time.monotonic() - start, 2), "s")
        if report["missing"] > 1 or report["extra"] > 3 or comparison["merged"]["removed"] < 1:
            raise SystemExit("Regression on repeated piano attacks")
        if not all(n.id in result.timeline_track.analysis["errorRisk"] for n in result.timeline_track.notes):
            raise SystemExit("Missing note review scores")


if __name__ == "__main__":
    main()
