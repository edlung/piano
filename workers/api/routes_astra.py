"""Only fixed, newly composed examples. Neither endpoint calls a provider."""

import asyncio
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, Response
from fastapi.responses import FileResponse

from workers.api.auth import get_current_user_optional
from workers.astra.access import credential

router = APIRouter(prefix="/api/astra-studio")
EXAMPLES = Path(__file__).resolve().parents[1] / "astra" / "examples"


@router.get("/availability")
async def availability(response: Response, user=Depends(get_current_user_optional)):  # noqa: B008
    response.headers["Cache-Control"] = "private, no-store"
    owner = (user or {}).get("user_id")
    return {"available": bool(await asyncio.to_thread(credential, owner))}


@router.get("/examples/{song}/{asset}")
async def example(song: str, asset: str):
    if song not in ("pop", "swing", "waltz") or asset not in ("score.json", "mix.mp3"):
        raise HTTPException(status_code=404, detail="Нет такого примера.")
    path = EXAMPLES / song / asset
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Пример недоступен.")
    return FileResponse(path, media_type="application/json" if asset.endswith("json") else "audio/mpeg")
