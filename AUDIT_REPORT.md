# Audit Report

**Date**: 2026-06-24
**Branch**: main
**Commit**: 2ea7b33 Refactor piano UI and playback handling

---

## 1. Executive Summary

**Готов ли проект к deploy сейчас?** — **Нет, но близко.**

Проект имеет работающий код, проходящие тесты (121 Python + 29 JS = 150 тестов, 0 failures), и сборку фронтенда. Однако есть **3 blocker-проблемы** и **~5 high-priority проблем**, которые нужно закрыть перед production deploy:

- **Blocker 1**: Dockerfile не собирает фронтенд и не копирует `storage/static/` — production-образ не сможет отдавать UI.
- **Blocker 2**: `SECRET_KEY` имеет жёсткий дефолт `"piano-dev-secret-change-in-production"` в `auth.py` — production-деплой с незаданной env var будет иметь известный злоумышленнику ключ.
- **Blocker 3**: `ruff.toml` и `pyproject.toml` конфликтуют в настройках линтера — `SIM` правила из pyproject.toml фактически не применяются, что маскирует tech debt.

После исправления этих проблем проект **можно деплоить** на хостинг с PostgreSQL + Redis.

---

## 2. Commands Discovered

| Purpose | Command | Status | Notes |
|---|---|---|---|
| Install JS deps | `npm install` | **works** | Только 3 пакета: vite, lit, @playwright/test |
| Install Python deps | `pip install -r requirements.txt` | **works** | 11 зависимостей в requirements.txt |
| Frontend dev | `npm run dev` | **works** | Vite dev server на :5173 |
| Backend dev | `npm start` или `make start` | **works** | Uvicorn на :4173 |
| Celery worker | `make celery-worker` | **not tested** | Требует Redis |
| Redis + Postgres | `make db-up` | **not tested** | docker compose up |
| JS tests | `npm test` (часть) или `node tests/run-all.mjs` | **works** | 29/29 passed |
| Python tests | `.venv/bin/python3 -m pytest tests/` | **works** | 121 passed, 0 failed |
| E2E tests | `npm run test:e2e` | **not tested** | Playwright, требует Vite build + бэкенд |
| Lint (ruff) | `make lint` | **works** (после `pip install ruff`) | 61 finding, только formatting |
| Typecheck (mypy) | `make typecheck` | **works** | workers/api/ — 0 errors |
| Production build | `npm run build` | **works** | Vite → storage/static/ |
| Production start | `uvicorn workers.api.main:app --host 0.0.0.0 --port 4173` | **works** | Без --reload, см. Dockerfile CMD |
| DB migrate | `make db-migrate` | **not tested** | alembic upgrade head |
| Python setup | `make setup` | **missing JS deps** | Устанавливает только Python-зависимости |
| Lock deps | `make lock` | **missing file** | `requirements.lock.txt` не сгенерирован |
| ruff check | `.venv/bin/python3 -m ruff check workers/ tests/` | **works, с замечаниями** | 61 finding (только formatting/unused imports) |
| Vite build | `npx vite build` | **works** | 45 modules → 124KB JS, 19KB CSS |

---

## 3. Checks Run

### 3.1 JS Tests (`node tests/run-all.mjs`)
```
Result: PASS
29 passed, 0 failed, 29 total
```
Все модульные тесты проходят: arrangement, audio, editor, midi, piano-utils, practice, project-store, review, tutor, visualizer и др.

### 3.2 Python Tests (`pytest tests/ -v`)
```
Result: PASS
121 passed, 47 subtests passed in 22.91s
```
Включая тесты db_test.py (SQLite CRUD), routes_projects_test.py, models_test.py, main_test.py, celery_test.py, song_transcriber_test.py, transcription_backends_test.py, visualizer_api_test.py.

### 3.3 Vite Build (`npx vite build`)
```
Result: PASS
✓ 45 modules transformed.
storage/static/assets/index-DXx5Mg8Y.js    124.17 kB
storage/static/assets/index-jPvm06LX.css    19.06 kB
storage/static/index.html                   17.80 kB
✓ built in 244ms
```

### 3.4 Mypy (`mypy workers/api/ --show-error-codes`)
```
Result: PASS
Success: no issues found in 12 source files
```

### 3.5 Ruff (`ruff check workers/ tests/`)
```
Result: 61 findings
```
Все finding'и — форматирование импортов (I001), неиспользуемые импорты (F401), устаревшие конструкции (UP017, UP035, UP037). **Ноль** логических ошибок (E, F, B). 41 finding автофиксится через `--fix`.

### 3.6 CI (GitHub Actions — `.github/workflows/test.yml`)
```
Status: Конфигурация существует, актуальный запуск не проверялся
```
Три job'а: `test-js`, `test-py`, `test-e2e`. Настроены на push/PR в main.

---

## 4. Deploy Blockers

### Blocker 1: Dockerfile не собирает фронтенд
- **Файл**: `Dockerfile`
- **Проблема**: Dockerfile копирует `workers/` и `apps/` (сырые исходники), но:
  - Не устанавливает Node.js
  - Не запускает `npm install && npm run build`
  - Не копирует `storage/static/` (результат Vite build)
  - Не копирует `alembic.ini` и `storage/alembic/` (нельзя запустить миграции)
  - Не копирует `package.json`, `vite.config.js`
- **Следствие**: `storage/static/` будет пустым в контейнере → `main.py` упадёт на `StaticFiles` mount (первый `if` не найдёт файлов, второй будет искать `apps/web/` который НЕ скопирован во втором `if`). Фактически приложение не запустится.
- **Исправление**: Добавить multi-stage build (Node.js для сборки фронтенда), скопировать `storage/static/`, `alembic.ini`, `storage/alembic/`.

### Blocker 2: SECRET_KEY с insecure-дефолтом
- **Файл**: `workers/api/auth.py:18`
- **Проблема**: `SECRET_KEY = os.getenv("SECRET_KEY", "piano-dev-secret-change-in-production")` — если env var не задана, используется известный ключ. В `.env.example` и `.env` эта переменная **закомментирована**.
- **Следствие**: Любой, кто знает ключ, может подделывать JWT-токены.
- **Исправление**: Убрать дефолтное значение; требовать `SECRET_KEY` обязательной env var, иначе отказываться стартовать.

### Blocker 3: Конфликт ruff.toml и pyproject.toml
- **Файлы**: `ruff.toml` и `pyproject.toml [tool.ruff]`
- **Проблема**: Оба файла конфигурируют ruff, но с разными наборами правил. `pyproject.toml` включает `SIM` (flake8-simplify), а `ruff.toml` — нет. `ruff.toml` имеет приоритет → `SIM` правила не применяются. Также `ruff.toml` не включает `UP` (pyupgrade), который есть в `pyproject.toml` select.
- **Следствие**: Непоследовательный линтинг. Разработчики и CI могут видеть разные результаты.
- **Исправление**: Удалить `ruff.toml`, оставить только `[tool.ruff]` в `pyproject.toml`, или синхронизировать их.

---

## 5. Medium/Low Technical Debt

### High
- **H1: `make setup` не устанавливает JS-зависимости**. В `Makefile` нет `npm install`. Разработчик после `make setup` не может запустить `npm run dev`.
- **H2: `requirements.lock.txt` отсутствует**. `make lock` не был запущен. Production-деплой без lock-файла рискует получить несовместимые версии пакетов.
- **H3: `.env.example` содержит `${POSTGRES_PASSWORD:-changeme}`** — это bash-синтаксис, который не работает в большинстве `.env`-загрузчиков. Нужно либо убрать, либо документировать.

### Medium
- **M1: `audio_server.py` — мёртвый код**. Импортируется только в `audio_pipeline_test.py`. API полностью заменён на FastAPI. Можно удалить.
- **M2: Два параллельных audio pipeline'а**. `audio_pipeline.py` (legacy, используется `routes_audio.py` + `tasks.py`) и `audio_import.py` (новый, используется `routes_audio_import.py`). Оба импортируются и работают. Это не ошибка, но усложняет поддержку.
- **M3: `main.js` — 2493 строки, ~80 функций**. Файл-монолит смешивает: UI-элементы, state, audio, MIDI, canvas-рендеринг, keyboard input, practice logic, review, tutor, project save/load. Разделение на модули уже начато (state-store.js), но не завершено.
- **M4: Нет `.dockerignore`**. В Docker-образ попадают `node_modules/`, `__pycache__/`, `storage/audio-import/` (5.7 GB!), `.venv/`.

### Low
- **L1: `ruff check` показывает 61 finding**. Все formatting/unused-imports. Не блокирует deploy, но накапливается.
- **L2: `pyproject.toml` + `ruff.toml` дублирование mypy-конфига**. `[tool.mypy]` в pyproject.toml — ок. Но структура `ruff.toml` использует старый формат `[lint]` вместо `[tool.ruff.lint]`.
- **L3: `storage/static/` не в `.gitignore`**. Vite build output коммитится в Git. Это может быть intentional (piano samples там же), но build artefacts (assets/index-*.js) будут меняться при каждой сборке.
- **L4: `package.json` scripts используют хардкод-путь `.venv/bin/python3`**. На некоторых платформах venv может быть в другом месте (Windows: `Scripts/python.exe`).

---

## 6. Production Config Review

### 6.1 Environment Variables

| Variable | Default | Проблема |
|---|---|---|
| `DATABASE_URL` | (empty → SQLite) | OK, fallback продуман |
| `REDIS_URL` | `redis://localhost:6379/0` | OK для dev, нужно переопределять в prod |
| `CORS_ORIGINS` | `*` | **Критично для prod** — нужно задать конкретный домен |
| `SECRET_KEY` | `"piano-dev-secret-change-in-production"` | **BLOCKER** — жёсткий insecure-дефолт |
| `JWT_ALGORITHM` | `HS256` | OK |
| `ACCESS_TOKEN_EXPIRE_MINUTES` | `1440` (24h) | OK |
| `MAX_UPLOAD_SIZE_MB` | `100` | OK |
| `POSTGRES_USER/PASSWORD/DB` | `piano`/`piano_dev`/`piano` | OK для docker-compose |
| `TEMP_FILE_TTL_HOURS` | `24` | OK |
| `NEOTHESIA_APP_PATH` | (empty) | OK, macOS-only фича |
| `PIANO_TRANSCRIPTION_CHECKPOINT_PATH` | (empty) | OK, опционально |

### 6.2 CORS
- **Dev**: `CORS_ORIGINS=http://localhost:4173,http://localhost:5173` (в `.env`)
- **Prod default**: `*` (если env var не задана)
- **Вердикт**: Нужно **обязательно** задавать `CORS_ORIGINS` в production, или изменить дефолт на пустой список.

### 6.3 JWT / Auth
- Алгоритм: HS256
- Срок токена: 24 часа
- Пароли: bcrypt через passlib
- OAuth2: password flow через `/api/auth/token`
- **Проблема**: SECRET_KEY insecure-дефолт (см. Blocker 2)

### 6.4 Storage Paths

| Путь | Назначение | Gitignored? | Размер |
|---|---|---|---|
| `storage/static/` | Vite build + piano samples | **Нет** | 29 MB |
| `storage/generated/` | Сгенерированные MIDI/JSON | Да | 84 MB |
| `storage/uploads/` | Загруженные аудиофайлы | Да | 85 MB |
| `storage/projects/` | Сохранённые проекты | Да | 0 B |
| `storage/audio-import/` | Результаты audio import | Да | 5.7 GB |
| `storage/models/` | ML-модели | Да | 164 MB |
| `storage/piano.db` | SQLite (fallback) | Да | — |

### 6.5 Static Serving
- **Dev**: Vite dev server (порт 5173) проксирует `/api` на FastAPI (4173)
- **Prod**: FastAPI отдаёт `storage/static/` (если есть) или `apps/web/` (fallback)
- **Проблема**: Dockerfile не обеспечивает наличие `storage/static/` (см. Blocker 1)

### 6.6 Database
- Поддержка PostgreSQL (через asyncpg, connection pool) и SQLite (через aiosqlite, fallback)
- Alembic миграции: 2 версии (`54ec312ff20f` initial, `9a69c4e03e2b` users)
- `init_db()` запускает `alembic upgrade head` при старте
- **OK**: миграции автоматические

### 6.7 Redis / Celery
- Celery worker: `workers/celery_app.py` + `workers/tasks.py`
- Брокер и backend: Redis (один URL)
- Таск: `process_audio_job` — 30 мин timeout, 25 мин soft timeout
- Рестарт воркера каждые 5 задач (защита от утечек памяти)
- **OK**: конфигурация адекватна

### 6.8 Logging
- `workers/api/logging_config.py` — `setup_logging()` вызывается в lifespan
- **Не проверялось**: куда пишутся логи (скорее всего stdout)
- **Нет**: structured logging, log levels из env

---

## 7. main.js Responsibility Map

Файл: `apps/web/src/main.js` — ~2493 строки, ~80 функций, ~230 DOM-элементов.

| Зона ответственности | Строки (примерно) | Ключевые функции | Состояние |
|---|---|---|---|
| **State & Init** | 103–298 | `state`, `elements`, `createState()` | Частично вынесено в `state-store.js` |
| **File I/O** | 378–610 | `handleFile`, `loadMidiBuffer`, `handleAudioJobFile`, `handleArrangementFile` | В main.js |
| **Audio Import UI** | 275–292, 425–605 | `audioImport`, `loadAudioImportResultImpl`, `uploadAudioJob`, `pollAudioJob` | Частично в `audio-import-ui.js` |
| **Playback Engine** | 712–1058 | `startPlayback`, `stopPlayback`, `togglePause`, `scheduleLoop`, `playDueNotes`, `currentBeat`, `secondsPerBeat` | В main.js |
| **Timeline UI** | 830–1245 | `handleTimelinePointerDown`, `seekToBeat`, `renderTimelineBars`, `renderTimelineChunks`, `updateTimelineUi` | В main.js |
| **Canvas Piano Roll** | 1247–1650 | `visibleNotes`, `draw`, `drawGrid`, `drawBarSelection`, `noteFillStyle`, `resizeCanvas` | В main.js. Крупнейший блок |
| **MIDI Export/Import** | 1281–1447 | `exportMidi`, `openInNeothesia`, `exportJson`, `exportReport` | В main.js |
| **Note Editor** | 1340–1461 | `selectNoteAtPointer`, `editSelected`, `deleteSelected`, `undoEdit`, `patchChordEverywhere` | В main.js |
| **Keyboard Input** | 1649–1880 | `buildKeyboard`, `handleComputerKeyDown`, `handleMidiMessage`, `evaluatePitch` | Частично в `keyboard-input.js` |
| **Practice/Stats** | 1855–1910 | `updateStats`, `finishPractice`, `advanceWaitMode` | В main.js |
| **Metronome** | 1912–1941 | `playMetronome`, `drawCountIn` | В main.js |
| **Tutor/Exercises** | 2020–2100 | `updateTutorUi`, `selectTutorFocus`, `updateExercisesUi`, `startExercise` | В main.js |
| **Review System** | 2116–2280 | `updateReviewUi`, `selectNextLowConfidence`, `acceptSelectedNote`, `acceptAllNotes` | В main.js |
| **Audio Preview** | 2311–2380 | `updateAudioPreview` | В main.js |
| **Projects CRUD** | 2378–2493 | `handleSaveProject`, `handleLoadProject`, `renderProjectList` | Частично в `project-store.js` |
| **Latency Calibration** | 1791–1831 | `toggleLatencyCalibration`, `handleLatencyTap` | Частично в `latency-calibration.js` |
| **Loop Practice** | 757–986 | `toggleLoop`, `scheduleLoop` | Частично в `loop-practice.js` |

**Резюме**: 80% логики всё ещё в main.js. `state-store.js` создан, но `updateState()` почти не используется — state мутируется напрямую. Миграция на централизованный state только начата.

---

## 8. Audio Pipeline Duplication Map

### 8.1 Legacy Pipeline (`audio_pipeline.py`)
- **Путь**: `workers/audio_analysis/audio_pipeline.py` (25,561 байт)
- **Экспортирует**: `create_audio_job`, `write_job`, `SUPPORTED_SUFFIXES`, `build_demucs_command`, `analyze_environment`, `read_wav_mono`, `run_demucs_separation`, `sha256_file`
- **Используется**:
  - `workers/api/routes_audio.py` — POST `/api/audio/upload` (загрузка аудио для транскрипции)
  - `workers/tasks.py` — Celery task `process_audio_job`
  - `workers/audio_analysis/song_transcriber.py` — импортирует `SUPPORTED_SUFFIXES`, `analyze_environment`, `read_wav_mono`, `run_demucs_separation`, `sha256_file`
  - `apps/web/src/audio-command.js` — генерирует CLI-команду для ручного запуска
- **Статус**: **Активно используется**, не legacy

### 8.2 New Pipeline (`audio_import.py`)
- **Путь**: `workers/audio_analysis/audio_import.py` (19,261 байт)
- **Экспортирует**: `AudioToMidiService`, `UploadedAudioService`, `YouTubeAudioService`, `AudioImportError`, `TimelineMidiNote`, `timeline_track_to_dict`, `build_timeline_track`, `dedupe_timeline_notes`, `PRIMARY_AUDIO_IMPORT_BACKEND`, `validate_youtube_url`, `select_piano_practice_notes`, `new_job_id`, `STAGE_MESSAGES`, `STAGE_PROGRESS`
- **Используется**:
  - `workers/api/routes_audio_import.py` — WebSocket-based audio import (YouTube/file → MIDI)
  - `apps/web/src/audio-import.js` — фронтенд-клиент для аудио-импорта
  - `apps/web/src/audio-import-ui.js` — UI диалога импорта
- **Статус**: **Активно используется**

### 8.3 Пересечение
- Оба пайплайна решают задачу «аудио → MIDI», но через **разные API-ручки**:
  - Legacy: `POST /api/audio/upload` → `audio_pipeline.py` → Celery task
  - New: `POST /api/audio-import/create` → `audio_import.py` → WebSocket progress
- Оба используют `song_transcriber.py` и `transcription_backends.py` как общий core
- **Дублирования бизнес-логики нет**, но есть два разных энтрипоинта с разной механикой (polling vs WebSocket)

### 8.4 Мёртвый код
- **`audio_server.py`** (11,898 байт) — SimpleHTTPRequestHandler, заменён на FastAPI. Импортируется только в `audio_pipeline_test.py` (тест парсинга multipart). **Можно безопасно удалить** вместе с тестом.

---

## 9. Recommended Next 10 Tasks

### P0 — Deploy Blockers (сделать перед deploy)

1. **Починить Dockerfile** — multi-stage build: Node.js для `npm ci && npm run build`, затем Python с копированием `storage/static/`, `alembic.ini`, `storage/alembic/`. Добавить `.dockerignore`.
2. **Убрать insecure-дефолт SECRET_KEY** — требовать `SECRET_KEY` обязательной env var; падать при старте если не задана. Обновить `.env.example`.
3. **Исправить конфликт ruff.toml / pyproject.toml** — удалить `ruff.toml`, синхронизировать правила в `pyproject.toml`. Запустить `ruff check --fix` и `ruff format`.

### P1 — High Priority (сразу после P0)

4. **Сгенерировать `requirements.lock.txt`** — `make lock`, закоммитить. Рассмотреть переход на `uv` или `pip-tools`.
5. **Добавить `npm install` в `make setup`** — чтобы разработчик после клонирования мог запустить проект одной командой.
6. **Настроить production CORS** — изменить дефолт с `*` на пустой список (безопасный default). Документировать необходимость `CORS_ORIGINS=https://your-domain.com`.
7. **Добавить health check в Dockerfile** — `HEALTHCHECK CMD curl -f http://localhost:4173/api/health || exit 1`

### P2 — Technical Debt Cleanup

8. **Удалить `audio_server.py` и связанный тест** — мёртвый код, не используется.
9. **Запустить `ruff check --fix` и `ruff format`** — автофикс 41 finding'а, останется ~20 ручных правок.
10. **Настроить `.gitignore` для `storage/static/assets/`** — чтобы build artefacts не коммитились (piano samples оставить tracked).

---

## 10. Files Changed

**No files changed.** Аудит read-only.

### Предлагаемые изменения (не выполнены):

| Файл | Действие | Причина |
|---|---|---|
| `Dockerfile` | Переписать (multi-stage) | Blocker 1 |
| `workers/api/auth.py:18` | Убрать дефолтный SECRET_KEY | Blocker 2 |
| `ruff.toml` | Удалить | Blocker 3 |
| `.env.example` | Раскомментировать и указать `SECRET_KEY=change-me-in-production` | Blocker 2 |
| `.dockerignore` | Создать | High |
| `Makefile` | Добавить `npm install` в `setup` | High |
| `requirements.lock.txt` | Сгенерировать `make lock` | High |
| `workers/audio_analysis/audio_server.py` | Удалить | Medium |
| `tests/audio_pipeline_test.py` | Убрать импорт audio_server | Medium |
| `.gitignore` | Добавить `storage/static/assets/` | Low |

---

## 11. Open Questions

1. **Где будет хоститься проект?** От этого зависит:
   - Нужен ли nginx перед FastAPI или достаточно одного контейнера?
   - Нужен ли SSL-терминатор?
   - Будут ли PostgreSQL/Redis managed-сервисами или в docker-compose?

2. **Нужна ли авторизация на старте?** Auth API реализован (register/login/JWT), но фронтенд не использует его. Для публичного деплоя это может быть нужно или нет — зависит от аудитории.

3. **Что с Celery на проде?** GPU-тяжёлые задачи (demucs, piano-transcription) требуют мощный сервер. Celery worker в Docker-контейнере сможет ли использовать GPU? Или аудио-транскрипция будет отключена на проде?

4. **Piano samples** — `storage/static/piano/salamander-*` занимают ~29 MB и закоммичены в Git. Нормально ли это для production-образа, или нужно вынести на CDN?

5. **Monitoring и логирование** — логи пишутся в stdout? Нужен ли APM (Sentry, Datadog)? Нет конфигурации для structured logging.

6. **Database backups** — нет механизма резервного копирования. Для production нужно настроить pg_dump cron.

7. **Rate limiting** — нет защиты API от перебора (login, upload). Для публичного API нужно добавить slowapi или аналоги.

8. **Audio file storage** — `storage/uploads/` и `storage/audio-import/` — 5.7 GB уже сейчас. Для production нужен S3-совместимый storage или политика очистки (TEMP_FILE_TTL_HOURS=24 реализован ли?).
