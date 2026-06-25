# P40 Nightly Backups Report

## 1. Summary

**Status: ✅ PASS**

Automated nightly PostgreSQL backups configured on `vardahei-mac-mini`. Script created, cron installed, manual backup verified. Restore-readiness confirmed without destructive testing. Production stack remains healthy.

---

## 2. Files Changed

| File | Change | Contains secrets? |
|------|--------|-------------------|
| `tools/backup-postgres.sh` | **New** — backup script (executable) | No |
| `docs/BACKUP_RESTORE.md` | Updated — script path, cron entry, gzip format, restore warnings, rollback safety backup | No |

---

## 3. Backup Script

| Field | Value |
|-------|-------|
| **Path** | `/Users/vardahei/piano-trainer/tools/backup-postgres.sh` |
| **Executable** | ✅ `chmod +x` |
| **Tracked in repo** | ✅ `tools/backup-postgres.sh` |
| **Shell** | bash, `set -euo pipefail` |

### Behavior

1. Creates backup directory if missing
2. Runs `docker exec piano-postgres pg_dump -U piano piano`
3. Pipes through `gzip` → writes `piano-YYYYMMDD-HHMMSS.sql.gz`
4. Verifies `gzip -t` integrity; deletes file on failure
5. Cleans up backups older than `RETENTION_DAYS` (default: 30)
6. Logs one-line `OK`/`FAIL`/`CLEANUP` with timestamp
7. Exits non-zero on failure

### Configurable env vars

| Variable | Default | Description |
|----------|---------|-------------|
| `BACKUP_DIR` | `/Users/vardahei/piano-backups` | Output directory |
| `CONTAINER` | `piano-postgres` | Docker container name |
| `DB_USER` | `piano` | PostgreSQL user |
| `DB_NAME` | `piano` | PostgreSQL database |
| `RETENTION_DAYS` | `30` | Auto-delete threshold |

---

## 4. Manual Backup Verification

| Check | Result |
|-------|--------|
| **Backup file** | `piano-20260625-113443.sql.gz` |
| **Size** | 1.3 KB (fresh DB — smoke user only) |
| **Gzip integrity** | ✅ `gzip -t` passed |
| **pg_dump header** | ✅ `-- PostgreSQL database dump` (version 16.13) |
| **No restore performed** | ✅ Confirmed — read-only verification only |

### Header excerpt

```sql
--
-- PostgreSQL database dump
--
-- Dumped from database version 16.13
-- Dumped by pg_dump version 16.13
```

---

## 5. Cron Installation

| Field | Value |
|-------|-------|
| **Schedule** | Daily at **02:00 CEST** (UTC+2) |
| **Crontab entry** | `0 2 * * * /Users/vardahei/piano-trainer/tools/backup-postgres.sh >> /Users/vardahei/piano-backups/backup.log 2>&1` |
| **Log file** | `/Users/vardahei/piano-backups/backup.log` |
| **Crontab verified** | ✅ `crontab -l` shows entry |
| **Duplicate prevention** | ✅ Script checked for existing entry before adding |
| **Timezone** | CEST (Central European Summer Time, UTC+2) |
| **Existing entries preserved** | ✅ No prior crontab existed |

---

## 6. Restore Readiness

| Check | Status |
|-------|--------|
| Restore command documented | ✅ `docs/BACKUP_RESTORE.md` |
| Destructive warning present | ✅ "⚠️ DESTRUCTIVE — this replaces the entire database" |
| Pre-restore safety backup step | ✅ Run `backup-postgres.sh` before restoring |
| Stop-app-before-restore step | ✅ Stop web + celery, keep postgres running |
| Gzip decompress step | ✅ `gunzip -k` before `psql` |
| Rollback section updated | ✅ Full stack rollback with safety backup |
| Non-destructive verification | ✅ gzip integrity + pg_dump header confirmed |
| No restore into production | ✅ Confirmed |

---

## 7. Production Health After Setup

| Check | Result |
|-------|--------|
| piano-web | ✅ Up 41 min (healthy) |
| piano-postgres | ✅ Up 41 min (healthy) |
| piano-redis | ✅ Up 41 min (healthy) |
| piano-celery-worker | ✅ Up 33 min (healthy) |
| `/api/health` | ✅ `{"status":"ok","backend":"postgresql"}` |

No disruption during backup setup. Stack remained healthy throughout.

---

## 8. Issues Found

### Blockers
- None

### High
- None

### Medium
- None

### Low
- **Backup file is small (1.3 KB)** — expected for a fresh database with only one smoke user. Size will grow with real usage. Monitor periodically.
- **No off-site backup** — backups live on the same machine as the database. Acceptable for staging; consider rsync to another host for production-grade durability.

---

## 9. Go / No-Go

**Recommendation: ✅ GO**

Backup automation is configured, tested, and documented. Production stack unaffected. Restore procedure is documented and verified non-destructively.

---

## 10. Suggested Next Step

**Verify first automatic backup** tomorrow morning:

```sh
ssh vardahei-mac-mini
ls -lh /Users/vardahei/piano-backups/piano-20260626-*.sql.gz
cat /Users/vardahei/piano-backups/backup.log
```

---

## Appendix: Quick Reference

```sh
# Manual backup
ssh vardahei-mac-mini '/Users/vardahei/piano-trainer/tools/backup-postgres.sh'

# Check cron
ssh vardahei-mac-mini 'crontab -l'

# List backups
ssh vardahei-mac-mini 'ls -lh /Users/vardahei/piano-backups/'

# Verify latest backup
ssh vardahei-mac-mini 'gunzip -c $(ls -t /Users/vardahei/piano-backups/piano-*.sql.gz | head -1) | head -10'

# View backup log
ssh vardahei-mac-mini 'cat /Users/vardahei/piano-backups/backup.log'
```
