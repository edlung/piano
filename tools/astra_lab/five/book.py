"""Reconstruct the results exclusively from synthetic data and sanitized replies."""

import json
import subprocess
import tempfile
from pathlib import Path

from .audio import parts
from .hybrid import local
from .listening import SEPARATE, merge_tracks
from .measure import arrangement_score, harmony_score, match, pool, review
from .score import STUDIES, study

METHODS = ("local", "plain", "solo", "vision", "chart", "stems", "isolated", "independent", "multi")
EDITIONS = (
    "sheet",
    "arrange",
    "engine",
    "vision_engine",
    "chart_engine",
    "local_arrange",
    "vision_arrange",
    "ear_arrange",
)


def make(receipts, folder):
    def answer(mode, i):
        row = receipts.get(f"five1/{mode}/{i}", {})
        return row.get("result") if row.get("status") == "ok" else None

    cases = []
    observations = local()
    for i in range(len(STUDIES) + 1):
        s = study(i)
        clock = answer("pulse", i) or {}
        chords = answer("chords", i) or []
        arranged = answer("arrange", i) or []
        case = dict(
            i=i,
            name=s.title,
            bpm=s.bpm,
            meter=s.meter,
            duration=s.duration,
            key=s.key,
            chords=s.chords,
            lead=s.lead(),
            arrangements={},
            sources={},
            estimates=dict(clock=clock, chords=chords),
            score={},
        )
        if arranged:
            case["grid"] = arranged
            case["arrangements"]["arrange"] = [[p, s.ms(t), round(d * s.step), h, v] for p, t, d, h, v in arranged]
        if i < len(STUDIES):
            ref = parts(i)
            localrow = observations[i]
            methods = {k: answer(k, i) or [] for k in ("plain", "solo", "stems", "vision", "chart", "isolated")}
            methods["independent"] = merge_tracks([answer(k, i) or [] for k in SEPARATE])
            methods.update(local=localrow["events"], multi=(answer("tune", i) or []) + (answer("lower", i) or []))
            case.update(reference=ref, local=localrow, sources=methods, estimation=harmony_score(s, clock, chords))
            case["review"] = review(ref, methods)
            for name, events in methods.items():
                case["score"][name] = {str(tol): match(ref, events, tol) for tol in (50, 100)}
            for mode in ("local_arrange", "vision_arrange", "ear_arrange"):
                notes = answer(mode, i)
                if notes:
                    case["arrangements"][mode] = notes
        cases.append(case)
    with tempfile.TemporaryDirectory() as tmp:
        source = Path(tmp) / "cases.json"
        source.write_text(json.dumps(cases))
        subprocess.run(["node", str(Path(__file__).with_name("studio.mjs")), str(source), str(folder)], check=True)
        cases = json.loads(source.read_text())
    for case in cases:
        for v in case["arrangements"].values():
            v.update(arrangement_score(study(case["i"]), v["notes"]))
    aggregate = {
        method: {str(tol): pool([case["score"][method][str(tol)] for case in cases[:-1]]) for tol in (50, 100)}
        for method in METHODS
    }
    return cases, aggregate


def compact(receipts):
    summary = {}
    for mode in [
        "arrange",
        "solo",
        "vision",
        "stems",
        "isolated",
        *SEPARATE,
        "plain",
        "pulse",
        "chords",
        "tune",
        "lower",
        "local_arrange",
        "vision_arrange",
        "chart",
        "ear_arrange",
        "transfer",
        "transfer_chart",
    ]:
        rows = [v for k, v in receipts.items() if k.startswith(f"five1/{mode}/")]
        summary[mode] = dict(
            calls=len(rows),
            ok=sum(v["status"] == "ok" for v in rows),
            reserved=sum(v["reserved"] for v in rows),
            seconds=round(sum(v.get("seconds", 0) for v in rows), 2),
        )
    return summary
