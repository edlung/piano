import json
import os
import shutil
import sqlite3
import sys
from datetime import date
from pathlib import Path

import pytest

from tools import offsite_copy as offsite
from tools.piano_storage import check, restore

pytestmark = pytest.mark.skipif(not shutil.which("rsync"), reason="rsync is not installed")

# Stands in for the sqlite3 program of macOS.
SQLITE = """#!{python}
import re, sqlite3, sys
flag, source, _, command = sys.argv[1:]
assert flag == "-readonly"
target = re.fullmatch(r"\\.backup '(.+)'", command)[1]
sqlite3.connect(source).backup(sqlite3.connect(target))
"""


@pytest.fixture
def server(tmp_path, monkeypatch):
    root = tmp_path / "piano trainer"
    song = root / "storage/audio-import/job-1/song.mid"
    song.parent.mkdir(parents=True)
    song.write_bytes(b"MThd and the rest")
    with sqlite3.connect(root / "storage/piano.db") as con:
        con.execute("CREATE TABLE audio_jobs(id,status,file_path,job_path,job_dir)")
        con.execute("INSERT INTO audio_jobs VALUES(1,'completed',NULL,?,?)", (str(song), str(song.parent)))
    program = tmp_path / "bin/sqlite3"
    program.parent.mkdir()
    program.write_text(SQLITE.format(python=sys.executable))
    program.chmod(0o755)
    monkeypatch.setenv("PATH", f"{program.parent}:{os.environ['PATH']}")
    monkeypatch.setattr(offsite, "FLOOR", 0)
    return root, tmp_path / "copies"


def take(server, day=None):
    root, folder = server
    return offsite.run(None, str(root), "piano.db", folder, today=day and date(2001, 1, day))


def copies(server):
    root, folder = server
    return [path for path, _ in offsite.managed(folder, str(root), "piano.db")]


def test_a_copy_outlives_the_server(server, tmp_path):
    root, folder = server
    assert take(server) == "ok"
    assert take(server) == "verified-today"
    assert folder.stat().st_mode & 0o077 == 0
    shutil.rmtree(root)
    (made,) = copies(server)
    assert check(made)["jobs"] == 1
    assert restore(made, tmp_path / "new") == 1
    assert (tmp_path / "new/storage/audio-import/job-1/song.mid").read_bytes() == b"MThd and the rest"
    assert not list(folder.glob(".partial-*"))


def test_unchanged_files_are_shared_and_old_copies_leave(server, monkeypatch):
    monkeypatch.setattr(offsite, "KEEP", 3)
    mine = server[1] / "piano-20010101-000000-123456"
    for day in range(1, 6):
        assert take(server, day) == "ok"
        mine.mkdir(exist_ok=True)
    kept = copies(server)
    assert len(kept) == 3 and mine.is_dir()
    songs = [path / "storage/audio-import/job-1/song.mid" for path in kept]
    assert len({song.stat().st_ino for song in songs}) == 1

    # A damaged file must not travel into the next copy.
    songs[0].write_bytes(b"MThd damaged, same")
    assert take(server, 7) == "ok"
    newest = copies(server)[0]
    assert offsite.healthy(newest)
    assert (newest / "storage/audio-import/job-1/song.mid").read_bytes() == b"MThd and the rest"


def test_a_running_import_and_a_lost_file_make_no_copy(server):
    root, folder = server
    with sqlite3.connect(root / "storage/piano.db") as con:
        con.execute("INSERT INTO audio_jobs(id,status) VALUES(2,'processing')")
    assert take(server) == "queue-active"
    with sqlite3.connect(root / "storage/piano.db") as con:
        con.execute("DELETE FROM audio_jobs WHERE id=2")
    (root / "storage/audio-import/job-1/song.mid").unlink()
    with pytest.raises(ValueError, match="Missing"):
        take(server)
    assert json.loads((folder / "status.json").read_text())["state"] == "failed"
    assert copies(server) == [] and offsite.overdue(folder)


def test_no_room_and_a_silent_server(server, monkeypatch):
    monkeypatch.setattr(offsite, "FLOOR", 10**16)
    assert take(server) == "low-space"
    monkeypatch.setattr(offsite, "SSH", ("sh", "-c", "exit 255", "--"))
    assert offsite.run("mac", str(server[0]), "piano.db", server[1]) == "unreachable"
    with pytest.raises(ValueError):
        offsite.run(None, "relative", "piano.db", server[1])
    os.chmod(server[1], 0o755)
    with pytest.raises(PermissionError):
        take(server)


def test_nothing_is_left_on_the_server(server, tmp_path, monkeypatch):
    spare = tmp_path / "tmp"
    spare.mkdir()
    monkeypatch.setenv("TMPDIR", str(spare))
    before = sorted(p for p in Path(server[0]).rglob("*"))
    assert take(server) == "ok"
    assert not list(spare.iterdir())
    assert sorted(p for p in Path(server[0]).rglob("*")) == before
