#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Piano Trainer — PostgreSQL backup script
#
# Runs pg_dump inside the piano-postgres container, writes a gzipped SQL
# dump to the backup directory, and removes backups older than 30 days.
#
# Usage:
#   ./tools/backup-postgres.sh
#
# Cron (runs at 02:00 CEST daily):
#   0 2 * * * /Users/vardahei/piano-trainer/tools/backup-postgres.sh >> /Users/vardahei/piano-backups/backup.log 2>&1
# ---------------------------------------------------------------------------
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/Users/vardahei/piano-backups}"
CONTAINER="${CONTAINER:-piano-postgres}"
DB_USER="${DB_USER:-piano}"
DB_NAME="${DB_NAME:-piano}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
TIMESTAMP=$(date +%Y%m%d-%H%M%S)
BACKUP_FILE="${BACKUP_DIR}/piano-${TIMESTAMP}.sql.gz"
LOG_FILE="${BACKUP_DIR}/backup.log"

# ---------------------------------------------------------------------------
# Ensure backup directory exists
# ---------------------------------------------------------------------------
mkdir -p "$BACKUP_DIR"

# ---------------------------------------------------------------------------
# Run pg_dump and gzip
# ---------------------------------------------------------------------------
if docker exec "$CONTAINER" pg_dump -U "$DB_USER" "$DB_NAME" 2>/dev/null | gzip > "$BACKUP_FILE"; then
    SIZE=$(ls -lh "$BACKUP_FILE" | awk '{print $5}')
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] OK  $BACKUP_FILE  ($SIZE)"
else
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] FAIL  pg_dump exited non-zero"
    rm -f "$BACKUP_FILE"
    exit 1
fi

# ---------------------------------------------------------------------------
# Verify gzip integrity
# ---------------------------------------------------------------------------
if ! gzip -t "$BACKUP_FILE" 2>/dev/null; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] FAIL  gzip integrity check failed: $BACKUP_FILE"
    rm -f "$BACKUP_FILE"
    exit 1
fi

# ---------------------------------------------------------------------------
# Remove backups older than RETENTION_DAYS
# ---------------------------------------------------------------------------
DELETED=$(find "$BACKUP_DIR" -name "piano-*.sql.gz" -mtime +"$RETENTION_DAYS" -delete -print 2>/dev/null | wc -l | tr -d ' ')
if [ "$DELETED" -gt 0 ] 2>/dev/null; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] CLEANUP  deleted $DELETED old backup(s) (>${RETENTION_DAYS}d)"
fi

exit 0
