#!/usr/bin/env bash
# STUVIN migration: explicit endpoint, verified backup, no fallback after failure.
set -euo pipefail
umask 077
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
source "${SCRIPT_DIR}/db-recovery-common.sh"
cd "$ROOT_DIR"

DRY_RUN=false
if [[ "${1:-}" == --dry-run && $# -eq 1 ]]; then
  DRY_RUN=true
elif [[ $# -ne 0 ]]; then
  recovery_fail 'Usage: safe-migrate.sh [--dry-run]'
fi
[[ -n "${DATABASE_URL:-}" ]] || recovery_fail 'DATABASE_URL must explicitly select the migration endpoint'
command -v pnpm >/dev/null 2>&1 || recovery_fail 'pnpm is required; no automatic executor or endpoint fallback is permitted'
node <<'JS'
try {
  const url = new URL(process.env.DATABASE_URL)
  const allowed = new Set(['schema','sslmode','sslrootcert','sslcert','sslkey','connection_limit','pool_timeout','pgbouncer','connect_timeout','socket_timeout'])
  if (url.searchParams.has('schema') && url.searchParams.get('schema') !== 'public') throw new Error()
  for (const key of url.searchParams.keys()) if (!allowed.has(key) || url.searchParams.getAll(key).length !== 1) throw new Error()
} catch {
  console.error('[ERROR] Migration URL must select public schema and supported, unambiguous connection options')
  process.exitCode = 1
}
JS
load_recovery_connection DATABASE_URL
export DATABASE_URL
MIGRATION_DIR="${ROOT_DIR}/packages/db/prisma/migrations"
[[ -d "$MIGRATION_DIR" ]] || recovery_fail 'Migration directory is missing'

printf 'STUVIN migration: explicit host %s:%s database %s; dry-run=%s\n' "$DB_HOST" "$DB_PORT" "$DB_NAME" "$DRY_RUN"
printf '[1/6] Checking connectivity, completed migration checksums and schema validity...\n'
node "${SCRIPT_DIR}/db-migration-connectivity.mjs"

read_migration_inventory() {
  recovery_psql "$DB_NAME" -qAt -F $'\t' <<'SQL'
DO $$ BEGIN
 IF to_regclass('public._prisma_migrations') IS NULL THEN
  IF EXISTS(SELECT 1 FROM pg_tables WHERE schemaname='public') THEN
   RAISE EXCEPTION 'Migration history is missing from a nonempty schema';
  END IF;
 ELSIF EXISTS(SELECT 1 FROM public._prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL) THEN
  RAISE EXCEPTION 'An unfinished migration requires explicit resolution before another deployment';
 END IF;
END $$;
SELECT CASE WHEN to_regclass('public._prisma_migrations') IS NULL THEN
 'SELECT NULL::text AS migration_name,NULL::text AS checksum WHERE false'
 ELSE 'SELECT migration_name,checksum FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL ORDER BY migration_name' END
\gexec
SQL
}
verify_migration_checksums() {
  printf '%s\n' "$APPLIED_MIGRATIONS" | node "${SCRIPT_DIR}/db-migration-checksums.mjs" "$MIGRATION_DIR"
}
APPLIED_MIGRATIONS=$(read_migration_inventory)
verify_migration_checksums
pnpm --filter @stuvin/db exec prisma validate

printf '[2/6] Scanning pending migrations for destructive statements...\n'
DESTRUCTIVE_FOUND=false
MIGRATION_FILES=0
for sql_file in "$MIGRATION_DIR"/*/migration.sql; do
  [[ -f "$sql_file" ]] || continue
  MIGRATION_FILES=$((MIGRATION_FILES + 1))
  mig_name=$(basename "$(dirname "$sql_file")")
  if printf '%s\n' "$APPLIED_MIGRATIONS" | awk -F '\t' -v name="$mig_name" '$1==name {found=1} END {exit !found}'; then
    continue
  fi
  # Preserve the repository's explicitly approved baseline/canonicalization migrations.
  case "$mig_name" in
    20260901000000_p5_schema_canonicalization|20260812102439_phase_2_1_final_release|20260813020000_phase_2_2_correctness_gates|20260818000000_phase3_8_marketing_automation_journeys|20260820001000_phase4_4_push_endpoint_normalization) continue ;;
  esac
  SCAN_RESULT=$(node "${SCRIPT_DIR}/db-migration-destructive-scan.mjs" "$sql_file")
  case "$SCAN_RESULT" in
    DESTRUCTIVE)
      printf 'Destructive SQL pattern in pending migration: %s\n' "$mig_name" >&2
      DESTRUCTIVE_FOUND=true ;;
    CLEAR) ;;
    *) recovery_fail 'Migration scanner did not return a valid result' ;;
  esac
done
[[ "$MIGRATION_FILES" -gt 0 ]] || recovery_fail 'No migration SQL files were found'
if [[ "$DESTRUCTIVE_FOUND" == true && "${FORCE_DESTRUCTIVE:-false}" != true ]]; then
  recovery_fail 'Pending destructive SQL requires explicit review and FORCE_DESTRUCTIVE=true; no migration was applied'
fi

if [[ "$DRY_RUN" == true ]]; then
  printf '[3/6] Dry run: no backup files created.\n'
  printf '[4/6] Checking Prisma migration status without applying changes...\n'
  pnpm --filter @stuvin/db exec prisma migrate status
  printf '[5/6] Dry run: no RLS or grants changed.\n'
  printf '[6/6] Dry run: no client generated.\n'
  printf 'STUVIN migration dry run completed; no changes applied.\n'
  exit 0
fi

printf '[3/6] Creating and verifying required backup...\n'
BACKUP_DIR="${BACKUP_DIR:-backups/pre-migration}"
BACKUP_FILENAME="pre_migrate_$(date +%Y%m%d_%H%M%S)_$$.sql.gz"
[[ -f "${SCRIPT_DIR}/db-backup.sh" ]] || recovery_fail 'Required backup script is missing'
BACKUP_DIR="$BACKUP_DIR" BACKUP_FILENAME="$BACKUP_FILENAME" bash "${SCRIPT_DIR}/db-backup.sh"
BACKUP_FILE="${BACKUP_DIR}/${BACKUP_FILENAME}"
[[ -f "$BACKUP_FILE" && -f "${BACKUP_FILE}.sha256" ]] || recovery_fail 'Required backup archive or checksum is missing'
EXPECTED_SUM=$(awk 'NR==1 {print $1}' "${BACKUP_FILE}.sha256")
[[ "$EXPECTED_SUM" =~ ^[a-f0-9]{64}$ && "$(recovery_sha256 "$BACKUP_FILE")" == "$EXPECTED_SUM" ]] || recovery_fail 'Required backup checksum verification failed'
gzip -t "$BACKUP_FILE"

printf '[4/6] Applying migrations on DATABASE_URL...\n'
pnpm --filter @stuvin/db run db:migrate:deploy
printf '[5/6] Installing and verifying RLS atomically on the same endpoint...\n'
bash "${SCRIPT_DIR}/db-apply-rls.sh"
printf '[6/6] Verifying migration status, checksums and generated client...\n'
APPLIED_MIGRATIONS=$(read_migration_inventory)
verify_migration_checksums
pnpm --filter @stuvin/db exec prisma migrate status
pnpm --filter @stuvin/db run db:generate
printf 'STUVIN migration pipeline completed: backup verified, migrations applied, RLS checked and client generated.\n'
