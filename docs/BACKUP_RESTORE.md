# Backup & Restore — Piano Trainer

## Backup location

```
/Users/vardahei/piano-backups/
```

On the production server (`vardahei-mac-mini`).

## Nightly PostgreSQL backup

### Manual run

```sh
ssh vardahei-mac-mini "docker exec piano-postgres pg_dump -U piano piano > /Users/vardahei/piano-backups/backup-$(date +%Y%m%d).sql"
```

### Automated via cron

Add to crontab on `vardahei-mac-mini`:

```sh
crontab -e
```

```
# Piano Trainer — nightly PostgreSQL backup (runs at 02:00 daily)
0 2 * * * docker exec piano-postgres pg_dump -U piano piano > /Users/vardahei/piano-backups/backup-$(date +\%Y\%m\%d).sql
```

### Retention policy (suggested)

- Keep 7 daily backups
- Keep 4 weekly backups (Sunday)
- Delete older than 30 days

```sh
# Cleanup script (add to cron after backup)
find /Users/vardahei/piano-backups/ -name "backup-*.sql" -mtime +30 -delete
```

## Restore

```sh
# 1. Stop web and celery (keep DB online)
ssh vardahei-mac-mini
cd /Users/vardahei/piano-trainer
docker compose -f docker-compose.prod.yml --env-file .env.prod stop web celery-worker

# 2. Restore from backup file
docker exec -T piano-postgres psql -U piano piano < /Users/vardahei/piano-backups/backup-YYYYMMDD.sql

# 3. Restart services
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
ls -lh /Users/vardahei/piano-backups/backup-*.sql

# Verify it's a valid SQL dump (has PostgreSQL header)
head -5 /Users/vardahei/piano-backups/backup-YYYYMMDD.sql
# Expected: -- PostgreSQL database dump ...
```

## Rollback (full stack)

```sh
ssh vardahei-mac-mini
cd /Users/vardahei/piano-trainer

# Stop everything
docker compose -f docker-compose.prod.yml --env-file .env.prod down

# Restore DB from backup
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d postgres
docker exec -T piano-postgres psql -U piano piano < /Users/vardahei/piano-backups/backup-YYYYMMDD.sql

# Start full stack
docker compose -f docker-compose.prod.yml --env-file .env.prod up -d
```
