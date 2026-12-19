"""Offline replay of receipts for full songs. Public fixtures are original compositions only."""

import argparse
import json
import subprocess
from pathlib import Path

from tools.astra_lab.five.measure import match
from workers.astra.access import Options
from workers.astra.analysis import windows
from workers.astra.pipeline import pack

from .open_recordings import ALBUM, load
from .songs import SONGS, compose, wav
from .trial import STYLES, ledger

PUBLIC = Path(__file__).resolve().parents[2] / "workers/astra/examples"


def score(src, prefix, name, style, duration, meter, original):
    data = ledger()
    chunks = list(windows(duration))
    local = json.loads(src.with_suffix(".local.json").read_text())
    labels = ["vision", "arrange"] if original else ["chart", "left"]

    def collect(stage):
        rows = [data[f"{prefix}/{stage}/{w.index}"] for w in chunks]
        if not all(r["status"] in ("ok", "invalid") for r in rows):
            raise ValueError("Incomplete trial")
        return {i: row.get("result", []) for i, row in enumerate(rows)}

    meta = pack(Options("studio", 1, style, 9, 200), chunks, local, *(collect(s) for s in labels))
    meta.update(demo=True)
    bpm = local["tempo"]
    analysis = dict(
        tempo=bpm,
        meter=f"{meter}/4",
        duration=duration / 1000,
        durationBeats=duration * bpm / 60000,
        harmony=[dict(name=n, start=t / 1000, end=e / 1000) for n, t, e in local["chords"]],
        astra=meta,
    )
    notes = [
        dict(
            id=f"local-{i}",
            pitch=p,
            start=t * bpm / 60000,
            duration=d * bpm / 60000,
            hand="right" if r == "lead" else "left",
            velocity=78 if r == "lead" else 52,
        )
        for i, (p, t, d, r) in enumerate(local["events"])
    ]
    code = "example-" + name
    track = dict(id=code, name=name, source="audio_import", type="midi", notes=notes, analysis=analysis)
    return dict(jobId=code, timelineTrack=track), local["events"], chunks


def save(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")


def run(root, public, include_open):
    output = root / "results"
    output.mkdir(exist_ok=True)
    report = {}
    for i, s in enumerate(SONGS):
        src = root / f"{i}.wav"
        if src.read_bytes() != wav(i):
            raise ValueError("Different composition")
        data, local, chunks = score(src, f"song16/{i}", s.genre, STYLES[i], round(s.seconds * 1000), s.meter, True)
        data["timelineTrack"]["name"] = s.name
        heard = data["timelineTrack"]["analysis"]["astra"]["events"]
        ref = [row[:4] for row in compose(i)[0]]
        edges = [w.start for w in chunks[1:]]
        near = [row for row in ref if min(abs(row[1] - edge) for edge in edges) <= 250]
        report[s.genre] = dict(
            local=match(ref, local),
            vision=match(ref, heard),
            edgeReference=len(near),
            edgeHits=match(near, heard)["hits"],
        )
        save(output / (s.genre + ".json"), data)
        if public:
            folder = PUBLIC / s.genre
            folder.mkdir(exist_ok=True, parents=True)
            save(folder / "score.json", data)
            subprocess.run(
                [
                    "ffmpeg",
                    "-loglevel",
                    "error",
                    "-y",
                    "-i",
                    str(src),
                    "-map_metadata",
                    "-1",
                    "-b:a",
                    "96k",
                    str(folder / "mix.mp3"),
                ],
                check=True,
            )
    if include_open:
        for song, (_, style) in ALBUM.items():
            src = root / "open" / (song + ".wav")
            duration = round(len(load(src.parent, song)) / 16)
            data = score(src, "open16/" + song, song, style, duration, 4, False)[0]
            save(output / (song + ".json"), data)
    save(root / "accuracy.json", report)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("root", type=Path)
    parser.add_argument("--examples", action="store_true")
    parser.add_argument("--open-recordings", action="store_true")
    args = parser.parse_args()
    run(args.root, args.examples, args.open_recordings)
