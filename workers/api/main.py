#!/usr/bin/env python3
"""FastAPI backend for the Piano Beginner Arranger.

Replaces audio_server.py (SimpleHTTPRequestHandler) with a proper
async web framework.  Serves the static frontend and exposes API
routes for audio upload, project management, and future features.

Usage:
    python -m workers.api.main
    uvicorn workers.api.main:app --reload --port 4173
"""

from __future__ import annotations

import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from workers.api.db import close_db, db_health, init_db
from workers.api.logging_config import setup_logging
from workers.api.routes_audio_import import router as audio_import_router
from workers.api.routes_audio import router as audio_router
from workers.api.routes_auth import router as auth_router
from workers.api.routes_projects import router as projects_router
from workers.api.routes_visualizers import router as visualizers_router

# CORS origins — comma-separated env var, defaults to "*" for local dev
_cors_raw = os.getenv("CORS_ORIGINS", "*").strip()
CORS_ORIGINS = [o.strip() for o in _cors_raw.split(",") if o.strip()] if _cors_raw != "*" else ["*"]


@asynccontextmanager
async def lifespan(app: FastAPI):
    setup_logging()
    await init_db()
    yield
    await close_db()


app = FastAPI(
    title="Piano Beginner Arranger",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(audio_router)
app.include_router(audio_import_router)
app.include_router(projects_router)
app.include_router(visualizers_router)


@app.get("/api/health")
async def health():
    """Database and server health check."""
    result = await db_health()
    # Check Celery/Redis availability
    try:
        from workers.celery_app import app as celery_app
        conn = celery_app.connection()
        conn.ensure_connection(max_retries=1, timeout=1)
        conn.release()
        result["celery"] = {"status": "ok", "broker": celery_app.conf.broker_url}
    except Exception as exc:
        result["celery"] = {"status": "unavailable", "reason": str(exc)}
    return result

# Serve the frontend — prefer Vite production build, fall back to raw sources
_root = Path(__file__).resolve().parent.parent.parent
_prod_dir = _root / "storage" / "static"   # Vite build output
_src_dir = _root / "apps" / "web"           # raw source (dev)

if _prod_dir.exists() and any(_prod_dir.iterdir()):
    app.mount("/", StaticFiles(directory=str(_prod_dir), html=True), name="static")
    print(f"[app] Serving Vite production build from {_prod_dir}")
elif _src_dir.exists():
    app.mount("/apps/web", StaticFiles(directory=str(_src_dir), html=True), name="static_apps_web")
    app.mount("/", StaticFiles(directory=str(_src_dir), html=True), name="static")
    print(f"[app] Serving raw frontend from {_src_dir}")


def main() -> None:
    import uvicorn
    uvicorn.run("workers.api.main:app", host="0.0.0.0", port=4173, reload=True)


if __name__ == "__main__":
    main()
