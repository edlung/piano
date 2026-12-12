"""Install the private Piano development preview on the Mac mini."""

from __future__ import annotations

import os
import plistlib
import secrets
import subprocess
import sys
from pathlib import Path

HOME = Path.home()
ROOT = Path(__file__).resolve().parents[1]
BIN = ROOT / ".venv" / "bin"
NODE = Path("/opt/homebrew/bin/node")
VITE = ROOT / "node_modules/vite/bin/vite.js"
WEB = [str(NODE), str(VITE), "build", "--config", "vite.mini.config.js"]
LOGS = ROOT / "storage" / "logs"
DOMAIN = f"gui/{os.getuid()}"
API = "net.piano-trainer.dev-api"
BUILDER = "net.piano-trainer.dev-build"


def install_agent(label: str, argv: list[str], settings: dict[str, str]) -> None:
    agents = HOME / "Library" / "LaunchAgents"
    agents.mkdir(exist_ok=True)
    path = agents / f"{label}.plist"
    env = {
        "PATH": f"{BIN}:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
        "HOME": str(HOME),
        "PYTHONUNBUFFERED": "1",
        **settings,
    }
    data = {
        "Label": label,
        "ProgramArguments": argv,
        "WorkingDirectory": str(ROOT),
        "EnvironmentVariables": env,
        "RunAtLoad": True,
        "KeepAlive": True,
        "ThrottleInterval": 10,
        "StandardOutPath": str(LOGS / f"{label}.log"),
        "StandardErrorPath": str(LOGS / f"{label}.err"),
    }
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(plistlib.dumps(data))
    tmp.chmod(0o600)
    tmp.replace(path)
    subprocess.run(["launchctl", "bootstrap", DOMAIN, str(path)], check=True)
    print("Started", label)


def main() -> None:
    if sys.platform != "darwin" or ROOT != HOME / "piano-trainer-dev":
        raise SystemExit("Run in the separate ~/piano-trainer-dev checkout on macOS.")
    if Path(sys.prefix).resolve() != ROOT / ".venv":
        raise SystemExit("Run with the development .venv/bin/python.")
    os.umask(0o077)
    LOGS.mkdir(exist_ok=True)
    for required in (VITE, NODE, ROOT / "storage/models/piano_transcription"):
        if not required.exists():
            raise SystemExit(f"Missing {required}")
    # Only the two development agents belong to this installer.
    for label in (BUILDER, API):
        subprocess.run(["launchctl", "bootout", f"{DOMAIN}/{label}"], capture_output=True)
    subprocess.run(WEB, cwd=ROOT, check=True)
    host = "vardaheis-mac-mini.tail12766b.ts.net"
    env = {
        "APP_ENV": "development",
        "PIANO_DEV_PREVIEW": "1",
        "DATABASE_URL": "sqlite:///storage/piano-dev.db",
        "JOB_EXECUTOR": "local",
        "CELERY_ENABLED": "0",
        "CORS_ORIGINS": f"https://{host}:9444,http://127.0.0.1:5173,http://127.0.0.1:4174",
        "AUDIO_MODEL_DEVICE": "cpu",
        "AUDIO_MODEL_THREADS": "4",
        "OMP_NUM_THREADS": "4",
        "OPENBLAS_NUM_THREADS": "4",
    }
    # Independent dev sessions. Never copy or read the production .env.
    previous = HOME / "Library" / "LaunchAgents" / f"{API}.plist"
    if previous.is_file():
        env["SECRET_KEY"] = plistlib.loads(previous.read_bytes())["EnvironmentVariables"]["SECRET_KEY"]
    else:
        env["SECRET_KEY"] = secrets.token_urlsafe(48)
    api = [
        str(BIN / "python"),
        "-m",
        "uvicorn",
        "workers.api.main:app",
        "--host",
        "127.0.0.1",
        "--port",
        "4174",
        "--reload",
        "--reload-dir",
        "workers",
        "--log-level",
        "warning",
    ]
    install_agent(BUILDER, [*WEB, "--watch"], {})
    install_agent(API, api, env)


if __name__ == "__main__":
    main()
