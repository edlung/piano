"""Opt-in cloud settings. No credential lookup in local or recorded example mode."""

import os
import re
from dataclasses import dataclass
from importlib.util import find_spec
from pathlib import Path


@dataclass(frozen=True)
class Options:
    mode: str
    level: int
    style: str
    span: int
    cents: int
    parts: bool = False

    @property
    def consent(self):
        return "charts-notes-v1" if self.mode == "studio" else "charts-v1"


def options(code):
    if not isinstance(code, str):
        return None
    m = re.fullmatch(
        r"astra-(vision|studio)-([012])-(flow|pulse|sparse)-([5-9]|1[0-2])-(50|100|200|500|1000|2500)(-parts)?", code
    )
    if not m:
        return None
    return Options(m[1], int(m[2]), m[3], int(m[4]), int(m[5]), bool(m[6]))


def limit():
    value = os.getenv("PIANO_ASTRA_BUDGET_CENTS", "")
    return int(value) * 10_000 if re.fullmatch(r"[1-9][0-9]{0,5}", value) else 0


def enabled(owner):
    return bool(
        owner
        and owner == os.getenv("PIANO_ASTRA_OWNER_ID")
        and limit()
        and find_spec("matplotlib")
        and os.getenv("PIANO_ASTRA_KEY_FILE")
    )


def credential(owner):
    if not enabled(owner):
        return None
    path = Path(os.environ["PIANO_ASTRA_KEY_FILE"])
    # A dedicated server secret outside all repositories. The experimental
    # login Keychain is deliberately not consulted by the HTTP worker.
    try:
        if not path.is_absolute() or path.is_symlink() or path.resolve().is_relative_to(Path.cwd().resolve()):
            return None
        if not path.is_file():
            return None
        with path.open("rb") as f:
            st = os.fstat(f.fileno())
            if st.st_uid != os.getuid() or st.st_mode & 0o077:
                return None
            value = f.read(520).strip()
    except (OSError, RuntimeError):
        return None
    return value if re.fullmatch(rb"sk-[A-Za-z0-9_.-]{12,500}", value) else None


def allowed(code, owner, headers, youtube):
    opt = options(code)
    return bool(
        opt
        and headers.get("x-piano-astra") == opt.consent
        and (not youtube or headers.get("x-piano-link-rights") == "confirmed")
        and credential(owner)
    )
