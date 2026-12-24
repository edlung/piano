"""Daily verified copy of the Mac mini library on ANOTHER computer.

Runs on the computer that keeps the copy and only reads from the server: the
database through SQLite's own backup, the recordings through rsync.  Snapshots
have the format of tools.piano_storage, so its `check` and `restore` work here.
Unchanged files are hard links to the previous verified copy.
"""

from __future__ import annotations

import argparse
import fcntl
import json
import os
import re
import shlex
import shutil
import sqlite3
import subprocess
import tempfile
import time
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path, PurePosixPath

from tools.piano_storage import TREES, check, digest, restore

NAME = re.compile(r"piano-\d{8}-\d{6}-\d{6}")
KEEP = 14
FLOOR = 2 * 1024**3
STALE_DAYS = 3
SSH = ("ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15")


class Unreachable(Exception):
    """The server is switched off or out of the network: an ordinary evening."""


def remote(host: str | None, script: str, **options) -> subprocess.CompletedProcess:
    """`host` is None only in the tests: the same script, on this computer."""
    command = [*SSH, host, script] if host else ["sh", "-c", script]
    done = subprocess.run(command, stderr=subprocess.PIPE, **options)
    if host and done.returncode == 255:
        raise Unreachable(done.stderr.decode(errors="replace").strip())
    if done.returncode:
        raise RuntimeError(done.stderr.decode(errors="replace").strip() or "The server refused the command")
    return done


def managed(folder: Path, root: str, database: str):
    """Own verified copies of this very database, the newest first."""
    for path in sorted(folder.iterdir(), reverse=True):
        if not NAME.fullmatch(path.name) or path.is_symlink() or not path.is_dir():
            continue
        try:
            if (path / ".verified").read_text() != digest(path / "manifest.json"):
                continue
            info = json.loads((path / "manifest.json").read_bytes())
            if (info["root"], info["database"]) == (root, database):
                yield path, info["created"]
        except (OSError, KeyError, ValueError, TypeError):
            continue


def healthy(path: Path) -> bool:
    try:
        check(path)
        return True
    except (OSError, KeyError, ValueError, TypeError):
        return False


def fetch(host: str | None, root: str, database: str, store: Path, previous: Path | None) -> None:
    source = shlex.quote(f"{root}/storage/{database}")
    # The image is made in a private temporary file there and leaves no trace.
    script = (
        f"umask 077; t=$(mktemp) || exit 1; trap 'rm -f \"$t\"' EXIT; "
        f'sqlite3 -readonly {source} ".timeout 5000" ".backup \'$t\'" && cat "$t"'
    )
    with (store / database).open("wb") as image:
        remote(host, script, stdout=image)
    present = remote(
        host,
        f"cd {shlex.quote(root + '/storage')} && for d in {' '.join(TREES)}; do [ -d $d ] && echo $d; done; true",
        stdout=subprocess.PIPE,
    )
    for tree in present.stdout.decode().split():
        command = ["rsync", "-a", "--no-links", "--chmod=u=rwX,go="]
        if host:
            command += ["-e", shlex.join(SSH)]
        if previous and (previous / "storage" / tree).is_dir():
            command.append(f"--link-dest={previous / 'storage' / tree}")
        address = f"{host}:" if host else ""
        subprocess.run([*command, f"{address}{root}/storage/{tree}/", f"{store / tree}/"], check=True)


def size_of(host: str | None, root: str) -> int:
    script = f"cd {shlex.quote(root + '/storage')} && du -sk {' '.join(TREES)} *.db 2>/dev/null; true"
    lines = remote(host, script, stdout=subprocess.PIPE).stdout.decode().splitlines()
    return sum(int(line.split()[0]) for line in lines) * 1024


def copy(host: str | None, root: str, database: str, folder: Path, previous: Path | None) -> dict:
    with tempfile.TemporaryDirectory(dir=folder, prefix=".partial-") as tmp:
        stage = Path(tmp) / "snapshot"
        store = stage / "storage"
        store.mkdir(parents=True, mode=0o700)
        fetch(host, root, database, store, previous)
        with closing(sqlite3.connect(store / database)) as con:
            jobs = con.execute("SELECT count(*) FROM audio_jobs").fetchone()[0]
        info = {
            "created": time.time(),
            "root": root,
            "database": database,
            "jobs": jobs,
            "files": {str(p.relative_to(stage)): digest(p) for p in sorted(stage.rglob("*")) if p.is_file()},
        }
        manifest = stage / "manifest.json"
        manifest.write_text(json.dumps(info, indent=2) + "\n")
        # Proof that it is of use: a trial restore checks SQLite, every job's
        # files and the MIDI headers. A running import fails here, for later.
        restore(stage, Path(tmp) / "restore-test")
        (stage / ".verified").write_text(digest(manifest))
        stage.rename(folder / datetime.now(UTC).strftime("piano-%Y%m%d-%H%M%S-%f"))
        return info


def run(host: str | None, root: str, database: str, folder: Path, *, today=None) -> str:
    if not PurePosixPath(root).is_absolute() or Path(database).name != database or not database.endswith(".db"):
        raise ValueError("Expected the absolute path of the installation and the name of its *.db")
    folder = folder.resolve()
    folder.mkdir(mode=0o700, parents=True, exist_ok=True)
    if folder.stat().st_uid != os.getuid() or folder.stat().st_mode & 0o077:
        raise PermissionError("Private directory required")
    with (folder / ".lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return "busy"
        latest = next(managed(folder, root, database), None)
        whole = bool(latest) and healthy(latest[0])
        today = today or datetime.now().date()
        if whole and datetime.fromtimestamp(latest[1]).date() == today:
            return "verified-today"
        info = {"checked": time.time(), "last": latest[1] if latest else None, "state": "failed"}
        try:
            # Room for the files and for their trial restore.
            if shutil.disk_usage(folder).free < FLOOR + 2 * size_of(host, root):
                info["state"] = "low-space"
                return "low-space"
            made = copy(host, root, database, folder, latest[0] if whole else None)
            info.update(state="ok", last=made["created"], jobs=made["jobs"])
            for path, _ in list(managed(folder, root, database))[KEEP:]:
                shutil.rmtree(path)
            return "ok"
        except Unreachable as error:
            info.update(state="unreachable", reason=str(error))
            return "unreachable"
        except Exception as error:
            info["reason"] = str(error)
            if str(error) == "Wait for an idle queue":
                info["state"] = "queue-active"
                return "queue-active"
            raise
        finally:
            with tempfile.NamedTemporaryFile(mode="w", dir=folder, delete=False) as status:
                json.dump(info, status)
            os.replace(status.name, folder / "status.json")


def overdue(folder: Path) -> bool:
    last = json.loads((folder / "status.json").read_text())["last"]
    return not last or time.time() - last > STALE_DAYS * 86400


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host", help="SSH name of the Mac mini")
    parser.add_argument("root", help="absolute path of the installation there")
    parser.add_argument("folder", type=Path, help="private directory for the copies here")
    parser.add_argument("--database", default="piano.db")
    args = parser.parse_args()
    os.umask(0o077)
    outcome = run(args.host, args.root, args.database, args.folder)
    print(outcome)
    # One evening without the server is no failure; several days without a copy are.
    if outcome == "low-space" or (outcome in ("unreachable", "queue-active") and overdue(args.folder)):
        raise SystemExit(1)
