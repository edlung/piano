import asyncio
import json
import os
import sqlite3
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import Response

from tools.piano_storage import backup, check, restore, scratch
from workers.api import main
from workers.api.host_capacity import capacity, model_slot
from workers.audio_analysis.managed_process import JobCancelled


@pytest.mark.asyncio
async def test_priority_queue_and_cancel(tmp_path):
    order = []

    async def run(name, priority):
        async with model_slot(lambda: False, directory=tmp_path, priority=priority):
            order.append(name)
            await asyncio.sleep(0.05)

    async with model_slot(lambda: False, directory=tmp_path, priority=False):
        first = asyncio.create_task(run("dev", False))
        second = asyncio.create_task(run("prod", True))
        await asyncio.sleep(0.02)
        assert not order
        with pytest.raises(JobCancelled):
            async with model_slot(lambda: True, directory=tmp_path):
                pytest.fail("cancelled work must not run")
    await asyncio.wait_for(asyncio.gather(first, second), 3)
    assert order == ["prod", "dev"]


@pytest.mark.asyncio
async def test_local_health_ignores_broker_and_notices_stopped_executor():
    with (
        patch.object(main, "JOB_EXECUTOR", "local"),
        patch.object(main, "db_health", AsyncMock(return_value={"status": "ok"})),
        patch.object(main, "db_queue_snapshot", AsyncMock(return_value={"queued": 1, "oldestSeconds": 10})),
        patch.object(main, "uses_local_executor", return_value=True),
        patch.object(main.local_executor, "status", return_value={"running": False}),
        patch.object(main, "celery_available", AsyncMock(side_effect=AssertionError)),
    ):
        response = Response()
        assert (await main.health(response))["celery"]["status"] == "disabled"
        assert response.status_code == 200
        data = await main.ready(response)
        assert data["queue"]["oldestSeconds"] == 10
        assert response.status_code == 503


def test_sqlite_copy_and_safe_scratch(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("PIANO_DISK_RESERVE_MB", str(2**40))
    assert not capacity(tmp_path)["available"]
    root = tmp_path / "dev"
    db = root / "storage/piano-dev.db"
    folder = db.parent / "audio-import/job"
    work = folder / "attempt-1/work"
    work.mkdir(parents=True)
    midi = work.parent / "output.mid"
    midi.write_bytes(b"MThd-test")
    original = folder / "song.wav"
    original.write_bytes(b"audio")
    with sqlite3.connect(db) as conn:
        conn.execute("CREATE TABLE audio_jobs (id,status,file_path,job_path,job_dir)")
        conn.execute("CREATE TABLE projects (data)")
        conn.execute("INSERT INTO audio_jobs VALUES(1,'completed',?,?,?)", (str(original), str(midi), str(folder)))
        conn.execute("INSERT INTO projects VALUES('reference.wav')")
        conn.commit()
        copy = backup(db, tmp_path / "copies")
        assert check(copy)["jobs"] == 1
        recovered = tmp_path / "recover"
        assert restore(copy, recovered) == 1
        assert (recovered / midi.relative_to(root)).read_bytes() == midi.read_bytes()
        with pytest.raises(ValueError):
            restore(copy, root)
        manifest = copy / "manifest.json"
        original_manifest = manifest.read_text()
        info = json.loads(original_manifest)
        info["database"] = "../../outside.db"
        manifest.write_text(json.dumps(info))
        with pytest.raises(ValueError):
            restore(copy, tmp_path / "unsafe")
        manifest.write_text(original_manifest)
        (copy / midi.relative_to(root)).write_bytes(b"invalid")
        with pytest.raises(ValueError):
            check(copy)
        for name in ["unused.wav", "reference.wav"]:
            file = work / name
            file.write_bytes(b"data")
            os.utime(file, (1, 1))
        assert scratch(db) == {"files": 1, "deleted": 0, "bytes": 4}
        conn.execute("UPDATE audio_jobs SET status='processing'")
        conn.commit()
        assert scratch(db, apply=True)["files"] == 0
        with pytest.raises(ValueError):
            backup(db, tmp_path / "copies")
        conn.execute("UPDATE audio_jobs SET status='completed'")
        conn.commit()
        assert scratch(db, apply=True)["deleted"] == 1
        assert scratch(db, apply=True)["deleted"] == 0
        assert original.exists() and midi.exists() and (work / "reference.wav").exists()
    conn.close()
