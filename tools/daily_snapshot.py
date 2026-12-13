"""Local user LaunchAgent for verified, rotating snapshots of one Piano database."""

from __future__ import annotations

import argparse
import fcntl
import json
import os
import plistlib
import re
import shutil
import tempfile
import time
from datetime import datetime
from pathlib import Path

from tools.piano_storage import TREES, backup, check, digest, inspect_database

LABEL = "net.piano-trainer.snapshot"
NAME = re.compile(r"piano-\d{8}-\d{6}-\d{6}")
KEEP = 7
FLOOR = 5 * 1024**3


def write_json(path: Path, data: dict):
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as buf:
        json.dump(data, buf)
        buf.flush()
        os.fsync(buf.fileno())
    os.replace(buf.name, path)


def managed(folder: Path, db: Path):
    for p in sorted(folder.iterdir(), reverse=True):
        if not NAME.fullmatch(p.name) or p.is_symlink() or not p.is_dir():
            continue
        marker = p / ".verified"
        manifest = p / "manifest.json"
        if not marker.is_file() or marker.is_symlink() or manifest.is_symlink():
            continue
        try:
            if marker.read_text() != digest(manifest):
                continue
            meta = json.loads(manifest.read_bytes())
            if (Path(meta["root"]) / "storage" / meta["database"]) != db:
                continue
            yield p, meta["created"]
        except (OSError, KeyError, ValueError, TypeError):
            continue


def healthy(path: Path):
    try:
        check(path)
        return True
    except (OSError, KeyError, ValueError, TypeError):
        return False


def required_bytes(db: Path):
    total = db.stat().st_size
    for directory in TREES:
        for p in (db.parent / directory).rglob("*"):
            if not p.is_symlink() and p.is_file():
                total += p.stat().st_size
    wal = db.with_name(db.name + "-wal")
    if wal.exists():
        total += wal.stat().st_size
    # Include staging and independent restore, SQLite growth, and the import reserve.
    return FLOOR + 2 * total + 128 * 1024**2


def run(db: Path, folder: Path, *, today=None):
    db = db.resolve(strict=True)
    folder = folder.resolve()
    if folder.is_relative_to(db.parent.parent) or db.suffix != ".db" or db.parent.name != "storage":
        raise ValueError("Use a dedicated external directory")
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    if folder.stat().st_uid != os.getuid() or folder.stat().st_mode & 0o077:
        raise PermissionError("Private directory required")
    status = folder / "status.json"
    with (folder / ".lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return "busy"
        today = today or datetime.now().date()
        latest = next(managed(folder, db), None)
        if latest and datetime.fromtimestamp(latest[1]).date() == today and healthy(latest[0]):
            return "verified-today"
        info = {"checked": time.time(), "last": latest[1] if latest else None, "state": "checking"}
        try:
            if shutil.disk_usage(folder).free < required_bytes(db):
                info["state"] = "low-space"
                return "low-space"
            inspect_database(db, db.parent.parent)
            # backup() restores to an isolated directory and checks the SQLite
            # image and referenced artifacts before it publishes the snapshot.
            snap = backup(db, folder)
            meta = check(snap, max_age=1)
            (snap / ".verified").write_text(digest(snap / "manifest.json"))
            info.update(last=meta["created"], jobs=meta["jobs"])
            verified = 0
            for p, _ in managed(folder, db):
                if healthy(p):
                    verified += 1
                    if verified > KEEP:
                        shutil.rmtree(p)
            info.update(state="ok", retained=min(KEEP, verified))
            return "ok"
        except Exception as error:
            info["state"] = "queue-active" if str(error) == "Wait for an idle queue" else "failed"
            raise
        finally:
            write_json(status, info)


def agent(root: Path, folder: Path, database: str):
    return plistlib.dumps(
        {
            "Label": LABEL,
            "RunAtLoad": True,
            "StartInterval": 3600,
            "WorkingDirectory": str(root),
            "ProcessType": "Background",
            "ProgramArguments": [
                str(root / ".venv/bin/python"),
                "-m",
                "tools.daily_snapshot",
                str(root / "storage" / database),
                str(folder),
            ],
            "Umask": 0o077,
        }
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("db", type=Path)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--plist", type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    if args.plist:
        with args.plist.open("xb") as stream:
            stream.write(agent(args.db.resolve().parent.parent, args.folder.resolve(), args.db.name))
    else:
        outcome = run(args.db, args.folder)
        print(outcome)
        if outcome == "low-space":
            raise SystemExit(1)
