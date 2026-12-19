"""The only network boundary. No redirects, retries, browser keys or filesystem inputs."""

import fcntl
import getpass
import http.client
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

from .measure import metrics
from .protocol import REVISION, ceiling, request, validate

CAP = 5_000_000
ROOT = Path.home() / ".piano-astra-dev"
SERVICE = "net.piano-trainer.astra.dev"


def keychain():
    if sys.platform != "darwin" or Path.cwd() != Path.home() / "piano-trainer-dev":
        return None
    try:
        item = subprocess.run(
            ["/usr/bin/security", "find-generic-password", "-a", getpass.getuser(), "-s", SERVICE, "-w"],
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=8,
            check=True,
        )
    except (subprocess.SubprocessError, OSError):
        return None
    value = item.stdout.strip()
    return value if re.fullmatch(rb"sk-[A-Za-z0-9_.-]{12,500}", value) else None


def post(secret, payload):
    connection = http.client.HTTPSConnection("api.openai.com", timeout=85)
    try:
        connection.request(
            "POST",
            "/v1/responses",
            body=json.dumps(payload).encode(),
            headers={"Authorization": b"Bearer " + secret, "Content-Type": "application/json"},
        )
        res = connection.getresponse()
        if res.status != 200:
            return res.status, {}
        return 200, json.loads(res.read(512000))
    finally:
        connection.close()


def write(path, rows):
    tmp = path.with_suffix(".pending")
    with tmp.open("w") as f:
        json.dump(rows, f, separators=(",", ":"))
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)
    fd = os.open(path.parent, os.O_RDONLY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def execute(mode, i, *, consent=False, root=ROOT, candidates=None):
    if not consent:
        return {"status": "disabled"}
    secret = keychain()
    if not secret:
        return {"status": "key_unavailable"}
    payload = request(mode, i, candidates)

    def decoded(reply):
        result = validate(mode, i, reply)
        return {"result": result, **({"metrics": metrics(i, result)} if isinstance(result, list) else {})}

    return _submit(secret, payload, root, f"{REVISION}/{mode}/{i}", decoded, CAP)


def _submit(secret, payload, root, operation, decode, cap):
    return _batch(secret, root, [(operation, payload, decode)], cap)[operation]


def _batch(secret, root, jobs, cap):
    """One writer. Reserve the entire batch before up to three independent calls."""
    from concurrent.futures import ThreadPoolExecutor, as_completed

    if not 1 <= len(jobs) <= 3 or len({k for k, _, _ in jobs}) != len(jobs):
        raise ValueError("batch size or duplicate operation")
    root.mkdir(mode=0o700, exist_ok=True)
    ledger = root / "pilot.json"
    with (root / "lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return {k: {"status": "busy"} for k, _, _ in jobs}
        rows = json.loads(ledger.read_text()) if ledger.exists() else {}
        answer = {}
        pending = {}
        cost = sum(r["reserved"] for r in rows.values())
        blocked = any(r["status"] == "check_pricing" for r in rows.values())
        for key, payload, decode in jobs:
            if key in rows:
                answer[key] = {**rows[key], "cached": True}
                continue
            reserve = ceiling(payload)
            if blocked or cost + reserve > cap:
                answer[key] = {"status": "budget", "remaining": max(0, cap - cost)}
                continue
            cost += reserve
            pending[key] = (payload, decode, reserve)
            rows[key] = {"status": "unknown", "reserved": reserve}
        if not pending:
            return answer
        write(ledger, rows)
        with ThreadPoolExecutor(max_workers=len(pending)) as pool:
            futures = {pool.submit(_invoke, secret, *args): key for key, args in pending.items()}
            for future in as_completed(futures):
                key = futures[future]
                row = future.result()
                if row["status"] == "check_pricing":
                    row["reserved"] += max(0, cap - sum(r["reserved"] for r in rows.values()))
                rows[key] = answer[key] = row
                write(ledger, rows)
        return answer


def _invoke(secret, payload, decode, reserve):
    start = time.monotonic()
    row = {"status": "unknown", "reserved": reserve}
    try:
        status, response = post(secret, payload)
        row["http"] = status
        if status != 200:
            row["status"] = "http_error"
            return row
        tokens = response.get("usage", {})
        incoming, outgoing = tokens.get("input_tokens"), tokens.get("output_tokens")
        if type(incoming) is not int or type(outgoing) is not int or min(incoming, outgoing) < 0:
            raise ValueError("usage")
        row.update(input=incoming, output=outgoing)
        allowance = incoming * 20 + outgoing * 40
        if allowance > reserve:
            row.update(status="check_pricing")
            return row
        row["reserved"] = allowance
        if response.get("status") != "completed":
            raise ValueError("incomplete")
        chunks = [
            c["text"]
            for msg in response.get("output", [])
            if msg.get("type") == "message"
            for c in msg["content"]
            if c["type"] == "output_text"
        ]
        if len(chunks) != 1:
            raise ValueError("output")
        row.update(status="ok", **decode(json.loads(chunks[0])))
    except (ValueError, TypeError, KeyError, AttributeError, OverflowError):
        row["status"] = "invalid"
    except (OSError, http.client.HTTPException):
        row["status"] = "unknown"
    finally:
        row["seconds"] = round(time.monotonic() - start, 2)
    return row
