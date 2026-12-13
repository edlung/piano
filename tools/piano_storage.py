"""Offline-verified SQLite snapshots and conservative scratch-file inventory.

Scheduling is handled by tools.daily_snapshot. Queue must be idle. Restore always targets a new root.
A dry run never edits the live data. Keys and browser data are out of scope.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import sqlite3
import subprocess
import tempfile
import time
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path

COLUMNS = ("file_path", "job_path", "job_dir")
TREES = ("audio-import", "uploads", "generated")
FINAL = {"failed", "completed", "cancelled", "interrupted", "no_events_detected"}


def connect(path: Path) -> sqlite3.Connection:
    return sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=5)


def digest(path: Path) -> str:
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def resolved(value: str, root: Path) -> Path:
    p = Path(value)
    return (p if p.is_absolute() else root / p).resolve()


def inspect_database(db: Path, root: Path) -> int:
    with closing(connect(db)) as con:
        if con.execute("PRAGMA quick_check").fetchone()[0] != "ok":
            raise ValueError("SQLite integrity check failed")
        rows = con.execute("SELECT status,file_path,job_path,job_dir FROM audio_jobs").fetchall()
        for status, source, result, jobdir in rows:
            if status in ("queued", "processing", "prepared", "receiving"):
                raise ValueError("Wait for an idle queue")
            if status != "completed":
                continue
            for value in (source, result, jobdir):
                if not value or "://" in value:
                    continue
                p = resolved(value, root)
                if not p.is_relative_to(root / "storage") or not p.exists():
                    raise ValueError("Missing or external completed-job artifact")
            if result and str(result).endswith(".mid"):
                with resolved(result, root).open("rb") as stream:
                    if stream.read(4) != b"MThd":
                        raise ValueError("Unreadable MIDI")
        return len(rows)


def check(snapshot: Path, *, max_age: float | None = None) -> dict:
    info = json.loads((snapshot / "manifest.json").read_text())
    if max_age is not None and (time.time() - info["created"] > max_age * 3600):
        raise ValueError("Snapshot too old")
    name = Path(info["database"])
    if name.name != info["database"] or name.suffix != ".db" or f"storage/{name}" not in info["files"]:
        raise ValueError("Invalid database name in snapshot")
    for rel, hash_ in info["files"].items():
        if Path(rel).is_absolute() or ".." in Path(rel).parts:
            raise ValueError("Invalid path in snapshot")
        p = (snapshot / rel).resolve()
        if not p.is_relative_to(snapshot.resolve()) or not p.is_file() or digest(p) != hash_:
            raise ValueError("Invalid or missing snapshot artifact")
    return info


def restore(snapshot: Path, dest: Path) -> int:
    info = check(snapshot)
    dest = dest.resolve()
    if dest.exists() or dest.is_relative_to(snapshot.resolve()):
        raise ValueError("Restore requires a new directory outside the snapshot")
    dest.mkdir(mode=0o700, parents=True)
    for rel in info["files"]:
        path = dest / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(snapshot / rel, path)
    db = dest / "storage" / info["database"]
    old = Path(info["root"])
    with closing(sqlite3.connect(db)) as con, con:
        for field in COLUMNS:
            for key, value in con.execute(f"SELECT id,{field} FROM audio_jobs WHERE {field} IS NOT NULL").fetchall():
                if not value or "://" in value:
                    continue
                p = resolved(value, old)
                if not p.is_relative_to(old / "storage"):
                    raise ValueError("Refusing an external artifact path")
                con.execute(f"UPDATE audio_jobs SET {field}=? WHERE id=?", (str(dest / p.relative_to(old)), key))
    count = inspect_database(db, dest)
    if count != info["jobs"]:
        raise ValueError("Queue changed on restore")
    return count


def backup(db: Path, output: Path, *, include_git: bool = False) -> Path:
    db = db.resolve(strict=True)
    root = db.parent.parent
    if db.parent.name != "storage" or db.suffix != ".db" or output.resolve().is_relative_to(root):
        raise ValueError("Use a storage/*.db database and an external backup directory")
    output.mkdir(exist_ok=True, parents=True, mode=0o700)
    with tempfile.TemporaryDirectory(dir=output, prefix=".partial-") as tmp:
        tmpdir = Path(tmp)
        stage = tmpdir / "snapshot"
        store = stage / "storage"
        store.mkdir(parents=True, mode=0o700)
        with closing(connect(db)) as source, closing(sqlite3.connect(store / db.name)) as target:
            source.backup(target)
        count = inspect_database(store / db.name, root)
        for folder in TREES:
            base = db.parent / folder
            if not base.exists():
                continue
            if base.is_symlink():
                raise ValueError("Unexpected storage link")
            for p in base.rglob("*"):
                if p.is_symlink():
                    raise ValueError("Unexpected artifact link")
                if p.is_file():
                    to = stage / p.relative_to(root)
                    to.parent.mkdir(parents=True, exist_ok=True)
                    shutil.copy2(p, to)
        if include_git:
            subprocess.run(
                ["git", "bundle", "create", str(stage / "source.bundle"), "HEAD", "--branches"], cwd=root, check=True
            )
            subprocess.run(
                ["git", "bundle", "verify", str(stage / "source.bundle")], cwd=root, check=True, capture_output=True
            )
        info = {
            "created": time.time(),
            "root": str(root),
            "database": db.name,
            "jobs": count,
            "files": {str(p.relative_to(stage)): digest(p) for p in sorted(stage.rglob("*")) if p.is_file()},
        }
        (stage / "manifest.json").write_text(json.dumps(info, indent=2) + "\n")
        restore(stage, tmpdir / "restore-test")
        final = output / datetime.now(UTC).strftime("piano-%Y%m%d-%H%M%S-%f")
        stage.rename(final)
        return final


def scratch(db: Path, hours: int = 24, *, apply: bool = False) -> dict:
    """Only derived files in work/, never outputs, originals, or referenced files."""
    if hours < 24:
        raise ValueError("Minimum age is 24 hours")
    db = db.resolve(strict=True)
    if db.parent.name != "storage" or db.suffix != ".db":
        raise ValueError("Expected a storage/*.db database")
    root = db.parent.parent
    area = root / "storage/audio-import"
    if area.is_symlink():
        raise ValueError("Unexpected storage link")
    cutoff = time.time() - hours * 3600
    tally = {"files": 0, "bytes": 0, "deleted": 0}
    with closing(connect(db)) as con:
        rows = con.execute("SELECT status,file_path,job_path,job_dir FROM audio_jobs").fetchall()
        protected = {resolved(path, root) for row in rows for path in row[1:3] if path and "://" not in path}
        for status, _, _, path in rows:
            if status not in FINAL or not path:
                continue
            folder = resolved(path, root)
            if folder.parent != area:
                continue
            for p in folder.glob("attempt-*/work/**/*"):
                if (
                    p.is_symlink()
                    or p.resolve() != p
                    or not p.is_file()
                    or p.suffix.lower() not in {".wav", ".npy", ".tmp"}
                ):
                    continue
                stat = p.stat()
                if stat.st_mtime > cutoff or p in protected:
                    continue
                if con.execute(
                    "SELECT 1 FROM projects WHERE instr(data, ?) OR instr(data, ?) LIMIT 1",
                    (str(p.relative_to(root)), p.name),
                ).fetchone():
                    continue
                tally["files"] += 1
                tally["bytes"] += stat.st_size
                if apply:
                    if p.stat() != stat:
                        continue
                    p.unlink()
                    tally["deleted"] += 1
    return tally


def main():
    os.umask(0o077)
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    create = sub.add_parser("backup")
    create.add_argument("db", type=Path)
    create.add_argument("output", type=Path)
    create.add_argument("--include-git", action="store_true")
    verify = sub.add_parser("check")
    verify.add_argument("snapshot", type=Path)
    verify.add_argument("--max-age-hours", type=float, default=24)
    recover = sub.add_parser("restore")
    recover.add_argument("snapshot", type=Path)
    recover.add_argument("dest", type=Path)
    scan = sub.add_parser("scratch")
    scan.add_argument("db", type=Path)
    scan.add_argument("--hours", type=int, default=24)
    scan.add_argument("--apply", action="store_true")
    args = parser.parse_args()
    if args.command == "backup":
        print(backup(args.db, args.output, include_git=args.include_git))
    elif args.command == "check":
        print("verified", check(args.snapshot, max_age=args.max_age_hours)["jobs"], "jobs")
    elif args.command == "restore":
        print("restored", restore(args.snapshot, args.dest), "jobs")
    else:
        print(json.dumps(scratch(args.db, args.hours, apply=args.apply)))


if __name__ == "__main__":
    main()
