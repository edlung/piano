import json
import plistlib
import sqlite3
import time
from datetime import date
from pathlib import Path
from unittest.mock import patch

import pytest

from tools import daily_snapshot as daily
from workers.api.backup_status import snapshot_status


@pytest.fixture
def source(tmp_path):
    db = tmp_path / "piano-trainer/storage/piano.db"
    db.parent.mkdir(parents=True)
    with sqlite3.connect(db) as con:
        con.execute("CREATE TABLE audio_jobs(id,status,file_path,job_path,job_dir)")
    return db, tmp_path / ".piano-snapshots"


def test_retention_and_restore_checks(source):
    db, folder = source
    assert daily.run(db, folder) == "ok"
    assert daily.run(db, folder) == "verified-today"
    broken, _ = next(daily.managed(folder, db))
    (broken / "storage/piano.db").write_bytes(b"broken")
    special = folder / "piano-20010101-000000-123456"
    special.mkdir()
    for day in range(1, 10):
        assert daily.run(db, folder, today=date(2001, 1, day)) == "ok"
    rows = list(daily.managed(folder, db))
    assert sum(daily.healthy(p) for p, _ in rows) == 7
    assert len(rows) == 8 and special.is_dir() and broken.exists()
    with patch.object(Path, "home", return_value=folder.parent):
        assert snapshot_status(folder.parent / "dev") is None
        state = snapshot_status(db.parent.parent)
        assert state and state["state"] == "ok" and state["retained"] == 7
        with patch("time.time", return_value=time.time() + 40 * 3600):
            assert snapshot_status(db.parent.parent)["state"] == "stale"
    assert plistlib.loads(daily.agent(db.parent.parent, folder, db.name))["RunAtLoad"]


def test_capacity_and_queue_guard(source):
    db, folder = source
    with patch.object(daily, "FLOOR", 10**16):
        assert daily.run(db, folder) == "low-space"
    with sqlite3.connect(db) as con:
        con.execute("INSERT INTO audio_jobs(id,status) VALUES(1,'queued')")
    with pytest.raises(ValueError, match="idle queue"):
        daily.run(db, folder)
    assert json.loads((folder / "status.json").read_text())["state"] == "queue-active"
    assert not list(daily.managed(folder, db))
    with pytest.raises(ValueError):
        daily.run(db, db.parent / "copies")
