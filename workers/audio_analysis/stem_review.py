"""Compare an unexpectedly sparse automatic separation to the original mix."""

from __future__ import annotations

import subprocess
import tempfile
from pathlib import Path
from typing import Any

from .audio_import import AudioImportError
from .managed_process import JobCancelled, checkpoint


def coverage(track):
    # At most one point per half-second and register. Extra stacked overtones
    # cannot increase the score in an already covered register.
    points = track.analysis.get("tempoEvents") or [{"beat": 0, "bpm": track.analysis.get("tempo", 120)}]
    bins = set()
    k, seconds = 0, 0.0
    for note in sorted(track.notes, key=lambda n: n.start):
        while k + 1 < len(points) and points[k + 1]["beat"] <= note.start:
            seconds += (points[k + 1]["beat"] - points[k]["beat"]) * 60 / max(1, points[k]["bpm"])
            k += 1
        start = seconds + (note.start - points[k]["beat"]) * 60 / max(1, points[k]["bpm"])
        bins.add((int(start * 2), note.pitch < 60))
    return len(bins), sum(lower for _, lower in bins)


def check_mix(service: Any, path: str, job_id: str, work: Path, split: bool, cancel, backend: str):
    try:
        result = service.transcribe_to_midi(path, job_id, work, split, cancel, backend=backend)
    except AudioImportError as exc:
        if not split or str(exc) != "No usable notes were detected.":
            raise
        checkpoint(cancel)
        result = service.transcribe_to_midi(path, job_id, work, False, cancel, backend=backend)
        result.timeline_track.analysis["mixReview"] = {"selected": "mix", "reason": "no_notes"}
        return result
    if not split:
        return result
    meta = result.timeline_track.analysis
    parts = meta.get("parts", {})
    if meta.get("separation", {}).get("fallback_to_mix") or not parts:
        return result
    lead, bass = parts.get("lead", 0), parts.get("bass", 0)
    if min(lead, bass) * 5 >= max(lead, bass) and min(lead, bass) > 0:
        return result
    checkpoint(cancel)
    with tempfile.TemporaryDirectory(prefix="review-", dir=work) as tmp:
        try:
            other = service.transcribe_to_midi(path, job_id, Path(tmp), False, cancel, backend=backend)
        except JobCancelled:
            raise
        except (AudioImportError, RuntimeError, subprocess.SubprocessError):
            checkpoint(cancel)
            meta["mixReview"] = {"selected": "stems", "reason": "unavailable"}
            return result
        checkpoint(cancel)
        prior, low = coverage(result.timeline_track)
        direct, base = coverage(other.timeline_track)
        prefer = direct > prior and (base > low if bass < lead else direct - base > prior - low)
        choice = other if prefer else result
        if prefer:
            Path(other.midi_path).replace(result.midi_path)
            choice.midi_path = result.midi_path
            # The direct mix won on pitched notes. Keep the isolated beat guide.
            guide = meta.get("separation", {}).get("drumAttacks")
            if guide:
                choice.timeline_track.analysis.setdefault("separation", {})["drumAttacks"] = guide
        choice.timeline_track.analysis["mixReview"] = {
            "selected": "mix" if prefer else "stems",
            "stems": prior,
            "mix": direct,
            "reason": "coverage",
            "parts": parts,
        }
        return choice
