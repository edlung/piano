# PostgreSQL and Docker recovery (historical)

This document describes an earlier deployment. Its host paths, scheduled tasks and retention claims have not been verified on the current installation. For the Mac mini SQLite setup use [BACKUP_RESTORE.md](BACKUP_RESTORE.md).

## Backup location

```
/Users/vardahei/piano-backups/
```

On the production server (`vardahei-mac-mini`).

## Nightly PostgreSQL backup

### Automated (cron)

Installed on `vardahei-mac-mini` via crontab:

```
# Piano Trainer — nightly PostgreSQL backup (02:00 CEST)
0 2 * * * /Users/vardahei/piano-trainer/tools/backup-postgres.sh >> /Users/vardahei/piano-backups/backup.log 2>&1
```

Output goes to `/Users/vardahei/piano-backups/backup.log`.

### Manual run

```sh
ssh vardahei-mac-mini '/Users/vardahei/piano-trainer/tools/backup-postgres.sh'
```

### Script behavior (`tools/backup-postgres.sh`)

- Runs `pg_dump -U piano piano` inside the `piano-postgres` container
- Outputs gzipped file: `piano-YYYYMMDD-HHMMSS.sql.gz`
- Verifies gzip integrity after write
- Deletes backups older than `RETENTION_DAYS` (default: 30 days)
- Logs one-line success/failure with timestamp
- Exits non-zero on failure

### Retention policy

- Backups kept for **30 days** (configurable via `RETENTION_DAYS` env var)
- Old backups auto-deleted by the script on each run
- Backup filename includes timestamp for easy identification

## Restore

> ⚠️ **DESTRUCTIVE** — this replaces the entire database with the backup content.
> Always take a fresh backup before restoring:
> ```sh
> /Users/vardahei/piano-trainer/tools/backup-postgres.sh
> ```

```sh
# 1. Stop web and celery (keep DB online)
ssh vardahei-mac-mini
cd /Users/vardahei/piano-trainer
docker compose -f docker-compose.prod.yml --env-file .env.prod stop web celery-worker

# 2. If backup is gzipped, decompress first
gunzip -k /Users/vardahei/piano-backups/piano-YYYYMMDD-HHMMSS.sql.gz

# 3. Restore from backup file
docker exec -T piano-postgres psql -U piano piano < /Users/vardahei/piano-backups/piano-YYYYMMDD-HHMMSS.sql

# 4. Restart services
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d
```

## Docker volumes

These named volumes persist across `docker compose down` (without `-v`):

| Volume | Content |
|--------|---------|
| `piano-trainer_piano_pgdata` | PostgreSQL data directory |
| `piano-trainer_piano_redisdata` | Redis RDB/AOF persistence |
| `piano-trainer_piano_uploads` | Uploaded files |
| `piano-trainer_piano_generated` | Generated MIDI/audio |
| `piano-trainer_piano_projects` | Saved project files |
| `piano-trainer_piano_audio_import` | Audio import temp files |
| `piano-trainer_piano_models` | ML model checkpoints |

### Volume backup (optional, large)

```sh
# Backup all volumes as tar archives
for vol in $(docker volume ls --format '{{.Name}}' | grep piano); do
  docker run --rm -v $vol:/data -v /Users/vardahei/piano-backups:/backup alpine \
    tar czf /backup/${vol}-$(date +%Y%m%d).tar.gz -C /data .
done
```

Restoring volumes is rarely needed — the PostgreSQL dump covers all critical data. Volumes can be recreated by the application.

## Verification

After backup, verify the dump is valid:

```sh
# Check file size > 0
ls -lh /Users/vardahei/piano-backups/piano-*.sql.gz

# Verify gzip integrity
gzip -t /Users/vardahei/piano-backups/piano-YYYYMMDD-HHMMSS.sql.gz

# Inspect pg_dump header (without decompressing to disk)
gunzip -c /Users/vardahei/piano-backups/piano-YYYYMMDD-HHMMSS.sql.gz | head -5
# Expected: -- PostgreSQL database dump ...
```

## Rollback (full stack)

```sh
ssh vardahei-mac-mini
cd /Users/vardahei/piano-trainer

# Take a safety backup first
./tools/backup-postgres.sh

# Stop everything
docker compose -f docker-compose.prod.yml --env-file .env.prod down

# Start only postgres
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d postgres

# Restore DB from backup
gunzip -k /Users/vardahei/piano-backups/piano-YYYYMMDD-HHMMSS.sql.gz
docker exec -T piano-postgres psql -U piano piano < /Users/vardahei/piano-backups/piano-YYYYMMDD-HHMMSS.sql

# Start full stack
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d
```
