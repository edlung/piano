"""The only network boundary. No redirects, retries, browser keys or filesystem inputs."""

import getpass
import re
import subprocess
import sys
from pathlib import Path

from workers.astra.transport import batch, post

from .measure import metrics
from .protocol import REVISION, request, validate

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
    return batch(secret, root, jobs, cap, send=post)
