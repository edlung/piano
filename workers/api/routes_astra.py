"""Free examples, link inspection and owner-only bounded phrase arrangements."""

import asyncio
import subprocess
from pathlib import Path
from threading import BoundedSemaphore
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field

from workers.api.auth import get_current_user_optional
from workers.api.rate_limit import create_limit
from workers.astra import access, phrase, pipeline, transport
from workers.astra.access import credential
from workers.audio_analysis.audio_import import AudioImportError
from workers.audio_analysis.video_info import inspect_video

router = APIRouter(prefix="/api/astra-studio")
EXAMPLES = Path(__file__).resolve().parents[1] / "astra" / "examples"


@router.get("/availability")
async def availability(response: Response, user=Depends(get_current_user_optional)):  # noqa: B008
    response.headers["Cache-Control"] = "private, no-store"
    owner = (user or {}).get("user_id")
    return {"available": bool(await asyncio.to_thread(credential, owner))}


@router.get("/examples/{song}/{asset}")
async def example(song: str, asset: str):
    if song not in ("pop", "swing", "waltz") or asset not in ("score.json", "mix.mp3", "edits.json"):
        raise HTTPException(status_code=404, detail="Нет такого примера.")
    path = EXAMPLES / song / asset
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Пример недоступен.")
    return FileResponse(path, media_type="application/json" if asset.endswith("json") else "audio/mpeg")


class Link(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    url: str = Field(min_length=10, max_length=2048)


class Edit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    operation: UUID
    phrase: phrase.Phrase


_slots = BoundedSemaphore(2)


def _inspect(url):
    if not _slots.acquire(blocking=False):
        raise HTTPException(status_code=429, detail="Дождитесь проверки предыдущей ссылки.")
    try:
        return inspect_video(url)
    except (OSError, subprocess.SubprocessError, AudioImportError, ValueError) as exc:
        raise HTTPException(
            status_code=422, detail="Проверьте ссылку на одно открытое видео или выберите свой файл."
        ) from exc
    finally:
        _slots.release()


@router.post("/video", dependencies=[Depends(create_limit(10, 60))])
async def video(item: Link, request: Request, response: Response):
    if request.headers.get("x-piano-link-rights") != "confirmed":
        raise HTTPException(status_code=403, detail="Подтвердите право на обработку.")
    response.headers["Cache-Control"] = "private, no-store"
    return await asyncio.to_thread(_inspect, item.url)


@router.post("/edit", dependencies=[Depends(create_limit(12, 60))])
async def edit(item: Edit, request: Request, response: Response, user=Depends(get_current_user_optional)):  # noqa: B008
    response.headers["Cache-Control"] = "private, no-store"
    if request.headers.get("x-piano-astra") != "selected-notes-v1":
        raise HTTPException(status_code=403, detail="Подтвердите передачу выбранных тактов.")
    secret = await asyncio.to_thread(credential, (user or {}).get("user_id"))
    if not secret:
        raise HTTPException(status_code=403, detail="Для этой учётной записи облачные правки отключены.")
    key = "score16/" + str(item.operation) + "/"
    payload, decode = phrase.arrange(item.phrase)
    try:
        rows = await asyncio.to_thread(
            transport.batch,
            secret,
            pipeline.ROOT,
            [(key, payload, decode)],
            access.limit(),
            retain=False,
            allocation=(key, 500_000),
        )
    except (ValueError, OSError) as exc:
        raise HTTPException(status_code=503, detail="Не удалось проверить лимит. Исходная партия сохранена.") from exc
    row = rows[key]
    if row.get("cached"):
        raise HTTPException(status_code=409, detail="Этот запрос уже обработан. Повторной отправки нет.")
    if row["status"] == "budget":
        raise HTTPException(status_code=409, detail="Для этой правки не хватает лимита. Попробуйте меньше тактов.")
    if not row.get("result"):
        raise HTTPException(status_code=503, detail="Нет проверенной правки. Текущая версия сохранена.")
    return {"plan": row["result"], "costMicro": row["reserved"]}
