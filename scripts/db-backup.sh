#!/usr/bin/env bash
set -euo pipefail
umask 077

# ==============================================================
# Automated MySQL Backup Script for Genyxo Platform
# ==============================================================

BACKUP_DIR="${BACKUP_DIR:-/var/backups/genyxo}"
RETENTION_DAYS="${RETENTION_DAYS-14}"
DATE="$(date +"%Y%m%d_%H%M%S")"
CONTAINER_NAME="${MYSQL_CONTAINER:-genyxo-mysql}"
DB_NAME="${MYSQL_DATABASE:-${MYSQLDATABASE:-genyxo}}"
BACKUP_USER="${MYSQL_BACKUP_USER:-root}"

if [[ ! "$RETENTION_DAYS" =~ ^[0-9]+$ ]]; then
    echo "==> [Backup Error] RETENTION_DAYS must be a non-negative integer." >&2
    exit 1
fi

if [[ ! "$DB_NAME" =~ ^[A-Za-z0-9_-]+$ ]]; then
    echo "==> [Backup Error] Invalid DB_NAME: ${DB_NAME}" >&2
    exit 1
fi

mkdir -p "$BACKUP_DIR"

if command -v flock >/dev/null 2>&1; then
    exec 9>"${BACKUP_DIR}/.backup.lock"
    if ! flock -n 9; then
        echo "==> [Backup Error] Another backup process is already running." >&2
        exit 1
    fi
fi

RUNNING_CONTAINERS="$(docker ps --format '{{.Names}}')"
if ! grep -Fxq -- "$CONTAINER_NAME" <<< "$RUNNING_CONTAINERS"; then
    echo "==> [Backup Error] Container ${CONTAINER_NAME} is not running!" >&2
    exit 1
fi

TEMP_FILE="$(mktemp "${BACKUP_DIR}/genyxo_backup_${DATE}_XXXXXX.sql.gz.tmp")"
trap 'rm -f -- "$TEMP_FILE"' EXIT
trap 'exit 1' HUP INT TERM
BACKUP_FILE="${TEMP_FILE%.tmp}"

echo "==> [Backup] Starting MySQL backup for database '${DB_NAME}'..."
docker exec "$CONTAINER_NAME" \
    sh -c 'MYSQL_PWD="${MYSQL_BACKUP_PASSWORD:-$MYSQL_ROOT_PASSWORD}" exec mysqldump -u"$1" --single-transaction --quick --routines --events --hex-blob --databases -- "$2"' \
    sh "$BACKUP_USER" "$DB_NAME" | gzip > "$TEMP_FILE"

if [ ! -s "$TEMP_FILE" ] || ! gzip -t "$TEMP_FILE"; then
    echo "==> [Backup Error] Generated backup archive is empty or corrupted!" >&2
    exit 1
fi

mv -- "$TEMP_FILE" "$BACKUP_FILE"
echo "==> [Backup] Backup created successfully: $BACKUP_FILE"
echo "==> [Backup] Size: $(du -h "$BACKUP_FILE" | cut -f1)"

# Clean up older backups only after verified new backup
echo "==> [Backup] Cleaning up backups older than ${RETENTION_DAYS} days..."
find "$BACKUP_DIR" -maxdepth 1 -type f -name "genyxo_backup_*.sql.gz" -mtime +"$RETENTION_DAYS" -delete
echo "==> [Backup] Cleanup complete."
