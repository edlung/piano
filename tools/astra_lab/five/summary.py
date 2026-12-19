"""Paired comparisons. Keep the longer pieces independent from the short trials."""

import csv
import hashlib
import json
from collections import Counter
from pathlib import Path

from ..fixtures import NAMES, score
from .book import EDITIONS, METHODS
from .measure import keypresses, match, pool, review

TRANSFER_DIGEST = "0b08cc7b5c130b8e9a645956eaf0ee164d2029a264c977f10acc04788351a507"


def transfer(rows):
    path = Path(__file__).with_name("reference-long.json")
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != TRANSFER_DIGEST:
        raise ValueError("Unverified long recordings")
    frozen = json.loads(raw)
    if [r["i"] for r in frozen] != list(range(12, len(NAMES))):
        raise ValueError("Incomplete local run")
    cases = []
    for local in frozen:
        i = local["i"]
        ref, ms = score(i)
        methods = {"local": local["events"]}
        for key, mode in (("vision", "transfer"), ("chart", "transfer_chart")):
            row = rows.get(f"five1/{mode}/{i}", {})
            methods[key] = row.get("result", []) if row.get("status") == "ok" else []
        measures = {m: {str(t): match(ref, notes, t) for t in (50, 100)} for m, notes in methods.items()}
        cases.append(dict(i=i, name=NAMES[i], duration=ms, score=measures, review=review(ref, methods)))
    totals = {
        m: {str(t): pool([c["score"][m][str(t)] for c in cases]) for t in (50, 100)}
        for m in ("local", "vision", "chart")
    }
    return dict(
        cases=cases, aggregate=totals, octaves=octaves(cases), pairs=paired(cases), chart_pairs=paired(cases, "chart")
    )


def octaves(cases):
    return {key: pool([c["review"][key]["preview"] for c in cases]) for key in ("chart", "vision")}


def paired(cases, mode="vision"):
    result = {}
    for tol in ("50", "100"):
        wins = Counter()
        for c in cases:
            a, b = (c["score"][m][tol]["f1"] for m in (mode, "local"))
            wins[mode if a > b else "local" if b > a else "tie"] += 1
        result[tol] = {k: wins[k] for k in (mode, "local", "tie")}
    return result


def arrangement_totals(cases):
    totals = {}
    for method in EDITIONS:
        variants = [c["arrangements"][method] for c in cases if method in c["arrangements"]]
        good = [v for v in variants if v["file"]]

        def stats(rows):
            counts = {k: sum(v[k] for v in rows) for k in ("lead", "expected", "rh", "lh", "in_chord", "exact")}
            return dict(
                cases=len(rows),
                complete=sum(v["lead"] == v["expected"] and v["rh"] == v["expected"] for v in rows),
                **counts,
            )

        totals[method] = dict(
            raw=stats(variants), exported=stats(good), errors=dict(Counter(e for v in variants for e in v["errors"]))
        )
    return totals


def overview(cases):
    clock = {k: sum(c["estimation"][k] for c in cases[:-1]) for k in ("tempo", "meter", "key", "chords")}
    return dict(
        pairs=paired(cases[:-1]),
        chart_pairs=paired(cases[:-1], "chart"),
        keypresses_100={
            k: pool([match(keypresses(c["reference"]), keypresses(c["sources"][k])) for c in cases[:-1]])
            for k in METHODS
        },
        octaves=octaves(cases[:-1]),
        multi=clock,
        arrangements=arrangement_totals(cases),
    )


def tables(out, report):
    with (out / "recognition.csv").open("w", encoding="utf-8-sig", newline="") as f:
        csvfile = csv.writer(f, lineterminator="\n")
        cols = [
            "hits",
            "reference",
            "output",
            "precision",
            "recall",
            "f1",
            "lead",
            "bass",
            "pad",
            "octave",
            "onset_ms",
            "release_ms",
        ]
        csvfile.writerow(["set", "piece", "method", "tolerance_ms", *cols])
        for batch, cases in [("short", report["cases"][:-1]), ("long", report.get("transfer", {}).get("cases", []))]:
            for c in cases:
                for name, scores in c["score"].items():
                    for t, row in scores.items():
                        csvfile.writerow([batch, c["name"], name, t, *(row[k] for k in cols)])
    with (out / "arrangements.csv").open("w", encoding="utf-8-sig", newline="") as f:
        csvfile = csv.writer(f, lineterminator="\n")
        cols = ["lead", "expected", "rh", "lh", "in_chord", "exact", "jump", "bpm", "meter", "file"]
        csvfile.writerow(["piece", "method", *cols, "errors"])
        for c in report["cases"]:
            for key, v in c["arrangements"].items():
                csvfile.writerow([c["name"], key, *(v[k] for k in cols), " | ".join(v["errors"])])
