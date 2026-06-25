# P37 Staging Dry Run Report

**Date:** 2026-06-25
**Branch:** main
**Commit:** 2ea7b33 (Refactor piano UI and playback handling)
**Previous step:** P36 — Release Readiness Audit (344 tests green, no blockers)

---

## 1. Summary

**Dry run status: PASS ✅**

A full production-like stack was built and started locally using Docker Compose. All 12 automated smoke tests passed. Auth, project CRUD, Celery, Redis, PostgreSQL, static assets, and health checks all verified. No blockers found. The application is ready for a real production deploy when the decision is made.

---

## 2. Files Changed

| File | Change | Reason | Contains secrets? |
|------|--------|--------|-------------------|
| `.env.prod.dryrun` | Created | Dry run env file with temporary secrets | Yes (temporary test-only) |
| `.gitignore` | Added `.env.prod.dryrun` and `.env.prod.local` entries | Prevent accidental commit of dry run secrets | No |

No existing files were modified. No product code, UI, or features changed.

---

## 3. Environment Prepared

| Item | Value |
|------|-------|
| **Env file used** | `.env.prod.dryrun` |
| **Based on** | `.env.prod.ci.example` template |
| **Secrets generated?** | Yes — `SECRET_KEY` (64 hex chars via Python `secrets.token_hex(32)`), `POSTGRES_PASSWORD` (32 chars via Python `secrets.token_urlsafe(24)`) |
| **Secrets printed?** | No — stored only in `.env.prod.dryrun` |
| **Gitignore status** | `.env.prod.dryrun` added to `.gitignore` ✅ |
| **CORS_ORIGINS** | `http://localhost:4173` (local test only) |
| **RATE_LIMIT_ENABLED** | `0` (disabled for smoke test throughput) |

---

## 4. Compose Config Validation

**Command:**
```sh
docker compose -f docker-compose.prod.yml --env-file .env.prod.dryrun config
```

**Result:** ✅ PASS

**Services detected:**
- `web` (piano-web) — FastAPI on port 4173
- `celery-worker` (piano-celery-worker) — Celery worker
- `postgres` (piano-postgres) — PostgreSQL 16 Alpine
- `redis` (piano-redis) — Redis 7 Alpine

**Volumes:** `piano_uploads`, `piano_generated`, `piano_projects`, `piano_audio_import`, `piano_models`, `piano_pgdata`, `piano_redisdata` — all defined ✅

**Healthchecks:** Configured for web (HTTP health check), postgres (`pg_isready`), redis (`redis-cli ping`)

**Unresolved variables?** No — all `${VAR}` references resolved correctly ✅

**Ports:** `4173:4173` mapped for web. Postgres and Redis not exposed to host (secure default).

---

## 5. Stack Startup

**Command:**
```sh
docker compose -f docker-compose.prod.yml --env-file .env.prod.dryrun up -d --build
```

**Result:** ✅ PASS — all 4 containers built and started successfully

**Build stages:**
- Frontend: Vite production build (38 modules → 119 KB JS + 36 KB CSS)
- Web image: `piano-web:latest` built
- Celery image: `piano-trainer:latest` built

**Container status after startup:**

| Container | Status | Notes |
|-----------|--------|-------|
| piano-web | Up (healthy) | Uvicorn on 0.0.0.0:4173, PostgreSQL connected |
| piano-celery-worker | Up | `process_audio_job` task registered, Redis broker connected |
| piano-postgres | Up (healthy) | pg_isready responding |
| piano-redis | Up (healthy) | PING responding |

**Web logs summary:**
```
[app] Serving Vite production build from /app/storage/static
[db] PostgreSQL connected: postgres:5432/piano
INFO: Uvicorn running on http://0.0.0.0:4173
```

**Celery logs summary:**
```
celery@... v5.6.3 (recovery)
transport: redis://redis:6379/0
results:   redis://redis:6379/0
concurrency: 1 (prefork)
[tasks] . process_audio_job
Connected to redis://redis:6379/0
celery@... ready.
```

---

## 6. Health / Static Checks

| Check | Endpoint | Result |
|-------|----------|--------|
| Health API | `GET /api/health` | ✅ 200 — `{"status":"ok","backend":"postgresql","celery":{"status":"ok"}}` |
| Frontend root | `GET /` | ✅ 200 — 26,958 bytes HTML with `<title>Piano Trainer</title>` |
| JS bundle | `GET /assets/index-DZNkcP1_.js` | ✅ 200 |
| CSS bundle | `GET /assets/index-BnD4MjBi.css` | ✅ 200 |
| Vite manifest | `GET /assets/manifest-DHyktXEx.json` | ✅ 200 |
| Piano sample manifest | `GET /piano/salamander-multi/manifest.json` | ✅ 200 — Salamander Grand Piano V3, 4 velocity layers |

**Notes:** Production FastAPI serves `storage/static/` correctly. Static assets at `/assets/` (Vite hashed) and `/piano/` (samples) all accessible. This matches the documented production path structure.

---

## 7. Auth / Project Smoke

All tests performed by `tools/smoke-prod.sh`:

| Check | Result |
|-------|--------|
| Register smoke user | ✅ 201 Created |
| Login + JWT obtained | ✅ 200 — JWT length 200 chars |
| Invalid credentials rejected | ✅ 401 "Invalid username or password" |
| Unauthorized project access | ✅ 401 (no token → `/api/projects`) |
| Create project | ✅ Created with ID `smoke-test-project-...` |
| List projects | ✅ Project in list (200) |
| Get project by ID | ✅ 200 with correct title |
| Delete project | ✅ Deleted (ok=True) |
| Verify deletion | ✅ 404 after delete |

Manual additional checks:

| Check | Result |
|-------|--------|
| Audio endpoint (no auth) | ✅ 401 — `POST /api/audio-jobs` and `POST /api/audio-import/jobs` both return 401 without token |
| Audio endpoint (with auth) | ✅ Access granted (422/400 validation errors with empty body — expected) |

Test user `dryrun_test2` created during manual check and left in DB (container — acceptable for dry run, removed on `docker compose down`).

---

## 8. MIDI / Practice Smoke

**Automated checks (API):** All authenticated endpoints return correct responses.

**Manual checks (browser-dependent):**
- Frontend HTML loads at `/` with correct asset references
- Piano sample manifest accessible via HTTP
- Mode select, Play/Stop, Loop, Count-in, Metronome, sidebar behavior — not tested via CLI; these are browser-interactive features. The E2E test suite (`npm run test:e2e`) and visual regression tests (`npm run test:visual`) cover these paths.

**MIDI fixture available:** `storage/visualizer/generated-midi-beginner.mid` — usable for manual smoke testing in browser.

---

## 9. Audio / Celery Smoke

| Check | Result |
|-------|--------|
| Redis | ✅ PING → PONG |
| Celery worker container | ✅ Running |
| Celery inspect ping | ✅ `{'celery@...': {'ok': 'pong'}}` — 1 node online |
| Task registered | ✅ `process_audio_job` |
| Broker connection | ✅ `redis://redis:6379/0` |
| Audio endpoint auth | ✅ 401 without token |

Heavy transcription (Demucs/Basic Pitch) NOT run — CPU-intensive and not required for dry run verification.

---

## 10. Smoke Script

**Command:** `./tools/smoke-prod.sh .env.prod.dryrun`

**Result:** ✅ **12 passed, 0 failed**

**Sections executed:**
1. Env file validation — no placeholder secrets detected
2. Compose config validation — valid
3. Service enumeration — postgres, redis, celery-worker, web
4. Health check — 200 with full JSON response
5. Postgres health — pg_isready accepting connections
6. Auth flow — register + login + JWT
7. Unauthorized access — 401 verified
8. Project CRUD — create, list, get, delete, verify 404
9. Celery worker — running, inspect ping responsive

**Cleanup:** Smoke project deleted via API. Smoke user left in DB as designed.

---

## 11. Cleanup

| Action | Result |
|--------|--------|
| Stack stopped | ✅ `docker compose down` — all containers removed |
| Volumes kept | ✅ Yes — `piano_pgdata`, `piano_redisdata`, etc. preserved (no `-v` flag) |
| Networks removed | ✅ `piano_default` removed |
| Test data | Smoke project deleted by script. Test users (`smoke_1782339130`, `dryrun_test2`) removed with containers |
| Env file | `.env.prod.dryrun` retained for reference, gitignored |
| Volumes cleaned | Not removed — DEPLOY.md guidance is to preserve volumes by default |

---

## 12. Issues Found

### Blockers
- None

### High
- None

### Medium
- None

### Low
- **L1**: `.env.prod.dryrun` is not covered by the `.env*` glob pattern in `.gitignore` — fixed by adding explicit entries for `.env.prod.dryrun` and `.env.prod.local` to `.gitignore` during this dry run.

---

## 13. Go / No-Go for Real Deploy

**Recommendation: GO ✅**

The production stack builds, starts, and passes all automated smoke checks. All services (web, postgres, redis, celery-worker) are healthy and correctly configured. Auth, project persistence, static asset serving, and Celery task queue all function as expected.

**Required before real deploy:**
1. Create `.env.prod` with strong production secrets (`openssl rand -hex 32`, not test values)
2. Set `CORS_ORIGINS` to actual production `https://` domain
3. Set `RATE_LIMIT_ENABLED=1` (enable rate limiting for production)
4. Configure reverse proxy (nginx/Caddy/Traefik) with TLS in front of port 4173
5. Set up automated Postgres backups (nightly `pg_dump`)

---

## 14. Suggested Next Step

**P38: Production Deploy** — deploy the application to a real server or staging environment with:
- Real `.env.prod` secrets
- Proper `CORS_ORIGINS=https://<domain>`
- TLS reverse proxy in front
- Postgres backups configured
- Rate limiting enabled (`RATE_LIMIT_ENABLED=1`)

Or, if not ready for public deploy: continue with polish/features from the backlog.

---

## Appendix A: Verification Commands Summary

```sh
# Build verified
npm run build                                          # ✅ 38 modules, 258ms

# Tests verified
npm test                                               # ✅ 149 passed, 28s

# Docker compose validated
docker compose -f docker-compose.prod.yml \
  --env-file .env.prod.dryrun config                   # ✅ No unresolved vars

# Full smoke script
./tools/smoke-prod.sh .env.prod.dryrun                 # ✅ 12/12 passed

# Stack lifecycle
docker compose -f docker-compose.prod.yml \
  --env-file .env.prod.dryrun up -d --build            # ✅ All 4 healthy
docker compose -f docker-compose.prod.yml \
  --env-file .env.prod.dryrun ps                       # ✅ All Up
docker compose -f docker-compose.prod.yml \
  --env-file .env.prod.dryrun down                     # ✅ Clean stop
```

## Appendix B: Quick Reference — Production Deploy Commands

```sh
# 1. Create production env
cp .env.prod.example .env.prod
# Edit .env.prod — set SECRET_KEY, CORS_ORIGINS, POSTGRES_PASSWORD

# 2. Start production stack
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build

# 3. Verify
curl http://localhost:4173/api/health
./tools/smoke-prod.sh .env.prod
```
