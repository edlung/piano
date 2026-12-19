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
    reserve = ceiling(payload)
    root.mkdir(mode=0o700, exist_ok=True)
    ledger = root / "pilot.json"
    operation = f"{REVISION}/{mode}/{i}"
    with (root / "lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            return {"status": "busy"}
        rows = json.loads(ledger.read_text()) if ledger.exists() else {}
        if operation in rows:
            return {**rows[operation], "cached": True}
        cost = sum(row["reserved"] for row in rows.values())
        if cost + reserve > CAP:
            return {"status": "budget", "remaining": CAP - cost}
        row = rows[operation] = {"status": "unknown", "reserved": reserve}
        write(ledger, rows)
        start = time.monotonic()
        try:
            status, response = post(secret, payload)
            row["http"] = status
            if status != 200:
                row["status"] = "http_error"
            else:
                tokens = response.get("usage", {})
                incoming, outgoing = tokens.get("input_tokens"), tokens.get("output_tokens")
                if type(incoming) is not int or type(outgoing) is not int or min(incoming, outgoing) < 0:
                    raise ValueError("usage")
                row.update(input=incoming, output=outgoing)
                # Double the entire reported input to conservatively include audio.
                allowance = incoming * 20 + outgoing * 40
                if allowance > reserve:
                    row.update(status="check_pricing", reserved=CAP - cost)
                else:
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
                    result = validate(mode, i, json.loads(chunks[0]))
                    row.update(status="ok", result=result)
                    if isinstance(result, list):
                        row["metrics"] = metrics(i, result)
        except (ValueError, TypeError, KeyError, AttributeError, OverflowError):
            row["status"] = "invalid"
        except (OSError, http.client.HTTPException):
            row["status"] = "unknown"
        finally:
            row["seconds"] = round(time.monotonic() - start, 2)
            write(ledger, rows)
        return row
