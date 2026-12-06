#!/usr/bin/env bash
# STUVIN PostgreSQL backup: explicit target, atomic files, retained ACLs and checksum.
set -euo pipefail
umask 077
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/db-recovery-common.sh"
load_recovery_connection DATABASE_URL

BACKUP_DIR="${BACKUP_DIR:-backups/daily}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
MIN_DISK_GB="${MIN_DISK_GB:-5}"
BACKUP_FILENAME="${BACKUP_FILENAME:-stuvin_prod_backup_$(date +%Y%m%d_%H%M%S).sql.gz}"
[[ "$BACKUP_FILENAME" =~ ^[a-zA-Z0-9][a-zA-Z0-9._-]*\.sql\.gz$ ]] || recovery_fail 'BACKUP_FILENAME must be a simple .sql.gz filename'
[[ "$RETENTION_DAYS" =~ ^[0-9]+$ && "$MIN_DISK_GB" =~ ^[0-9]+$ ]] || recovery_fail 'Retention and minimum disk space must be non-negative integers'
mkdir -p "$BACKUP_DIR"
TARGET_PATH="${BACKUP_DIR}/${BACKUP_FILENAME}"
CHECKSUM_PATH="${TARGET_PATH}.sha256"
[[ ! -e "$TARGET_PATH" && ! -e "$CHECKSUM_PATH" ]] || recovery_fail 'Backup destination already exists'

if [[ "${SKIP_DISK_CHECK:-false}" != true ]]; then
  AVAILABLE_KB=$(df -Pk "$BACKUP_DIR" | tail -1 | awk '{print $4}')
  [[ "$AVAILABLE_KB" -ge $((MIN_DISK_GB * 1024 * 1024)) ]] || recovery_fail 'Insufficient backup disk space'
fi
recovery_sha256 /dev/null >/dev/null
TEMP_DUMP=$(mktemp "${BACKUP_DIR}/.stuvin-backup.XXXXXX")
TEMP_SUM=$(mktemp "${BACKUP_DIR}/.stuvin-checksum.XXXXXX")
trap 'rm -f "$TEMP_DUMP" "$TEMP_SUM"' EXIT
START_TIME=$(date +%s)
printf 'STUVIN backup: database %s, explicit host %s:%s\n' "$DB_NAME" "$DB_HOST" "$DB_PORT"
# Preserve grants and RLS in the archive; cluster roles must already be provisioned at restore.
recovery_db_command pg_dump "$DB_NAME" --no-owner --clean --if-exists | gzip > "$TEMP_DUMP"
[[ -s "$TEMP_DUMP" ]] || recovery_fail 'Backup is empty'
gzip -t "$TEMP_DUMP"
CHECKSUM=$(recovery_sha256 "$TEMP_DUMP")
printf '%s  %s\n' "$CHECKSUM" "$BACKUP_FILENAME" > "$TEMP_SUM"
chmod 0600 "$TEMP_DUMP" "$TEMP_SUM"
# Hard links publish complete files without overwriting an existing archive.
ln "$TEMP_DUMP" "$TARGET_PATH"
ln "$TEMP_SUM" "$CHECKSUM_PATH"
printf 'Backup completed in %ss: %s; SHA-256 %s\n' "$(( $(date +%s) - START_TIME ))" "$TARGET_PATH" "$CHECKSUM"
find "$BACKUP_DIR" -type f -name 'stuvin_prod_backup_*.sql.gz' -mtime +"$RETENTION_DAYS" -delete
find "$BACKUP_DIR" -type f -name 'stuvin_prod_backup_*.sql.gz.sha256' -mtime +"$RETENTION_DAYS" -delete
