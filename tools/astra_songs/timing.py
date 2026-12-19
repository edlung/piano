"""Compare all three methods with the original scores, entirely offline."""

import json
import subprocess
from pathlib import Path

from tools.astra_lab.five.measure import match

from .songs import SONGS, compose


def benchmark():
    script = Path(__file__).with_suffix(".mjs")
    rows = json.loads(subprocess.check_output(["node", str(script)]))
    result = {}
    for tolerance in (25, 50, 100):
        methods = {}
        for i, (song, row) in enumerate(zip(SONGS, rows, strict=True)):
            if song.genre != row["id"]:
                raise ValueError("Different song")
            reference = [n[:4] for n in compose(i)[0]]
            for key in ("local", "vision", "hybrid"):
                group = methods.setdefault(key, {"hits": 0, "out": 0, "ref": 0, "songs": []})
                metrics = match(reference, row[key], tolerance)
                group["hits"] += metrics["hits"]
                group["ref"] += metrics["reference"]
                group["out"] += metrics["output"]
                group["songs"].append(round(metrics["f1"] * 100, 3))
        for values in methods.values():
            values["f1"] = round(200 * values["hits"] / (values["ref"] + values["out"]), 3)
        result[tolerance] = methods
    return result


if __name__ == "__main__":
    print(json.dumps(benchmark(), indent=2))
