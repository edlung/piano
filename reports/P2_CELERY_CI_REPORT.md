# P2 Celery & CI Report

**Date:** 2026-06-24
**Branch:** main
**Iteration:** P2 — Production Celery worker + Docker CI

---

## 1. Summary

Production Docker Compose now includes a dedicated `celery-worker` service for
background audio transcription. The worker runs the same image as `web` but with
a Celery command, shares all runtime volumes, and runs as non-root `appuser`.

A `docker-build` job was added to the existing GitHub Actions `test.yml`
workflow — it builds the Docker image, verifies the non-root user, and performs
a `/api/health` smoke test with a SQLite fallback.

DEPLOY.md now documents the full four-service architecture, Celery worker
management commands (logs, restart, disable), and Redis connectivity checks.

All checks pass: JS tests (29/29), Python tests (121/121), Vite build, Docker
build, compose config validation, and Docker smoke tests.

---

## 2. Files Changed

| File | Change | Reason |
|---|---|---|
| `docker-compose.prod.yml` | Added `celery-worker` service | Separate production worker for background audio jobs |
| `DEPLOY.md` | Added Architecture table, Celery management section, updated known limitations | Document new service and its operations |
| `.github/workflows/test.yml` | Added `docker-build` job | CI validation of Docker image on every push/PR |

---

## 3. Celery Worker Service

### Command
```
celery -A workers.celery_app worker --loglevel=info --concurrency=1
```
Source: `Makefile` line 92 (`celery-worker` target). Matches existing project
configuration in `workers/celery_app.py`:
- `task_time_limit=1800` (30 min)
- `task_soft_time_limit=1500` (25 min)
- `worker_max_tasks_per_child=5`
- `worker_prefetch_multiplier=1`

### Environment Variables
| Variable | Value |
|---|---|
| `APP_ENV` | `production` |
| `SECRET_KEY` | `${SECRET_KEY:?...}` (required) |
| `DATABASE_URL` | `postgresql://piano:...@postgres:5432/piano` |
| `REDIS_URL` | `redis://redis:6379/0` |
| `CORS_ORIGINS` | `${CORS_ORIGINS:-https://your-domain.example}` |
| `MAX_UPLOAD_SIZE_MB` | `${MAX_UPLOAD_SIZE_MB:-100}` |
| `PIANO_TRANSCRIPTION_MODEL_DIR` | `${PIANO_TRANSCRIPTION_MODEL_DIR:-storage/models/piano_transcription}` |
| `PIANO_TRANSCRIPTION_CHECKPOINT_PATH` | `${PIANO_TRANSCRIPTION_CHECKPOINT_PATH:-}` |

### Volumes
- `piano_uploads:/app/storage/uploads`
- `piano_generated:/app/storage/generated`
- `piano_projects:/app/storage/projects`
- `piano_audio_import:/app/storage/audio-import`
- `piano_models:/app/storage/models`

All five runtime volumes are shared with `web` — the worker reads uploaded audio
and writes generated output to the same paths.

### Dependencies
- `postgres` (condition: `service_healthy`)
- `redis` (condition: `service_healthy`)

### Restart Policy
`unless-stopped`

### Non-root Status
The Dockerfile sets `USER appuser` at build time. The celery-worker service
inherits this — verified via `docker run --rm piano-trainer:test whoami` → `appuser`.

### How It Was Tested
- `docker compose config` validated the service definition
- Docker image builds successfully
- `whoami` smoke test confirms non-root user
- Full health-check smoke test confirms the app starts and responds

---

## 4. Docker CI

### Workflow File
`.github/workflows/test.yml` — added `docker-build` job to existing workflow.

### Trigger
On `push` and `pull_request` to `main` (existing workflow triggers).

### Jobs
1. `test-js` — JS unit tests + TypeScript check + Vite build (existing)
2. `test-py` — Python tests + mypy + lint + alembic (existing)
3. `test-e2e` — Playwright browser tests (existing)
4. **`docker-build`** — Docker image build + smoke tests (new)

### Docker Build Step
```yaml
- name: Build Docker image
  run: docker build -t piano-trainer:ci .
```

### Smoke Tests

**Non-root user check:**
```yaml
- name: Verify non-root user (appuser)
  run: |
    USER_OUT=$(docker run --rm piano-trainer:ci whoami)
    if [ "$USER_OUT" != "appuser" ]; then
      echo "Expected appuser, got: $USER_OUT"
      exit 1
    fi
```

**Health endpoint smoke test:**
```yaml
- name: Smoke test — /api/health
  run: |
    CONTAINER_ID=$(docker run -d --rm \
      -e APP_ENV=production \
      -e SECRET_KEY=test-secret-for-ci \
      -e CORS_ORIGINS=http://localhost:4173 \
      -e DATABASE_URL=sqlite:///test.db \
      -e CELERY_ENABLED=0 \
      -p 14173:4173 \
      piano-trainer:ci)
    # Retry loop — up to 20 attempts × 1.5s = 30s timeout
    ...
```
The health smoke uses SQLite (no Postgres dependency in CI) and disables Celery
to avoid requiring Redis. A 30-second retry loop ensures the test is not flaky.

### What Is NOT Included
- **No registry push** — image is built and tested but not published. For
  production, add `docker/login-action` + `docker push` steps with registry
  secrets.
- **No multi-arch builds** — image is built for `linux/amd64` only.
- **No deployment step** — CI stops at validation.

---

## 5. Deploy Documentation Updates

Added to `DEPLOY.md`:

- **Architecture table** — documents all four services (web, celery-worker, postgres, redis) with container names and purposes
- **`docker compose logs -f celery-worker`** — how to view worker logs
- **`docker compose restart celery-worker`** — how to restart the worker
- **`docker compose stop celery-worker`** — how to temporarily disable worker
- **`docker compose up -d --scale celery-worker=0`** — how to scale worker to zero
- **Redis connectivity check** — `redis-cli ping`
- **Celery worker status check** — `celery inspect ping` and `celery inspect active`
- **Updated known limitations** — removed outdated "uncomment the celery-worker service" text, added GPU/separate-machine note

---

## 6. Compose Validation

### Command
```sh
docker compose -f docker-compose.prod.yml --env-file .env.prod.example config
```

### Result
**PASSED.** The config resolved cleanly with placeholder values from `.env.prod.example`.

### Important Output
- `celery-worker` service is properly defined with command, env vars, volumes, depends_on, restart policy
- All four services are in the `piano_default` network
- Volumes are correctly mapped to `/app/storage/...` targets
- Placeholder values (e.g. `SECRET_KEY=replace-with-long-random-secret`) resolve — real deployment requires real secrets in `.env.prod`

No errors or warnings.

---

## 7. Checks Run

| Command | Result | Important Output |
|---|---|---|
| `docker compose -f docker-compose.prod.yml --env-file .env.prod.example config` | **PASSED** | All 4 services resolve correctly |
| `docker build -t piano-trainer:test .` | **PASSED** | Image built from cache (all layers cached) |
| `docker run --rm piano-trainer:test whoami` | **PASSED** | `appuser` |
| `docker run -d ... /api/health` smoke | **PASSED** | `{"status":"ok","backend":"sqlite",...}` after ~3s |
| `node tests/run-all.mjs` | **PASSED** | 29 passed, 0 failed |
| `npx vite build` | **PASSED** | Built in 221ms |
| `python -m pytest tests/ -v -p no:warnings` | **PASSED** | 121 passed, 47 subtests passed |
| `ruff check workers/ tests/` | **65 pre-existing errors** | Not fixed per iteration scope |

---

## 8. Remaining Issues

### Blockers
- None identified. Production deploy is functional.

### High
- **Auth UI not enforced** — auth endpoints exist but frontend does not gate access
- **No rate limiting** — must be added at reverse proxy layer before public launch
- **No SECRET_KEY validation at Celery worker** — worker inherits SECRET_KEY but doesn't validate it (only web validates on startup)

### Medium
- **No S3/object storage** — volumes are local Docker named volumes; multi-host deployments need shared storage
- **No CI image publish** — images are built in CI but not pushed to a registry
- **No healthcheck on celery-worker** — worker has no built-in healthcheck endpoint; dependent on `celery inspect ping`
- **65 ruff warnings** — pre-existing, not addressed in this iteration

### Low
- **GPU support not configured** — transcription could benefit from GPU; requires NVIDIA Container Toolkit + compose config not yet written
- **No celery-worker resource limits** — no `mem_limit` or `cpus` constraints in compose
- **No log rotation config** — Docker JSON logs grow unbounded
- **TEMP_FILE_TTL_HOURS hardcoded** — code constant, not env-configurable

---

## 9. Risks

| Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|
| Worker competes with web for CPU during transcription | Medium | Slow responses under load | `--concurrency=1` limits impact; scale to dedicated host if needed |
| Redis single point of failure for Celery | Low | Background jobs fail, web continues | Redis is also used by web; both services would be affected |
| Placeholder SECRET_KEY in .env.prod.example used accidentally | Medium | Security compromise | Enforced via `${SECRET_KEY:?}` in compose — fails fast |
| CI health smoke uses SQLite — may miss Postgres-specific issues | Low | Bugs only caught in production | Mitigated by test-py job which tests DB-dependent code |
| Celery worker env missing optional vars (NEOTHESIA, TEMP_FILE_TTL) | Low | Minor — only affects optional features | Can be added later if needed |

---

## 10. Suggested Next Step

**P3: Add rate limiting at the application or reverse-proxy layer.**
The app currently has no built-in rate limiting. Before public launch, add
either:
- FastAPI middleware (e.g. `slowapi`) for per-route limits, or
- Reverse-proxy rate limiting (Caddy `rate_limit`, nginx `limit_req_zone`)

This should be paired with enforcing auth UI gating — the auth API exists but
the frontend does not require login for protected operations.
