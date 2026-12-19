"""Compare exported MIDI on both sides of the ensemble cleanup, using local models."""

from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest.mock import patch

from tools.benchmark_lessons import fixture
from tools.benchmark_piano import measure
from workers.audio_analysis import audio_import


def compare(name: str) -> tuple[dict, dict]:
    """Capture the input of the actual cleanup step without running either model twice."""
    consensus = audio_import.consensus
    raw = []
    with TemporaryDirectory(prefix="lesson-midi-") as tmp:
        folder = Path(tmp)
        wav, reference, _ = fixture(name, folder)

        def capture(track, *args, **kwargs):
            before = deepcopy(track)
            audio_import.apply_tempo(before)
            path = str(folder / "before.mid")
            audio_import.write_timeline(before, path)
            raw.append(measure(SimpleNamespace(timeline_track=before, midi_path=path), reference))
            return consensus(track, *args, **kwargs)

        with patch.object(audio_import, "consensus", capture):
            result = audio_import.AudioToMidiService().transcribe_to_midi(
                str(wav), name, folder, run_demucs=False, backend="ensemble"
            )
        if len(raw) != 1:
            raise RuntimeError(f"{name}: expected one cleanup pass, observed {len(raw)}")
        return raw[0], measure(result, reference)


def main() -> None:
    matched = extras = 0
    for name in ("chords", "rapid", "tempo", "noise", "soft"):
        before, after = compare(name)
        print(name, "hits", before["matched"], "->", after["matched"], "extra", before["extra"], "->", after["extra"])
        if after["missing"] or after["extra"] > before["extra"]:
            raise SystemExit(f"Lost reference notes or added false attacks in {name}")
        if name != "soft":
            matched += after["matched"]
            extras += after["extra"]
    if matched != 72 or extras > 3:
        raise SystemExit(f"Regression on the four 1.1 examples ({matched} hits and {extras} extra)")


if __name__ == "__main__":
    main()
