"""Fixed endpoint, no retries. Reserve charges atomically before dispatch."""

import fcntl
import http.client
import json
import os
import time


def ceiling(payload):
    # Microdollars. Count even a cache write, a full token per byte of ASCII
    # instruction/schema, at least 1200 per WAV and 4096 for each lab PNG.
    content = payload["input"][0]["content"]
    units = 1024 + len(json.dumps(payload["text"])) + len(content[0]["text"].encode())
    for part in content[1:]:
        if part["type"] == "input_image":
            units += 4096
        elif part["type"] == "input_audio":
            # Upper bound at 20 tokens/s for the fixed 16 kHz mono s16 WAVs.
            units += max(1200, len(part["audio_url"]) // 1600 + 1)
        else:
            raise ValueError("Unexpected content")
    if units > 24000:
        raise ValueError("Oversized experiment")
    return units * 20 + payload["max_output_tokens"] * 40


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


def batch(secret, root, jobs, cap, *, send=post, retain=True, allocation=None):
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
        if allocation is not None:
            prefix, limit = allocation
            if not prefix or any(not k.startswith(prefix) for k, _, _ in jobs):
                raise ValueError("operation outside budget")
            own = sum(r["reserved"] for k, r in rows.items() if k.startswith(prefix))
            cap = min(cap, cost + max(0, limit - own))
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
            futures = {pool.submit(_invoke, secret, *args, send): key for key, args in pending.items()}
            for future in as_completed(futures):
                key = futures[future]
                row = future.result()
                if row["status"] == "check_pricing":
                    row["reserved"] += max(0, cap - sum(r["reserved"] for r in rows.values()))
                answer[key] = row
                rows[key] = row if retain else {k: v for k, v in row.items() if k != "result"}
                write(ledger, rows)
        return answer


def _invoke(secret, payload, decode, reserve, send):
    start = time.monotonic()
    row = {"status": "unknown", "reserved": reserve}
    try:
        status, response = send(secret, payload)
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
