# Выпуск на Mac mini

- [ ] Сверить ветку DEV с GitHub (`origin/main`) и локальным репозиторием Mac mini (`mini/main`). Убедиться, что чужие изменения останутся нетронутыми.
- [ ] Собрать статику в DEV, добавить в индекс исходники, тесты и сборку. Выполнить проверки из [MAC_MINI.md](MAC_MINI.md) на отдельной SQLite.
- [ ] Сверить сценарии [Motion](UI_REGRESSION_CHECKLIST.md). Зафиксировать, какие устройства и движки удалось проверить.
- [ ] Получить согласование выпуска. Убедиться, что в рабочей очереди нет текущих задач и подготовленных загрузок. Сохранить предыдущую ревизию, её сборку и меняемые настройки в защищённом каталоге вне приложения.
- [ ] Выполнить fast-forward, перезапустить затронутую службу и проверить страницу, файлы сборки, воспроизведение, `/api/live`, `/api/health` и `/api/ready` через Tailscale. Также проверить DEV.
- [ ] При ошибке вернуть вместе код и статику сохранённой ревизии, восстановить изменённые настройки, перезапустить и повторить проверки. Данные SQLite и модели при откате кода не заменять.

## Historical checklist for a separate Docker setup

The numbered sections below document the earlier container workflow. Use the Mac mini procedure above for the current host.

## 1. Pre-release status

- [ ] Branch `main` clean (no uncommitted changes, no pending PRs)
- [ ] All tests green: `npm test` (JS unit + Python), `npm run test:e2e`, `npm run test:visual`
- [ ] No known high-severity issues
- [ ] All P0–P36 release prep tasks complete

## 2. Required local checks

```sh
# Unit tests (JS + Python)
npm test

# Production build
npm run build

# E2E browser tests
npm run test:e2e

# Visual regression tests
npm run test:visual

# Python lint
ruff check workers/ tests/

# Python type check
mypy workers/api/ --show-error-codes

# Docker image build
docker build -t piano-trainer:release-check .
```

## 3. Production env checklist

- [ ] `APP_ENV=production`
- [ ] `SECRET_KEY` set to strong random value (`openssl rand -hex 32`); the app refuses to start with a placeholder from the repository
- [ ] `DATABASE_URL` set (PostgreSQL connection string)
- [ ] `REDIS_URL` set (Redis connection string)
- [ ] `CORS_ORIGINS` set to actual `https://` domain (never `*`)
- [ ] `RATE_LIMIT_ENABLED=1` (or `0` for trusted internal deploy)
- [ ] `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` set
- [ ] Storage volumes configured (piano_uploads, piano_generated, piano_projects, piano_audio_import, piano_models)
- [ ] Audio sample files available (`storage/static/piano/salamander-multi/`)
- [ ] Reverse proxy with TLS in front (nginx/Caddy/Traefik)

## 4. Docker/compose checklist

- [ ] `docker compose -f docker-compose.prod.yml --env-file .env.prod config` validates
- [ ] `web` service builds and starts
- [ ] `postgres` service healthy (`pg_isready`)
- [ ] `redis` service healthy (`redis-cli ping`)
- [ ] `celery-worker` service starts and connects to broker
- [ ] Database migrations run at startup (Alembic or fallback CREATE TABLE)
- [ ] Healthcheck pass: `curl http://localhost:4173/api/health`
- [ ] Logs configured and readable

## 5. First-run smoke checklist

```sh
# Health check
curl http://localhost:4173/api/health
# Expected: {"status":"ok","backend":"postgresql",...}

# Frontend loads
curl -s http://localhost:4173/ | head -20
# Expected: HTML with <title>Piano Trainer</title>
```

- [ ] `GET /api/health` → 200 (503 means the database does not answer, the reason is in the server log)
- [ ] Frontend loads at `http://localhost:4173/`
- [ ] `POST /api/auth/register` → creates user
- [ ] `POST /api/auth/token` → returns JWT
- [ ] Upload MIDI → piano roll renders
- [ ] Samples preload on first user gesture (no blocking)
- [ ] Play/Stop works
- [ ] Save/Load project works (requires auth)
- [ ] Audio import job enqueues and processes
- [ ] Sidebar opens manually (not auto-open)
- [ ] No console errors in browser DevTools

## 6. UI checklist

- [ ] Compact header: MIDI / Импорт / Войти / mode toggle aligned
- [ ] Mode labels: Просмотр / Практика / Ожидание
- [ ] No "Demo" button or label
- [ ] No floating overlays (NextStepHint, PracticeMiniStats, NextRecommendedChunk)
- [ ] Sidebar opens on user click only (no auto-open)
- [ ] Responsive layout smoke test (mobile viewport)
- [ ] Virtual keyboard visible and functional

## 7. Known limitations

1. **Static E2E test server may 404 sample manifest** — the Python `http.server`-based test server does not serve `/piano/salamander-multi/manifest.json`. Production FastAPI serves `storage/static/` correctly, including all piano samples.
2. **Browser autoplay policies** — `AudioContext` requires a first user gesture (click/tap) before sample playback can start. P32/P33 implement user-gesture-gated preload.
3. **Audio import depends on external tools** — `yt-dlp`, `ffmpeg`, and optional ML models (`piano_transcription_inference`, `basic_pitch`) must be installed.
4. **In-memory rate limiting** — counters are per-process, lost on restart, not suitable for multi-worker deployments without proxy-layer supplement.
5. **No object storage (S3)** — all files (uploads, generated, projects, models) live on local Docker volumes.
6. **Canvas accessibility** — piano roll is `<canvas>`-based with limited screen-reader support.
7. **Celery concurrency=1** — one audio transcription at a time; large files take minutes.
8. **TEMP_FILE_TTL_HOURS hardcoded** — 24h TTL is a code constant, not configurable via env var.
9. **JWT in localStorage** — vulnerable to XSS; migrate to httpOnly cookies in a future iteration.
10. **No CI/CD image publish** — images are built but not pushed to a container registry.

## 8. Rollback / recovery

```sh
# Stop all services
docker compose -f docker-compose.prod.yml --env-file .env.prod down

# Restore DB from backup (if available)
docker compose -f docker-compose.prod.yml --env-file .env.prod exec -T postgres \
    psql -U piano piano < backup-YYYYMMDD.sql

# Deploy previous image tag (if using registry)
# docker compose -f docker-compose.prod.yml up -d

# Inspect logs
docker compose -f docker-compose.prod.yml --env-file .env.prod logs --tail=200 web
```

## 9. Release decision

| Factor | Status | Notes |
|--------|--------|-------|
| All tests green | Check | Run `npm run test:all` |
| Production build OK | Check | Run `npm run build` |
| Docker build OK | Check | Run `docker build -t piano-trainer:release-check .` |
| E2E smoke PASS | Check | Run `npm run test:e2e` |
| No high-severity bugs | Check | Review open issues |
| Docs in sync | Check | Review RELEASE_CHECKLIST.md |
| Env templates valid | Check | Review `.env.prod.example` |
| Known limitations documented | Yes | See Section 7 |

**Go decision:** ☐ Go / ☐ No-Go

Sign-off: __________________ Date: __________________
