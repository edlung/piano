"""Check the current Git index in a temporary directory with no live database."""

from __future__ import annotations

import json
import os
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    env = os.environ.copy()
    env["PATH"] = f"{ROOT}/.venv/bin:/opt/homebrew/bin:/usr/local/bin:{env['PATH']}"
    # The index is a self-contained snapshot of just the files to release.
    subprocess.run(["git", "diff", "--exit-code", "--stat"], cwd=ROOT, check=True)
    with tempfile.TemporaryDirectory(prefix="piano-check-") as tmp:
        work = Path(tmp)
        subprocess.run(["git", "checkout-index", "--all", f"--prefix={work}/"], cwd=ROOT, check=True)
        for name in (".venv", "node_modules"):
            (work / name).symlink_to(ROOT / name, target_is_directory=True)
        env.update(
            APP_ENV="test",
            DATABASE_URL=f"sqlite:///{work}/storage/check.db",
            JOB_EXECUTOR="local",
            CELERY_ENABLED="0",
            RATE_LIMIT_ENABLED="0",
            PIANO_DEV_PREVIEW="0",
            E2E_PORT="4191",
            npm_config_offline="true",
        )
        # No model downloads or external recordings in this test environment.
        for name in ("http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY"):
            env[name] = "http://127.0.0.1:9"
        env["no_proxy"] = env["NO_PROXY"] = "127.0.0.1,localhost,::1"

        def run(*args: str, **extra: str) -> None:
            print("+", *args, flush=True)
            subprocess.run(args, cwd=work, check=True, env={**env, **extra})

        run("npm", "run", "typecheck")
        run("npm", "run", "build")
        # The deterministic manifest and all listed assets must match the staged build.
        built = work / "storage/static"
        files = json.loads((built / "precache-manifest.json").read_text())["files"]
        for name in [*files, "sw.js", "precache-manifest.json"]:
            if name == "/":
                continue
            asset = name.lstrip("/")
            if (built / asset).read_bytes() != (ROOT / "storage/static" / asset).read_bytes():
                raise SystemExit(f"Stale {asset}. Rebuild and stage storage/static.")
        weights = Path(env.get("PIANO_TRANSCRIPTION_MODEL_DIR", ROOT / "storage/models/piano_transcription"))
        if not (weights / "note_F1=0.9677_pedal_F1=0.9186.pth").is_file():
            raise SystemExit("Missing local piano model for the release check")
        run(
            ".venv/bin/python",
            "-m",
            "tools.check_piano_quality",
            PIANO_TRANSCRIPTION_MODEL_DIR=str(weights.resolve()),
            AUDIO_MODEL_DEVICE="cpu",
            AUDIO_MODEL_THREADS="4",
        )
        run("node", "tests/run-all.mjs")
        run(
            ".venv/bin/python",
            "-m",
            "pytest",
            "tests/",
            "-q",
            "-p",
            "no:warnings",
            AUDIO_TRANSCRIPTION_BACKEND="autocorr",
        )
        run("npm", "run", "test:e2e", "--", "--workers=2", f"--output={ROOT}/test-results/mini")


if __name__ == "__main__":
    main()
