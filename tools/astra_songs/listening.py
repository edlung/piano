"""Build a private listening folder offline. Nothing is served or uploaded."""

import argparse
import base64
import json
import shutil
import subprocess
from pathlib import Path

import mido

from tools.astra_lab.five.piano import performance

from .open_recordings import ALBUM, load
from .report import PUBLIC
from .songs import SONGS, compose

TITLES = {
    "blues": ("Downhearted Blues", "Bessie Smith · Блюз, 1923"),
    "funk": ("Funkorama", "Kevin MacLeod · Фанк"),
    "release": ("Release", "Josh Woodward · Авторская песня"),
    "pop": ("Летний поезд", "Учебная пьеса · Поп"),
    "swing": ("Старая пристань", "Учебная пьеса · Свинг"),
    "waltz": ("Письма с моря", "Учебная пьеса · Вальс"),
}


def reference(index, path):
    """Ground truth before rendering. Three pitched parts, drums excluded."""
    song = SONGS[index]
    midi = mido.MidiFile(type=1, ticks_per_beat=960)
    events = compose(index)[0]
    for channel, part in enumerate(("lead", "bass", "pad")):
        track = midi.add_track(part)
        if channel == 0:
            track.append(mido.MetaMessage("time_signature", numerator=song.meter, denominator=4))
            track.append(mido.MetaMessage("set_tempo", tempo=mido.bpm2tempo(song.bpm)))
        queue = []
        for p, t, d, role, v in events:
            if role != part:
                continue
            queue.extend([(t, p, v), (t + d, p, 0)])
        last = 0
        for ms, p, v in sorted(queue, key=lambda x: (x[0], x[2])):
            tick = round(ms * song.bpm * 960 / 60000)
            track.append(
                mido.Message("note_on" if v else "note_off", channel=channel, note=p, velocity=int(v), time=tick - last)
            )
            last = tick
    midi.save(str(path))


def phrases(output, albums, downloads):
    script = Path(__file__).with_name("phrase_clips.mjs")
    clips = json.loads(subprocess.check_output(["node", str(script)]))
    choices = {}
    for song, case in clips.items():
        if song not in albums:
            continue
        choices[song] = {}
        for action, variant in case["arrangements"].items():
            name = f"{song}/phrase-{action}"
            downloads[name + ".mid"] = variant["midi"]
            (output / (name + ".mid")).write_bytes(base64.b64decode(variant["midi"]))
            (output / (name + ".mp3")).write_bytes(performance(case, action))
            choices[song][action] = variant["title"]
    return choices


def render(root, *, reuse=False):
    output = root / "listening"
    albums = {c["id"]: c for c in json.loads((root / "performances.json").read_text())}
    display = []
    for song, (title, caption) in TITLES.items():
        if song not in albums:
            continue
        case = albums[song]
        folder = output / song
        case["name"] = title
        if song in ALBUM:
            load(root / "open", song)
            subprocess.run(
                [
                    "ffmpeg",
                    "-loglevel",
                    "error",
                    "-y",
                    "-i",
                    str(root / "open" / (song + ".wav")),
                    "-map_metadata",
                    "-1",
                    "-b:a",
                    "96k",
                    str(folder / "source.mp3"),
                ],
                check=True,
            )
        else:
            index = next(i for i, s in enumerate(SONGS) if s.genre == song)
            reference(index, folder / "reference.mid")
            shutil.copyfile(PUBLIC / song / "mix.mp3", folder / "source.mp3")
        counts = {}
        for mode, arrangement in case["arrangements"].items():
            dst = folder / (mode + ".mp3")
            if not reuse or not dst.is_file():
                # Write a seek table to the actual file so Safari can seek accurately.
                subprocess.run(
                    [
                        "ffmpeg",
                        "-loglevel",
                        "error",
                        "-y",
                        "-i",
                        "pipe:0",
                        "-c:a",
                        "copy",
                        "-write_xing",
                        "1",
                        str(dst),
                    ],
                    input=performance(case, mode),
                    check=True,
                )
            counts[mode] = [arrangement[k] for k in ("right", "left")]
            print(song, mode, *counts[mode], flush=True)
        display.append(
            dict(
                id=song,
                title=title,
                artist=caption,
                original=song not in ALBUM,
                counts=counts,
                missing=case.get("missing", 0),
                windows=case.get("windows", 0),
                moved=case.get("moved", 0),
                duration=case["duration"] / 1000,
            )
        )
    template = Path(__file__).with_name("audition.html")
    downloads = {}
    for song, case in albums.items():
        if song not in TITLES:
            continue
        names = [m + ext for m in case["arrangements"] for ext in (".mid", ".musicxml")]
        if song not in ALBUM:
            names.append("reference.mid")
        for name in names:
            path = output / song / name
            downloads[song + "/" + name] = base64.b64encode(path.read_bytes()).decode("ascii")
    choices = phrases(output, albums, downloads)
    if template.exists():
        (output / "index.html").write_text(
            template.read_text()
            .replace("__PHRASES__", json.dumps(choices, ensure_ascii=False))
            .replace("__TRACKS__", json.dumps(display, ensure_ascii=False))
            .replace("__DOWNLOADS__", json.dumps(downloads))
        )
    shutil.copyfile(Path(__file__).with_name("CREDITS.md"), output / "CREDITS.md")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("root", type=Path)
    p.add_argument("--reuse", action="store_true", help="Only with the same performances.json and builds")
    args = p.parse_args()
    render(args.root, reuse=args.reuse)
