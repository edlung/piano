"""Install this checkout as a launch agent (run using its virtualenv Python)."""

from __future__ import annotations

import os
import plistlib
import subprocess
from pathlib import Path


def main() -> None:
    root = Path(__file__).resolve().parent.parent
    env = {}
    for line in (root / ".env").read_text().splitlines():
        if line.strip() and not line.lstrip().startswith("#") and "=" in line:
            key, value = line.split("=", 1)
            env[key.strip()] = value.strip().strip("\"'")
    env.update(
        {
            "PATH": f"{root / '.venv/bin'}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
            "APP_ENV": "production",
            "JOB_EXECUTOR": "local",
            "RATE_LIMIT_ENABLED": "1",
            "AUDIO_MODEL_THREADS": "4",
            "AUDIO_MODEL_DEVICE": "cpu",
            "OMP_NUM_THREADS": "4",
            "OPENBLAS_NUM_THREADS": "4",
            "PYTHONUNBUFFERED": "1",
        }
    )
    python = str(root / ".venv/bin/python")
    # Ask the server's own rule while the current service still runs: a refused
    # key would replace it with one that launchd restarts for ever.
    asked = subprocess.run([python, "-c", "import workers.api.auth"], cwd=root, env=env, capture_output=True, text=True)
    if asked.returncode:
        reason = asked.stderr.strip().splitlines() or ["The server could not be loaded."]
        raise SystemExit(f"{reason[-1]}\nNothing was changed: the installed service keeps its settings.")
    logs = root / "storage/logs"
    logs.mkdir(parents=True, exist_ok=True)
    label = "net.piano-trainer.server"
    path = Path.home() / "Library/LaunchAgents" / f"{label}.plist"
    path.parent.mkdir(parents=True, exist_ok=True)
    config = {
        "Label": label,
        "ProgramArguments": [
            python,
            "-m",
            "uvicorn",
            "workers.api.main:app",
            "--host",
            "127.0.0.1",
            "--port",
            "4173",
        ],
        "WorkingDirectory": str(root),
        "EnvironmentVariables": env,
        "RunAtLoad": True,
        "KeepAlive": True,
        "ThrottleInterval": 5,
        "StandardOutPath": str(logs / "server.log"),
        "StandardErrorPath": str(logs / "server-error.log"),
    }
    domain = f"gui/{os.getuid()}"
    subprocess.run(["launchctl", "bootout", f"{domain}/{label}"], capture_output=True)
    path.write_bytes(plistlib.dumps(config))
    path.chmod(0o600)
    subprocess.run(["launchctl", "bootstrap", domain, str(path)], check=True)
    print(f"Installed {label} at {root}")


if __name__ == "__main__":
    main()
