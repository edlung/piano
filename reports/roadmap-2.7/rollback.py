"""Run both releases of the programme API against one disposable SQLite file."""

import asyncio
import io
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path


def step(root, phase):
    from workers.api import db
    from workers.api.routes_programmes import Delivery, exchange

    path = root / "test.db"
    assert path == db.SQLITE_PATH
    old = phase in ("create", "rollback")
    assert Path(db.__file__).is_relative_to(root) == old
    db._migrate_sqlite(path)
    item, row, hint, a, b = json.loads((root / "input.json").read_text())
    a.update(kind="flowWin", guide=5, anchor=a["first"], returnTo=dict(mode="part",first=0,last=1,hand="both"))
    key = item["id"]

    def send(owner="learner", **change):
        change["v26"] = True
        if not old:
            change["v27"] = True
        request = Delivery.model_validate(dict(v24=True, cursors={}, **change))
        result = asyncio.run(exchange(owner, request))
        assert not result.conflict
        return result

    if phase == "create":
        send(item={**item, "history": [row]})
    elif phase == "upgrade":
        send(item={**item, "revision": 1}, positions={}, fragments=[a])
        assert not send("other", positions={}).fragments
    elif phase == "rollback":
        prior = send(positions={})
        assert not prior.fragments
        assert prior.items[0].history[0].id == row["id"]
        send(item={**item, "revision": prior.items[0].revision, "steps": [hint]})
    elif phase == "return":
        prior = send(positions={})
        assert prior.fragments[key][0].uid == a["uid"]
        assert prior.items[0].steps[0].attempt == hint["attempt"]
        for marks in ([b, a], [a, b]):
            result = send(item={**item, "revision": prior.items[0].revision}, positions={}, fragments=marks)
            assert [e.uid for e in result.fragments[key]] == [a["uid"], b["uid"]]
            assert len(result.items[0].history) == len(result.items[0].steps) == 1
        assert not send("second", positions={}).fragments
    else:
        raise ValueError(phase)
    with sqlite3.connect(path) as c:
        assert c.execute("pragma integrity_check").fetchone()[0] == "ok"
    print("2.6" if old else "2.7", phase, "integrity and results OK", flush=True)


def check():
    repo = Path(__file__).resolve().parents[2]
    sys.path[:0] = [str(repo), str(repo / "tests")]
    from programmes24_test import fixtures, hint
    from programmes25_test import mark

    with tempfile.TemporaryDirectory(prefix="piano-rollback-") as d:
        root = Path(d).resolve()
        old = root / "older"
        payload = subprocess.check_output(["git", "archive", "--format=zip", "v2.6.0", "workers"], cwd=repo)
        with zipfile.ZipFile(io.BytesIO(payload)) as z:
            z.extractall(old)
        item, row = fixtures()
        values = [item, row, hint(row), mark(item, 0), mark(item, 1)]
        (root / "input.json").write_text(json.dumps(values))
        for phase, source in (("create", old), ("upgrade", repo), ("rollback", old), ("return", repo)):
            env = dict(
                os.environ,
                APP_ENV="test",
                PYTHONPATH=str(source),
                DATABASE_URL="sqlite:///" + str(root / "test.db"),
                PYTHONDONTWRITEBYTECODE="1",
            )
            subprocess.run([sys.executable, str(Path(__file__).resolve()), phase], env=env, cwd=root, check=True)


if __name__ == "__main__":
    if len(sys.argv) == 1:
        check()
    else:
        step(Path.cwd(), sys.argv[1])
