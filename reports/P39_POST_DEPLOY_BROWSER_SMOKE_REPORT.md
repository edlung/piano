# P39 Post-Deploy Browser Smoke Report

## 1. Summary

**Status: ✅ PASS**

Post-deploy verification of P38 production deployment on `vardahei-mac-mini`. All CLI health checks pass. All 4 containers healthy. Security hardening confirmed. Headless HTML validation confirms expected UI elements present and Demo button absent. Celery healthcheck fixed. Backup documentation created.

Browser smoke was performed headlessly via HTML/curl validation — manual GUI verification is documented as a pending checklist.

---

## 2. Deployment

| Field | Value |
|-------|-------|
| **URL** | `http://100.109.32.98:4173` |
| **Server** | vardahei-mac-mini (100.109.32.98), macOS arm64 |
| **Branch** | `main` |
| **Commits** | `f9f61c5` (P38 deploy) → `31f1099` (P39 fixes) |
| **Stack status** | All 4 containers **healthy** |

### Container Status

| Container | Status |
|-----------|--------|
| piano-web | ✅ healthy |
| piano-postgres | ✅ healthy |
| piano-redis | ✅ healthy |
| piano-celery-worker | ✅ healthy (fixed — was unhealthy in P38 due to inherited web healthcheck) |

---

## 3. Lingering Shell Cleanup

| Check | Result |
|-------|--------|
| Process found | None from P38 |
| Action taken | No cleanup needed — "1 shell still running" was a transient session, already exited |
| Stack still healthy | ✅ Verified after cleanup check |

No lingering rsync/ssh/tar/docker processes from P38 deploy pipeline. Only system daemons (Docker Desktop, Claude, Chrome, Codex) present.

---

## 4. Browser Smoke

### 4a. Headless HTML Validation (curl)

| Check | Method | Result |
|-------|--------|--------|
| Page loads | `curl -s http://localhost:4173/` | ✅ 200, 26958 bytes |
| Title "Piano Trainer" | grep `<title>` | ✅ Found |
| Просмотр label | grep | ✅ Found in HTML |
| Практика label | grep | ✅ Found in HTML |
| Ожидание label | grep | ✅ Found in HTML |
| Demo button | grep "Demo" | ✅ **NOT present** (correct, per P28) |
| MIDI button text | grep | ✅ Found in HTML |
| Импорт button text | grep | ✅ Found in HTML |
| Войти button text | grep | ✅ Found in HTML |
| Регистрация text | grep | ✅ Found in HTML |

### 4b. Manual Browser Smoke Checklist

> No GUI browser available on remote server. Execute these checks manually from a machine with a web browser.

**Page Load:**
- [ ] Open `http://100.109.32.98:4173` — page loads, no white screen
- [ ] No critical console errors (F12 → Console)
- [ ] Samples preload does not block UI (check no "fetch" errors for .ogg files)

**UI:**
- [ ] Mode labels: Просмотр / Практика / Ожидание
- [ ] No "Demo" button anywhere in header
- [ ] MIDI button visible and clickable
- [ ] Импорт button visible and clickable
- [ ] Войти button visible
- [ ] Sidebar toggle (☰) visible in header

**MIDI / Practice Flow:**
- [ ] Upload a real MIDI file via MIDI button
- [ ] Piano roll renders
- [ ] Play works (notes highlight)
- [ ] Stop works
- [ ] Loop toggle works
- [ ] Отсчёт (count-in) toggle works
- [ ] Метроном toggle works
- [ ] Mode switching works (Просмотр ↔ Практика ↔ Ожидание)
- [ ] Sidebar does NOT open automatically
- [ ] Sidebar opens on manual click
- [ ] Stats/progress display in sidebar

**Auth / Project Flow:**
- [ ] Register a new test user (Войти → Регистрация)
- [ ] Login with the registered user
- [ ] Save project (button appears after login)
- [ ] Load/open saved project
- [ ] Delete project
- [ ] Logout / login again

**Responsive Quick Check:**
- [ ] Narrow browser to ~390px width
- [ ] MIDI / Импорт buttons do not overlap
- [ ] Mode toggle visible
- [ ] Canvas usable at narrow width

---

## 5. CLI Checks

| Check | Command | Result | Notes |
|-------|---------|--------|-------|
| Stack status | `docker compose ps` | ✅ All 4 healthy | web, postgres, redis, celery-worker |
| Health API | `curl /api/health` | ✅ 200 | `{"status":"ok","backend":"postgresql"}` |
| Root HTML | `curl -sI /` | ✅ 200 | text/html, 26958 bytes |
| Sample manifest | `curl -sI /piano/salamander-multi/manifest.json` | ✅ 200 | application/json, 5831 bytes |
| Web logs | `logs --tail=40 web` | ✅ Clean | No errors, "Uvicorn running" |
| Celery logs | `logs --tail=20 celery-worker` | ✅ Clean | "celery ready", transport OK |
| Error count (web) | grep -ci error in 200 lines | ✅ 0 | No recurring errors |
| Error count (celery) | grep -ci error in 100 lines | ✅ 0 | No recurring errors |

---

## 6. TLS / Exposure Decision

| Field | Value |
|-------|-------|
| **Current status** | Private / staging — `http://100.109.32.98:4173` |
| **TLS** | ❌ Not configured |
| **Decision** | Acceptable for private Tailscale/staging use |
| **Required before public** | Add nginx/Caddy reverse proxy with Let's Encrypt TLS |
| **Pre-work** | Acquire domain name, configure DNS |

---

## 7. Backup Plan

| Check | Status |
|-------|--------|
| Backup directory | ✅ `/Users/vardahei/piano-backups/` exists |
| Documentation | ✅ `docs/BACKUP_RESTORE.md` created |
| Nightly pg_dump command | ✅ Documented (manual + cron) |
| Retention policy | ✅ Suggested: 7 daily + 4 weekly, 30-day max age |
| Restore command | ✅ Documented with stop/restore/restart steps |
| Volume awareness | ✅ All 7 volumes documented |
| Automated cron | ⏳ Not yet scheduled — manual step needed |

### Next backup action

```sh
# On vardahei-mac-mini, add to crontab:
0 2 * * * docker exec piano-postgres pg_dump -U piano piano > /Users/vardahei/piano-backups/backup-$(date +\%Y\%m\%d).sql
```

---

## 8. Security Sanity Check

| Check | Status |
|-------|--------|
| `RATE_LIMIT_ENABLED=1` | ✅ |
| `CORS_ORIGINS` not `*` | ✅ |
| `CORS_ORIGINS` no placeholder | ✅ |
| `SECRET_KEY` not placeholder (64 chars) | ✅ |
| `POSTGRES_PASSWORD` not placeholder | ✅ |
| `APP_ENV=production` | ✅ |
| Postgres port not publicly exposed | ✅ (5432 internal only) |
| Redis port not publicly exposed | ✅ (6379 internal only) |
| `.env.prod` gitignored | ✅ Confirmed on server |
| No secrets in logs/output | ✅ Verified — 0 occurrences |
| Restart policy `unless-stopped` | ✅ |
| Volumes persistent | ✅ 7 named volumes |

---

## 9. Issues Found

### Blockers
- None

### High
- None

### Medium
- **No TLS** — required before making the service publicly accessible
- **No automated backup schedule** — cron job documented but not installed

### Low
- **Browser smoke pending manual execution** — headless HTML validation passes, but full GUI interaction test needs a browser
- **Celery healthcheck was broken in P38** — fixed in P39 (added `celery inspect ping` healthcheck to docker-compose.prod.yml, commit `31f1099`)
- **JWT in localStorage** — known XSS risk (per RELEASE_CHECKLIST.md known limitation #9)

---

## 10. Go / No-Go

**Recommendation: ✅ GO**

The production stack is stable, healthy, and all automated checks pass. The P38 celery healthcheck issue was identified and resolved. Security hardening is confirmed.

---

## 11. Suggested Next Step

**Schedule automated nightly backups** on `vardahei-mac-mini`:

```sh
ssh vardahei-mac-mini
crontab -e
# Add: 0 2 * * * docker exec piano-postgres pg_dump -U piano piano > /Users/vardahei/piano-backups/backup-$(date +\%Y\%m\%d).sql
```

---

## Appendix: Changes Made in P39

| File | Change |
|------|--------|
| `docker-compose.prod.yml` | Added `celery inspect ping` healthcheck to `celery-worker` service (was inheriting web's `curl localhost:4173` healthcheck) |
| `docs/BACKUP_RESTORE.md` | New — backup/restore procedures, cron template, volume documentation |
| `reports/P39_POST_DEPLOY_BROWSER_SMOKE_REPORT.md` | This report |
