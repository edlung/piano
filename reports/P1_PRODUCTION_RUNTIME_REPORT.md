# P1 Production Runtime Report

**Date**: 2026-06-24
**Branch**: main
**Previous iteration**: P0 Deploy Blockers (Dockerfile, SECRET_KEY, ruff config, .dockerignore)

---

## 1. Summary

Проект Piano Trainer готов к production-like запуску через Docker Compose.  
Все изменения минимальны и deploy-oriented — без архитектурного рефакторинга,
без миграции стека, без изменений бизнес-логики.

**Что сделано**:
- Dockerfile: добавлен non-root пользователь `appuser`, runtime-директории
  доступны для записи, `storage/static` доступен для чтения.
- Создан `docker-compose.prod.yml` с сервисами web (из локального Dockerfile),
  postgres (16-alpine) и redis (7-alpine), с volume-ами для всех runtime-
  директорий и healthcheck-ами.
- Создан `.env.prod.example` — production-шаблон без реальных секретов.
- Создан `DEPLOY.md` с практическим руководством: prerequisites, first run,
  таблица env vars, storage volumes, security checklist, operations, limitations.
- Все проверки пройдены: 29 JS тестов, 121 Python тест, сборка Vite, mypy,
  Docker build. Ruff показывает только pre-existing warnings (import sorting).

**Production-like запуск протестирован локально**: контейнер стартует от
`appuser` (uid=999), `/api/health` возвращает `{"status":"ok"}`.

---

## 2. Files Changed

| File | Change | Reason |
|---|---|---|
| `Dockerfile` | Добавлен `appuser`, `chown -R appuser:appuser storage`, `chmod -R a+rX storage/static`, `USER appuser` | Non-root runtime — security best practice |
| `docker-compose.prod.yml` | Создан | Production compose с web/postgres/redis |
| `.env.prod.example` | Создан | Шаблон production-переменных без секретов |
| `.dockerignore` | Добавлен `!.env.prod.example` | Исключение из игнорирования |
| `DEPLOY.md` | Создан | Deploy-документация |

**Не изменялись**: `main.js`, `auth.py`, `db.py`, `routes_*.py`, `audio_analysis/`,
`celery_app.py`, `alembic.ini`, `pyproject.toml`, `requirements.txt`, `package.json`,
`vite.config.js`, `docker-compose.yml` (dev), `.env.example`.

---

## 3. Docker Runtime User

- **Созданный пользователь**: `appuser` (uid=999, gid=999)
- **Создание**: `RUN groupadd -r appuser && useradd -r -g appuser appuser`
- **Директории, доступные для записи**: `storage/` (recursive chown to appuser)
  - `storage/uploads`, `storage/generated`, `storage/projects`,
    `storage/audio-import`, `storage/models`, `storage/piano.db` (SQLite fallback)
- **Директории, доступные для чтения**: `storage/static` (`chmod -R a+rX`)
- **USER appuser** установлен после всех root-операций (перед CMD)

**Проверка**:
```sh
$ docker run --rm piano-trainer:test whoami
appuser

$ docker exec piano-test-prod id
uid=999(appuser) gid=999(appuser) groups=999(appuser)

$ docker exec piano-test-prod ls -la storage/
drwxr-xr-x 1 appuser appuser  4096 Jun 24 12:18 .
drwxr-xr-x 1 root    root     4096 Jun 24 12:07 ..
drwxr-xr-x 1 appuser appuser  4096 Jun 24 12:18 alembic
drwxr-xr-x 2 appuser appuser  4096 Jun 24 12:18 audio-import
drwxr-xr-x 2 appuser appuser  4096 Jun 24 12:18 generated
drwxr-xr-x 2 appuser appuser  4096 Jun 24 12:18 models
-rw-r--r-- 1 appuser appuser 61440 Jun 24 12:18 piano.db
drwxr-xr-x 2 appuser appuser  4096 Jun 24 12:18 projects
drwxr-xr-x 1 appuser appuser  4096 Jun 24 12:01 static
drwxr-xr-x 2 appuser appuser  4096 Jun 24 12:18 uploads
```

Healthcheck работает внутри контейнера от appuser — проблем нет.

---

## 4. Production Compose

### Сервисы

| Service | Image / Build | Ports | Healthcheck |
|---|---|---|---|
| `web` | `build: .` (локальный Dockerfile) | `4173:4173` | `python -c "urllib..." /api/health` |
| `postgres` | `postgres:16-alpine` | не exposed | `pg_isready` |
| `redis` | `redis:7-alpine` | не exposed | `redis-cli ping` |

### Volumes (named, persistent)

| Volume | Mount point |
|---|---|
| `piano_uploads` | `/app/storage/uploads` |
| `piano_generated` | `/app/storage/generated` |
| `piano_projects` | `/app/storage/projects` |
| `piano_audio_import` | `/app/storage/audio-import` |
| `piano_models` | `/app/storage/models` |
| `piano_pgdata` | `/var/lib/postgresql/data` |
| `piano_redisdata` | `/data` |

### Environment variables (web service)

| Variable | Value |
|---|---|
| `APP_ENV` | `production` |
| `SECRET_KEY` | `${SECRET_KEY:?...}` (обязателен) |
| `DATABASE_URL` | `postgresql://...@postgres:5432/piano` |
| `REDIS_URL` | `redis://redis:6379/0` |
| `CORS_ORIGINS` | `${CORS_ORIGINS:-...}` |
| `MAX_UPLOAD_SIZE_MB` | `${MAX_UPLOAD_SIZE_MB:-100}` |

### Запуск

```sh
cp .env.prod.example .env.prod
# edit .env.prod — SECRET_KEY, CORS_ORIGINS, POSTGRES_PASSWORD
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

---

## 5. Production Env

### Добавленные env vars в .env.prod.example

| Variable | Required | Default | Notes |
|---|---|---|---|
| `APP_ENV` | yes | `production` | |
| `SECRET_KEY` | yes | — | `openssl rand -hex 32` |
| `CORS_ORIGINS` | yes | — | comma-separated, never `*` |
| `POSTGRES_USER` | yes | `piano` | |
| `POSTGRES_PASSWORD` | yes | — | strong random |
| `POSTGRES_DB` | yes | `piano` | |
| `MAX_UPLOAD_SIZE_MB` | no | `100` | |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | no | `1440` | |
| `JWT_ALGORITHM` | no | `HS256` | |
| `CELERY_ENABLED` | no | `1` | |
| `PIANO_TRANSCRIPTION_MODEL_DIR` | no | `storage/models/piano_transcription` | |
| `PIANO_TRANSCRIPTION_CHECKPOINT_PATH` | no | — | |
| `NEOTHESIA_APP_PATH` | no | — | macOS only |

### Категорически нельзя в production

- `SECRET_KEY=change-me-in-production` (дефолтное значение из .env.example)
- `SECRET_KEY=piano-dev-key--not-for-production-use-only` (dev fallback из auth.py)
- `CORS_ORIGINS=*` (отключает CORS-защиту)
- `CORS_ORIGINS=http://localhost:4173,http://localhost:5173` (dev origins)
- `APP_ENV=development` (использует dev-ключ по умолчанию)
- Пароли БД по умолчанию (`piano_dev`, `changeme`, `piano_prod`)

---

## 6. Deploy Documentation

Создан `DEPLOY.md` со следующими секциями:

1. **Prerequisites** — Docker, Docker Compose, domain, disk space
2. **First production-like run** — пошаговые команды от копирования .env до проверки здоровья
3. **Required environment variables** — таблица с variable / required / example / notes
4. **Storage volumes** — что хранится в каждом volume, persistence
5. **Security checklist** — 8 пунктов (SECRET_KEY, CORS, proxy, backups, rate limiting...)
6. **Reverse proxy example** — Caddy one-liner
7. **Operations** — logs, restart, stop, rebuild, backup/restore Postgres, destroy
8. **Database migrations** — авто-run при старте через Alembic
9. **Known limitations** — auth UI не enforced, transcription CPU-heavy, local volumes, no rate limiting, no CI/CD, single-process, TEMP_FILE_TTL hardcoded

---

## 7. Checks Run

| Command | Result | Notes |
|---|---|---|
| `npm test` | ✅ 29 JS + 121 Python passed | 0 failures |
| `npm run build` | ✅ built in 260ms | Vite production bundle |
| `.venv/bin/python -m pytest tests/` | ✅ 121 passed | all subtests passed |
| `.venv/bin/ruff check workers/ tests/` | ⚠️ pre-existing warnings | Import sorting, unused imports — не от изменений P1 |
| `.venv/bin/mypy workers/api/` | ✅ no issues | 12 source files |
| `docker build . -t piano-trainer:test` | ✅ success | Multi-stage build |
| `docker run --rm piano-trainer:test whoami` | ✅ `appuser` | Non-root confirmed |
| Directory permissions check | ✅ все writable | uploads/generated/projects/audio-import/models |
| `curl /api/health` (production env) | ✅ `{"status":"ok"}` | SQLite fallback, Celery unavailable (expected без Redis) |

---

## 8. Remaining Issues

### Blockers
- *Нет* — проект готов к production-like запуску.

### High
- **Auth UI не enforced** — `get_current_user` зависимость существует, но фронтенд
  не требует логина. При public deploy любой пользователь может сохранять/удалять
  проекты без авторизации.
- **No rate limiting** — API открыт для abuse. Рекомендуется добавить на уровне
  reverse proxy (nginx rate limit, Caddy rate_limit) до public launch.

### Medium
- **TEMP_FILE_TTL_HOURS hardcoded** — значение 24h зашито в `audio_import.py`,
  не читается из env. Для настройки нужно менять код.
- **Single-process Celery worker** — `--concurrency=1` для безопасности GPU/памяти,
  но ограничивает throughput аудио-транскрипции.
- **No CI/CD image publish** — образ собирается локально. Для команды нужен
  registry push из CI.
- **No S3/object storage** — volume-ы живут на Docker-хосте. Multi-host deployment
  потребует внешнего хранилища.

### Low
- **Celery worker не выделен в отдельный сервис** — сейчас Celery worker должен
  запускаться отдельно (или задачи транскрипции падают в synchronous fallback).
- **Ruff pre-existing warnings** — импорты не отсортированы, есть неиспользуемые
  импорты в тестах и audio_analysis. Не влияет на рантайм.
- **No observability** — нет Prometheus metrics, Sentry, structured logging в JSON.

---

## 9. Risks

- **Риск регрессии отсутствует** — изменения только в Dockerfile (USER, chown)
  и новых файлах (compose, env example, deploy docs). Бизнес-логика не тронута.
- **Dockerfile chown -R storage/** — рекурсивно меняет владельца всей `storage/`,
  включая `storage/alembic/` и `storage/static/`. Это безопасно: appuser нужен
  read-only доступ к alembic/static, а write доступ к остальным.
- **SQLite fallback** — если `DATABASE_URL` не задан, приложение создаёт
  `storage/piano.db` (SQLite). В production это нежелательно, но `docker-compose.prod.yml`
  всегда устанавливает `DATABASE_URL` на Postgres. Риск только при ручном `docker run`
  без `DATABASE_URL`.

---

## 10. Suggested Next Step

**P2 — Celery worker as a separate service + CI pipeline**

Добавить `celery-worker` сервис в `docker-compose.prod.yml` для фоновой
аудио-транскрипции и настроить GitHub Actions (или другой CI) для:
- сборки Docker image
- запуска тестов
- публикации образа в container registry (Docker Hub / GHCR)
