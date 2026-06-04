"""Celery application for background audio processing.

Usage:
    celery -A workers.celery_app worker --loglevel=info --concurrency=1
    celery -A workers.celery_app flower --port=5555
"""

from __future__ import annotations

import os

from celery import Celery

# Redis URL — same as docker-compose, overridable via env
REDIS_URL = os.getenv("REDIS_URL", "redis://localhost:6379/0")

app = Celery(
    "piano_worker",
    broker=REDIS_URL,
    backend=REDIS_URL,
)

# Auto-discover tasks in workers.tasks
app.autodiscover_tasks(["workers.tasks"])

# ---------------------------------------------------------------------------
# Task routing
# ---------------------------------------------------------------------------

app.conf.update(
    task_serializer="json",
    accept_content=["json"],
    result_serializer="json",
    timezone="UTC",
    enable_utc=True,
    task_track_started=True,
    task_time_limit=1800,      # 30 min max per audio job
    task_soft_time_limit=1500,  # 25 min soft limit
    worker_max_tasks_per_child=5,  # restart worker after 5 jobs (memory)
    worker_prefetch_multiplier=1,  # one task at a time (GPU heavy)
)
