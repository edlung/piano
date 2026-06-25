# P38 Production Deploy Report

## 1. Summary

**Status: ✅ PASS**

Full production deploy to `vardahei-mac-mini` (100.109.32.98) completed successfully. All 4 Docker services healthy, 12/12 smoke tests passed, no blockers.

---

## 2. Deployment Target

| Field | Value |
|-------|-------|
| **Server** | vardahei-mac-mini (100.109.32.98) |
| **Domain** | none (localhost-only, no public DNS) |
| **Deploy type** | production (single-host Docker Compose) |
| **Branch** | `main` |
| **Commit** | `f9f61c5` — "Pre-P38 production deploy snapshot" |
| **Access URL** | `http://100.109.32.98:4173` |

---

## 3. Files Changed

| File | Change | Contains secrets? |
|------|--------|-------------------|
| `.env.prod` | Created from `.env.prod.example` with generated secrets | **Yes** (gitignored) |
| All project files | Committed in `f9f61c5` — 379 files, pre-deploy snapshot | No |

No product logic, UI, audio, or scoring changes. Deploy-only activity.

---

## 4. Environment Validation

| Check | Status |
|-------|--------|
| Env file | `.env.prod` (gitignored) |
| `APP_ENV=production` | ✅ |
| `SECRET_KEY` | ✅ Generated (`openssl rand -hex 32`), 64 chars |
| `POSTGRES_PASSWORD` | ✅ Generated (`openssl rand -hex 24`), 48 chars |
| `POSTGRES_USER=piano` | ✅ |
| `POSTGRES_DB=piano` | ✅ |
| `CORS_ORIGINS` | ✅ `http://localhost:4173,http://localhost:5173` — no wildcard, no placeholder |
| `RATE_LIMIT_ENABLED=1` | ✅ |
| Secrets printed | ❌ None printed |
| `DATABASE_URL` | ✅ Composed from env vars |
| `REDIS_URL` | ✅ `redis://redis:6379/0` |

---

## 5. Reverse Proxy / TLS

| Field | Value |
|-------|-------|
| **Proxy type** | None (direct access via `http://100.109.32.98:4173`) |
| **TLS** | ❌ Not configured — no domain |
| **Reason** | User selected "без домена (localhost)" — local/staging access only |

If a public domain is added later:
- Set up nginx/Caddy with TLS
- Update `CORS_ORIGINS` to `https://<domain>`
- Proxy to `127.0.0.1:4173`

---

## 6. Backup / Rollback Prep

| Check | Status |
|-------|--------|
| Backup directory | ✅ `/Users/vardahei/piano-backups/` created |
| Existing DB | No pre-existing production DB (first deploy) |
| DB backup | N/A — no existing data to backup |
| Volumes preserved | ✅ All 7 volumes retained (`docker compose down` without `-v`) |

### Rollback command

```sh
ssh vardahei-mac-mini
cd /Users/vardahei/piano-trainer
docker compose -f docker-compose.prod.yml --env-file .env.prod down
git checkout <previous_commit_or_tag>
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```

### Backup commands

```sh
# PostgreSQL dump
ssh vardahei-mac-mini "docker exec piano-postgres pg_dump -U piano piano > /Users/vardahei/piano-backups/backup-\$(date +%Y%m%d).sql"

# Restore
ssh vardahei-mac-mini "docker exec -T piano-postgres psql -U piano piano < /Users/vardahei/piano-backups/backup-YYYYMMDD.sql"
```

---

## 7. Stack Deploy

| Check | Status |
|-------|--------|
| Compose config | ✅ Valid — 4 services |
| Build | ✅ `piano-trainer:latest` + `piano-trainer-web` built |
| **piano-web** | ✅ Running, healthy, port 4173 |
| **piano-postgres** | ✅ Running, healthy (PostgreSQL 16.13) |
| **piano-redis** | ✅ Running, healthy (Redis 7-alpine) |
| **piano-celery-worker** | ✅ Running, Celery ready, 1 task registered |

### Key log excerpts (no errors)

```
piano-web:
  [app] Serving Vite production build from /app/storage/static
  [db] PostgreSQL connected: postgres:5432/piano
  Uvicorn running on http://0.0.0.0:4173

piano-celery-worker:
  transport: redis://redis:6379/0
  results:   redis://redis:6379/0
  concurrency: 1 (prefork)
  celery@... ready.
```

---

## 8. Health Checks

| Check | URL | Result |
|-------|-----|--------|
| Local health API | `http://localhost:4173/api/health` | ✅ 200 — `{"status":"ok","backend":"postgresql",...}` |
| Local root HTML | `http://localhost:4173/` | ✅ 200 — `text/html`, 26958 bytes |
| Sample manifest | `http://localhost:4173/piano/salamander-multi/manifest.json` | ✅ 200 — `application/json`, 5831 bytes |

No public domain configured; external HTTPS checks skipped.

---

## 9. Smoke Script

| Check | Result |
|-------|--------|
| Command | `bash tools/smoke-prod.sh .env.prod` |
| Total checks | **12/12 passed** |
| Env validation | ✅ No placeholder secrets detected |
| Compose config | ✅ Valid |
| Health check | ✅ `GET /api/health` → 200 |
| Postgres | ✅ `pg_isready` — accepting connections |
| Auth register | ✅ `POST /api/auth/register` → 201 |
| Auth login | ✅ `POST /api/auth/token` → JWT (200 chars) |
| Unauthorized guard | ✅ `GET /api/projects` without token → 401 |
| Project create | ✅ `POST /api/projects` → created |
| Project list | ✅ `GET /api/projects` → project in list |
| Project get | ✅ `GET /api/projects/{id}` → title OK |
| Project delete | ✅ `DELETE /api/projects/{id}` → ok=True |
| Delete verify | ✅ `GET /api/projects/{id}` after delete → 404 |
| Celery worker | ✅ Container running, `celery inspect ping` → pong |

Smoke user `smoke_1782377666` left in DB (acceptable). Smoke project deleted via API.

---

## 10. Browser Smoke

Browser smoke was not performed — no GUI browser available on the remote headless context. Recommended manual checks:

- [ ] Open `http://100.109.32.98:4173` in a browser
- [ ] App loads, no console errors
- [ ] Mode labels: Просмотр / Практика / Ожидание
- [ ] No Demo button
- [ ] MIDI button works
- [ ] Импорт button works
- [ ] Upload MIDI → piano roll renders
- [ ] Play / Stop works
- [ ] Loop / Отсчёт / Метроном toggles work
- [ ] Sidebar starts collapsed, opens manually
- [ ] Register / Login works
- [ ] Save / Load / Delete project works
- [ ] Mobile viewport quick check

---

## 11. Security / Hardening Check

| Check | Status |
|-------|--------|
| `RATE_LIMIT_ENABLED=1` | ✅ |
| `CORS_ORIGINS` — no wildcard `*` | ✅ |
| `CORS_ORIGINS` — no placeholder domain | ✅ |
| `SECRET_KEY` — not placeholder | ✅ (64 hex chars) |
| `POSTGRES_PASSWORD` — not placeholder | ✅ (48 hex chars) |
| Postgres port not exposed publicly | ✅ (5432 internal only) |
| Redis port not exposed publicly | ✅ (6379 internal only) |
| TLS active | ❌ No domain — deferred |
| Restart policy active | ✅ `unless-stopped` |
| Backups planned | ✅ Directory created, commands documented |
| Logs accessible | ✅ `docker compose logs` working |
| Volumes persistent | ✅ 7 named volumes, survive `down` without `-v` |

---

## 12. Issues Found

### Blockers
- None

### High
- None

### Medium
- **No TLS** — acceptable for staging/internal use. Required before public access.
- **No automated backups** — `pg_dump` command documented but not scheduled (no cron).

### Low
- **Browser smoke pending** — needs manual verification from a machine with a GUI browser.
- **No container registry** — images built locally on the Mac, no push to registry (known limitation #10 in RELEASE_CHECKLIST.md).
- **JWT in localStorage** — known XSS risk (known limitation #9).

---

## 13. Go / No-Go

**Recommendation: ✅ GO**

All automated checks pass. The stack is stable, healthy, and serving correctly. Zero blockers.

**Required follow-up before public exposure:**
1. Add TLS via reverse proxy (nginx/Caddy)
2. Set real domain in `CORS_ORIGINS`

---

## 14. Suggested Next Step

**Configure automated nightly PostgreSQL backups** via cron on vardahei-mac-mini:

```sh
# Add to crontab on vardahei-mac-mini:
0 2 * * * docker exec piano-postgres pg_dump -U piano piano > /Users/vardahei/piano-backups/backup-$(date +\%Y\%m\%d).sql
```

---

## Appendix: Quick Reference

```sh
# SSH to server
ssh vardahei-mac-mini

# Project directory
cd /Users/vardahei/piano-trainer

# Access URL
open http://100.109.32.98:4173

# View logs
docker compose -f docker-compose.prod.yml --env-file .env.prod logs -f web

# Restart
docker compose -f docker-compose.prod.yml --env-file .env.prod restart

# Stop
docker compose -f docker-compose.prod.yml --env-file .env.prod down

# Rebuild and restart
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d --build
```
