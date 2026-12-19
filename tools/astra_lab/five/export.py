"""Offline report builder. Does not need the Keychain or an API connection."""

import argparse
import base64
import json
from pathlib import Path

from ..client import ROOT
from .audio import mix
from .book import compact, make
from .score import STUDIES
from .summary import overview, tables, transfer

HERE = Path(__file__).parent
FORMAT = "five1/"


def validate_records(rows):
    """Never publish arbitrary model text or paths in an observation."""
    from .listening import ROLES

    def allowed(value):
        if type(value) is int:
            return True
        if isinstance(value, list):
            return all(allowed(x) for x in value)
        if isinstance(value, dict):
            return set(value) == {"bpm", "beats", "tonic", "minor", "downbeat_ms"} and all(
                type(v) is int for v in value.values()
            )
        return value in ROLES

    for row in rows.values():
        if row.get("status") not in {"ok", "invalid", "unknown", "http_error"}:
            raise ValueError("Unsettled or unsupported operation")
        if ("result" in row) != (row.get("status") == "ok"):
            raise ValueError("Result does not match operation")
        if not allowed(row.get("result", [])):
            raise ValueError("Unexpected text in observation")
        for key, v in row.items():
            if key in ("status", "result"):
                continue
            if (
                key not in ("http", "input", "output", "seconds", "reserved")
                or type(v) not in (int, float)
                or not 0 <= v < 1e9
            ):
                raise ValueError("Unexpected metadata")


def sanitize():
    rows = json.loads((ROOT / "pilot.json").read_text())
    expense = sum(r["reserved"] for k, r in rows.items() if not k.startswith(FORMAT))
    allowed = {"http", "input", "output", "seconds", "status", "reserved", "result"}
    observations = {
        k: {field: v for field, v in r.items() if field in allowed} for k, r in rows.items() if k.startswith(FORMAT)
    }
    return {
        "model": "gpt-6.3-astra",
        "budget_microUSD": 50_000_000,
        "previous_microUSD": expense,
        "observations": observations,
    }


def dump(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")) + "\n")


def encode(data):
    return base64.b64encode(data).decode("ascii")


def bundle(out, cases, totals, assets, longer=None):
    from .piano import performance, web_bank
    from .plots import graph

    # This bank is only used by the offline player.
    if not assets.is_file():
        assets.parent.mkdir(parents=True, exist_ok=True)
        dump(
            assets,
            dict(
                bank={key: encode(x) for key, x in web_bank()},
                originals=[encode(mix(i)) for i in range(len(STUDIES))],
                images=[encode(graph(i)) for i in range(len(STUDIES))],
            ),
        )
    data = json.loads(assets.read_text())
    data["cases"] = cases
    data["scores"] = totals
    data["transfer"] = longer
    data["files"] = {p.name: encode(p.read_bytes()) for p in (out / "midi").glob("*.mid")}
    for mode in ("arrange", "sheet"):
        (out / f"train-{mode}.mp3").write_bytes(performance(cases[-1], mode))
    (out / "bridges.wav").write_bytes(mix(4))
    for mode in ("engine", "vision_engine", "vision_arrange"):
        if cases[4]["arrangements"].get(mode, {}).get("file"):
            (out / f"bridges-{mode}.mp3").write_bytes(performance(cases[4], mode))
    html = (HERE / "page.html").read_text()
    html = html.replace("/*STYLES*/", (HERE / "page.css").read_text().strip())
    html = html.replace("/*PLAYER*/", (HERE / "player.js").read_text().strip())
    html = html.replace("/*LAB*/", (HERE / "page.js").read_text().strip())
    body = json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("<", r"\u003c")
    (out / "listen.html").write_text(html.replace("__DATA__", body))


def build(out, source=None, assets=None, partial=False):
    out.mkdir(parents=True, exist_ok=False)
    doc = json.loads(source.read_text()) if source else sanitize()
    rows = doc["observations"]
    validate_records(rows)
    totals = compact(rows)
    if not partial:
        required = {
            f"{FORMAT}{mode}/{i}"
            for mode in totals
            for i in (
                range(12, 36)
                if mode in ("transfer", "transfer_chart")
                else range(13)
                if mode == "arrange"
                else range(12)
            )
        }
        if set(rows) != required or any("seconds" not in r for r in rows.values()):
            raise ValueError("Incomplete experiment")
        if (
            set(doc) != {"budget_microUSD", "previous_microUSD", "observations", "model"}
            or doc["model"] != "gpt-6.3-astra"
        ):
            raise ValueError("Unexpected observation format")
        if doc["budget_microUSD"] != 50_000_000 or not 0 <= doc["previous_microUSD"] <= 50_000_000:
            raise ValueError("Unexpected budget")
        if sum(r["reserved"] for r in rows.values()) + doc["previous_microUSD"] > doc["budget_microUSD"]:
            raise ValueError("Cost outside the authorized cap")
    dump(out / "observations.json", doc)
    cases, metrics = make(rows, out / "midi")
    report = {"aggregate": metrics, "calls": totals, "cases": cases, "overview": overview(cases)}
    if not partial or (HERE / "reference-long.json").exists():
        report["transfer"] = transfer(rows)
    tables(out, report)
    dump(out / "results.json", report)
    if assets:
        bundle(out, cases, metrics, assets, report.get("transfer"))
    for name, row in metrics.items():
        print(name, row["100"]["hits"], row["100"]["f1"])
    print("MIDI files", len(list((out / "midi").glob("*.mid"))))


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("output", type=Path)
    args.add_argument("--replay", type=Path, help="Replay the public numeric observations offline.")
    args.add_argument("--assets", type=Path, help="Produce the interactive demo. Cache the sample bank here.")
    options = args.parse_args()
    build(options.output, options.replay, options.assets)
