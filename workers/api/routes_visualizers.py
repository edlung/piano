"""Routes for local desktop MIDI visualizers."""

from __future__ import annotations

import os
import platform
import subprocess
from pathlib import Path

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import BaseModel


router = APIRouter(prefix="/api")

DEFAULT_NEOTHESIA_APP = Path("/Applications/Neothesia.app")
LOCAL_NEOTHESIA_APP = Path("tools/neothesia/Neothesia.app")
OUTPUT_DIR = Path("storage/visualizer")


class VisualizerOpenResponse(BaseModel):
    ok: bool
    visualizer: str
    opened: bool
    midiPath: str
    appPath: str


@router.post("/visualizers/neothesia/open", response_model=VisualizerOpenResponse)
async def open_neothesia(request: Request, filename: str = Query(default="piano-trainer.mid")):
    midi_bytes = await request.body()
    if not midi_bytes:
        raise HTTPException(status_code=400, detail="Missing MIDI bytes.")
    if not midi_bytes.startswith(b"MThd"):
        raise HTTPException(status_code=400, detail="Payload is not a MIDI file.")

    app_path = resolve_neothesia_app()
    if not app_path.exists():
        raise HTTPException(
            status_code=404,
            detail="Neothesia.app was not found. Install it in /Applications or tools/neothesia.",
        )

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    midi_path = OUTPUT_DIR / safe_midi_filename(filename)
    midi_path.write_bytes(midi_bytes)

    opened = launch_neothesia(app_path, midi_path)
    return VisualizerOpenResponse(
        ok=True,
        visualizer="neothesia",
        opened=opened,
        midiPath=str(midi_path),
        appPath=str(app_path),
    )


def resolve_neothesia_app() -> Path:
    configured = os.environ.get("NEOTHESIA_APP_PATH")
    if configured:
        return Path(configured)
    if DEFAULT_NEOTHESIA_APP.exists():
        return DEFAULT_NEOTHESIA_APP
    return LOCAL_NEOTHESIA_APP


def launch_neothesia(app_path: Path, midi_path: Path) -> bool:
    if platform.system() != "Darwin":
        return False
    subprocess.Popen(
        ["open", "-a", str(app_path), str(midi_path)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    return True


def safe_midi_filename(value: str) -> str:
    stem = Path(value).stem
    safe = "".join(c if c.isalnum() or c in "._-" else "-" for c in stem).strip(".-") or "piano-trainer"
    return f"{safe}.mid"
