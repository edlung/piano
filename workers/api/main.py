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

import asyncio
import os
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from workers.api.backup_status import snapshot_status
from workers.api.db import close_db, db_health, db_queue_snapshot, init_db
from workers.api.host_capacity import capacity
from workers.api.host_metrics import snapshot
from workers.api.job_dispatch import JOB_EXECUTOR, celery_available, local_target, recovery_enqueue, uses_local_executor
from workers.api.job_runner import default_worker_id, run_job
from workers.api.local_executor import local_executor
from workers.api.logging_config import setup_logging
from workers.api.reconciliation import recovery_loop
from workers.api.routes_astra import router as astra_router
from workers.api.routes_audio import router as audio_router
from workers.api.routes_audio_import import router as audio_import_router
from workers.api.routes_auth import router as auth_router
from workers.api.routes_diary import router as diary_router
from workers.api.routes_learner import router as learner_router
from workers.api.routes_programmes import router as programmes_router
from workers.api.routes_projects import router as projects_router
from workers.api.routes_queue import router as queue_router

# CORS origins — comma-separated env var, defaults to "*" for local dev
_cors_raw = os.getenv("CORS_ORIGINS", "*").strip()
CORS_ORIGINS = [o.strip() for o in _cors_raw.split(",") if o.strip()] if _cors_raw != "*" else ["*"]


@asynccontextmanager
async def lifespan(app: FastAPI):
    setup_logging()
    await init_db()
    # Each Mac agent runs a bounded local executor. Recovery belongs to the API.
    if uses_local_executor():
        local_executor.configure(run_job, worker_id=default_worker_id())
        await local_executor.start()
    stop_recovery = asyncio.Event()
    recovery = asyncio.create_task(
        recovery_loop(recovery_enqueue, stop_recovery, local_target=local_target),
        name="job-recovery",
    )
    try:
        yield
    finally:
        stop_recovery.set()
        await asyncio.gather(recovery, return_exceptions=True)
        # Running jobs are signalled and handed back to "queued" only after
        # their worker threads really return.
        await local_executor.stop()
        await close_db()


app = FastAPI(
    title="Piano Beginner Arranger",
    version="2.3.0",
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
app.include_router(astra_router)
app.include_router(projects_router)
app.include_router(learner_router)
app.include_router(diary_router)
app.include_router(queue_router)
app.include_router(programmes_router)


@app.get("/api/health")
async def health(response: Response):
    """Whether the server reaches its database: 200 when it does, 503 when it does not."""
    result = await db_health()
    response.status_code = 200 if result["status"] == "ok" else 503
    result["executor"] = JOB_EXECUTOR
    result["celery"] = {"status": "disabled" if JOB_EXECUTOR == "local" else "check readiness"}
    return result


@app.get("/api/performance")
async def performance():
    """Only aggregate host counters. No file names, account info or job IDs."""
    from workers.api.db import db_processing_times

    return {
        "load1": round(os.getloadavg()[0], 2) if hasattr(os, "getloadavg") else None,
        "cores": os.cpu_count(),
        "host": await asyncio.to_thread(snapshot),
        "imports": await db_processing_times(),
    }


@app.get("/api/live")
async def live():
    return {"status": "ok"}


@app.get("/api/ready")
async def ready(response: Response):
    """A real query plus capacity and the configured execution path only."""
    try:
        queue = await asyncio.wait_for(db_queue_snapshot(), timeout=2)
        disk = await asyncio.to_thread(capacity)
    except Exception:
        response.status_code = 503
        return {"status": "unavailable", "reason": "storage"}
    local = local_executor.status() if uses_local_executor() else None
    broker = await celery_available() if JOB_EXECUTOR != "local" else False
    available = bool(disk["available"] and (broker or (local and local["running"])))
    response.status_code = 200 if available else 503
    return {
        "status": "ok" if available else "unavailable",
        "version": app.version,
        "executor": JOB_EXECUTOR,
        "local": local,
        "queue": queue,
        "storage": disk,
        "backup": await asyncio.to_thread(snapshot_status, _root),
        "celery": "disabled" if JOB_EXECUTOR == "local" else ("ok" if broker else "unavailable"),
    }


# Serve the frontend — prefer Vite production build, fall back to raw sources
_root = Path(__file__).resolve().parent.parent.parent
_preview = os.getenv("APP_ENV") == "development" and os.getenv("PIANO_DEV_PREVIEW") == "1"
_prod_dir = _root / "storage" / ("dev-static" if _preview else "static")
_src_dir = _root / "apps" / "web"  # raw source (dev)

# The private preview never falls through to the source tree or production files.
if _preview or (_prod_dir.exists() and any(_prod_dir.iterdir())):
    app.mount("/", StaticFiles(directory=str(_prod_dir), html=True), name="static")
    print(f"[app] Serving Vite build from {_prod_dir}")
elif _src_dir.exists():
    app.mount("/apps/web", StaticFiles(directory=str(_src_dir), html=True), name="static_apps_web")
    app.mount("/", StaticFiles(directory=str(_src_dir), html=True), name="static")
    print(f"[app] Serving raw frontend from {_src_dir}")


def main() -> None:
    import uvicorn

    # The reloader watched the whole working directory, which here contains
    # .venv, node_modules, storage/models and storage/static — tens of
    # thousands of files restatted on every cycle, which kept a CPU core busy
    # for as long as the dev server ran.  Watch the Python package only.
    uvicorn.run(
        "workers.api.main:app",
        # This starts with the development key, which is public: own machine only.
        host="127.0.0.1",
        port=4173,
        reload=True,
        reload_dirs=["workers"],
        reload_excludes=[
            ".venv/*",
            "node_modules/*",
            "storage/*",
            "test-results/*",
            ".git/*",
            "apps/web/dist/*",
        ],
    )


if __name__ == "__main__":
    main()
