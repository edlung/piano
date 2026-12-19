"""The key that signs sessions: production takes a private one or does not start."""

import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

from workers.api.auth import PUBLISHED_KEYS, signing_key

ROOT = Path(__file__).resolve().parent.parent
PRIVATE = "3f1c" * 16
EXAMPLES = (
    ".env.example",
    ".env.prod.example",
    ".env.prod.ci.example",
    ".github/workflows/test.yml",
    "playwright.config.js",
)


@pytest.mark.parametrize("key", [None, "", "  ", *sorted(PUBLISHED_KEYS), " change-me-in-production\n"])
def test_production_refuses_a_missing_or_published_key(key):
    with pytest.raises(RuntimeError, match="SECRET_KEY"):
        signing_key(key, "production")


def test_a_private_key_is_taken_as_it_is():
    assert signing_key(PRIVATE, "production") == PRIVATE
    assert signing_key(PRIVATE + " ", "production") == PRIVATE + " ", "tokens already signed stay valid"


def test_development_needs_no_key():
    assert signing_key(None, "development") in PUBLISHED_KEYS
    assert signing_key("change-me-in-production", "development") == "change-me-in-production"
    assert signing_key("e2e-secret-not-for-production", "test") == "e2e-secret-not-for-production"


def test_every_key_printed_in_the_repository_is_on_the_list():
    printed = {
        key
        for name in EXAMPLES
        for key in re.findall(r"""SECRET_KEY\s*[=:]\s*["']?([\w-]+)""", (ROOT / name).read_text())
    }
    assert "change-me-in-production" in printed, "the pattern still finds the examples"
    assert printed <= PUBLISHED_KEYS, "add the new placeholder to PUBLISHED_KEYS"


def _environment(tmp_path, **settings):
    path = {"PATH": os.environ["PATH"], "DATABASE_URL": f"sqlite:///{tmp_path / 'piano.db'}", "JOB_EXECUTOR": "local"}
    return {**path, **settings}


@pytest.mark.parametrize(("key", "starts"), [("change-me-in-production", False), (PRIVATE, True)])
def test_the_server_itself_refuses(tmp_path, key, starts):
    asked = subprocess.run(
        [sys.executable, "-c", "import workers.api.main"],
        cwd=ROOT,
        env=_environment(tmp_path, APP_ENV="production", SECRET_KEY=key),
        capture_output=True,
        text=True,
    )
    assert (asked.returncode == 0) is starts, asked.stderr
    assert ("SECRET_KEY is a placeholder" in asked.stderr) is not starts


@pytest.mark.parametrize(("key", "installed"), [("change-me-in-production", False), (PRIVATE, True)])
def test_the_mac_installer_leaves_the_running_service_alone(tmp_path, key, installed):
    checkout, home, calls = tmp_path / "checkout", tmp_path / "home", tmp_path / "calls"
    (checkout / "tools").mkdir(parents=True)
    home.mkdir()
    shutil.copy(ROOT / "tools/install-macos-service.py", checkout / "tools")
    (checkout / "workers").symlink_to(ROOT / "workers")
    (checkout / ".venv").symlink_to(sys.prefix)
    (checkout / ".env").write_text(f"SECRET_KEY={key}\nDATABASE_URL=sqlite:///{tmp_path / 'piano.db'}\n")
    launchctl = tmp_path / "bin/launchctl"
    launchctl.parent.mkdir()
    launchctl.write_text(f'#!/bin/sh\necho "$1" >> "{calls}"\n')
    launchctl.chmod(0o755)

    ran = subprocess.run(
        [sys.executable, str(checkout / "tools/install-macos-service.py")],
        env={"PATH": f"{launchctl.parent}:{os.environ['PATH']}", "HOME": str(home)},
        capture_output=True,
        text=True,
    )
    assert (ran.returncode == 0) is installed, ran.stderr
    assert calls.exists() is installed, "launchctl is asked only once the key is accepted"
    assert bool(list(home.rglob("*.plist"))) is installed
    if not installed:
        assert "SECRET_KEY is a placeholder" in ran.stderr
