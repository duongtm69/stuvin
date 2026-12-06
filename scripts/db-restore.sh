#!/usr/bin/env bash
# STUVIN restore: verified archive, explicit target, transactional SQL and real app-role checks.
set -euo pipefail
umask 077
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/db-recovery-common.sh"
BACKUP_FILE="${1:-}"
TARGET_DB="${2:-}"
OVERRIDE="${3:-}"
[[ -f "$BACKUP_FILE" && -n "$TARGET_DB" ]] || recovery_fail 'Usage: db-restore.sh <backup.sql.gz> <explicit_target_database> [--confirm-dr-override]'
[[ "$TARGET_DB" =~ ^[a-zA-Z_][a-zA-Z0-9_]{0,62}$ ]] || recovery_fail 'Invalid target database name'
[[ -z "$OVERRIDE" || "$OVERRIDE" == --confirm-dr-override ]] || recovery_fail 'Unknown restore option'

# Verify before connecting, creating a database or executing SQL.
[[ -f "${BACKUP_FILE}.sha256" ]] || recovery_fail 'Archive .sha256 file is required'
EXPECTED_SUM=$(awk 'NR==1 {print $1}' "${BACKUP_FILE}.sha256")
[[ "$EXPECTED_SUM" =~ ^[a-fA-F0-9]{64}$ ]] || recovery_fail 'Invalid checksum file'
ACTUAL_SUM=$(recovery_sha256 "$BACKUP_FILE")
[[ "$EXPECTED_SUM" == "$ACTUAL_SUM" ]] || recovery_fail 'Archive checksum mismatch'
gzip -t "$BACKUP_FILE"

load_recovery_connection DATABASE_URL
OWNER_HOST="$DB_HOST"; OWNER_PORT="$DB_PORT"; SOURCE_DB="$DB_NAME"
# Verify separately supplied app credentials and endpoint before any mutation.
load_recovery_connection APP_DATABASE_URL
[[ "$DB_HOST" == "$OWNER_HOST" && "$DB_PORT" == "$OWNER_PORT" && "$DB_NAME" == "$SOURCE_DB" && "$DB_USER" == stuvin_app ]] \
  || recovery_fail 'APP_DATABASE_URL must select stuvin_app on the same source endpoint/database'
load_recovery_connection DATABASE_URL
if [[ "$TARGET_DB" == "$SOURCE_DB" || "$TARGET_DB" == stuvin_prod || "$TARGET_DB" == stuvin ]]; then
  [[ "$OVERRIDE" == --confirm-dr-override ]] || recovery_fail 'Restoring onto a source/production target requires --confirm-dr-override'
fi
EXISTS=$(recovery_psql postgres -qAt -c "SELECT 1 FROM pg_database WHERE datname = '${TARGET_DB}'")
if [[ "$EXISTS" == 1 ]]; then
  [[ "$OVERRIDE" == --confirm-dr-override ]] || recovery_fail 'Target already exists; use a new isolated database or explicitly authorize overwrite'
else
  recovery_psql postgres -q -c "CREATE DATABASE \"${TARGET_DB}\""
fi

START_TIME=$(date +%s)
printf 'STUVIN restore: target %s at explicit host %s:%s\n' "$TARGET_DB" "$DB_HOST" "$DB_PORT"
# The first SQL error aborts the transaction and returns non-zero; diagnostics remain visible.
gunzip -c "$BACKUP_FILE" | recovery_psql "$TARGET_DB" --single-transaction -q
ORG_COUNT=$(recovery_psql "$TARGET_DB" -qAt -c 'SELECT count(*) FROM public.organizations')
USER_COUNT=$(recovery_psql "$TARGET_DB" -qAt -c 'SELECT count(*) FROM public.users')
MIGRATION_COUNT=$(recovery_psql "$TARGET_DB" -qAt -c 'SELECT count(*) FROM public._prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL')
TUITION_ASSIGNMENT_GUARD_REQUIRED=$(recovery_psql "$TARGET_DB" -qAt -c "SELECT EXISTS(SELECT 1 FROM public._prisma_migrations WHERE migration_name='20261021010000_tuition_course_assignments' AND finished_at IS NOT NULL AND rolled_back_at IS NULL)")
RLS_COUNT=$(recovery_psql "$TARGET_DB" -qAt -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND c.relrowsecurity")
PROTECTED=$(recovery_psql "$TARGET_DB" -qAt -c "SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.customer_profiles'::regclass")
[[ "$PROTECTED" == t && "$RLS_COUNT" -gt 0 && "$MIGRATION_COUNT" -gt 0 ]] || recovery_fail 'Restored schema is missing required migrations or customer RLS protection'
PROBE_TENANT=$(recovery_psql "$TARGET_DB" -qAt -c 'SELECT "organizationId" FROM public.customer_profiles ORDER BY id LIMIT 1')
if [[ -n "$PROBE_TENANT" ]]; then
  EXPECTED_COUNT=$(recovery_psql "$TARGET_DB" -qAt -v "tenant=$PROBE_TENANT" <<'SQL'
SELECT count(*) FROM public.customer_profiles WHERE "organizationId" = :'tenant';
SQL
  )
fi

load_recovery_connection APP_DATABASE_URL
ROLE_SAFETY=$(recovery_psql "$TARGET_DB" -qAt -c "SELECT current_user = 'stuvin_app' AND NOT rolsuper AND NOT rolbypassrls FROM pg_roles WHERE rolname=current_user")
[[ "$ROLE_SAFETY" == t ]] || recovery_fail 'Application role has unsafe privileges'
if [[ "$TUITION_ASSIGNMENT_GUARD_REQUIRED" == t ]]; then
  TUITION_ASSIGNMENT_SAFE=$(recovery_psql "$TARGET_DB" -qAt <<'SQL'
SELECT EXISTS (
  SELECT 1 FROM pg_constraint c
  JOIN pg_class child ON child.oid=c.conrelid
  JOIN pg_attribute link ON link.attrelid=child.oid AND link.attname='tuitionLedgerId'
  JOIN pg_attribute tenant ON tenant.attrelid=child.oid AND tenant.attname='organizationId'
  JOIN pg_attribute parent_id ON parent_id.attrelid=c.confrelid AND parent_id.attname='id'
  JOIN pg_attribute parent_tenant ON parent_tenant.attrelid=c.confrelid AND parent_tenant.attname='organizationId'
  WHERE c.conname='tuition_class_ledger_tenant_fkey' AND c.contype='f' AND c.convalidated
    AND child.oid='public.class_schedules'::regclass AND c.confrelid='public.tuition_ledgers'::regclass
    AND cardinality(c.conkey)=2 AND c.conkey[1]=link.attnum AND c.conkey[2]=tenant.attnum
    AND cardinality(c.confkey)=2 AND c.confkey[1]=parent_id.attnum AND c.confkey[2]=parent_tenant.attnum
    AND c.confupdtype='c' AND c.confdeltype='n'
    AND cardinality(c.confdelsetcols)=1 AND c.confdelsetcols[1]=link.attnum
    AND NOT link.attnotnull AND tenant.attnotnull AND child.relrowsecurity AND child.relforcerowsecurity
    AND EXISTS (
      SELECT 1 FROM pg_trigger WHERE tgrelid=child.oid AND tgname='tuition_class_assignment_kind'
        AND NOT tgisinternal AND tgenabled='O' AND tgfoid=to_regprocedure('public.tuition_class_assignment_kind()')
    )
    AND EXISTS (
      SELECT 1 FROM pg_index i JOIN pg_class idx ON idx.oid=i.indexrelid
      WHERE i.indrelid=child.oid AND idx.relname='class_schedules_tuition_tenant_idx'
        AND i.indisvalid AND i.indisready AND i.indnatts=2
        AND pg_get_indexdef(i.indexrelid,1,true)='"organizationId"'
        AND pg_get_indexdef(i.indexrelid,2,true)='"tuitionLedgerId"'
    )
);
SQL
  )
  [[ "$TUITION_ASSIGNMENT_SAFE" == t ]] || recovery_fail 'Restored tuition assignment ownership/kind guards are unsafe'
fi
EMAIL_RECEIPT_EXISTS=$(recovery_psql "$TARGET_DB" -qAt -c "SELECT to_regclass('public.email_dispatch_provider_receipts') IS NOT NULL")
if [[ "$EMAIL_RECEIPT_EXISTS" == t ]]; then
  EMAIL_RECEIPT_SAFE=$(recovery_psql "$TARGET_DB" -qAt <<'SQL'
SELECT
  (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.email_dispatch_provider_receipts'::regclass)
  AND has_table_privilege(current_user,'public.email_dispatch_provider_receipts','SELECT')
  AND NOT has_table_privilege(current_user,'public.email_dispatch_provider_receipts','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  AND NOT has_any_column_privilege(current_user,'public.email_dispatch_provider_receipts','INSERT')
  AND NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid='public.email_dispatch_provider_receipts'::regclass AND attnum>0 AND NOT attisdropped
    AND (
      (attname IN ('status','errorCode','processedAt','updatedAt') AND NOT has_column_privilege(current_user,attrelid,attnum,'UPDATE'))
      OR (attname NOT IN ('status','errorCode','processedAt','updatedAt') AND has_column_privilege(current_user,attrelid,attnum,'UPDATE'))
    )
  );
SQL
  )
  [[ "$EMAIL_RECEIPT_SAFE" == t ]] || recovery_fail 'Restored email receipt ingress permissions are unsafe'
fi
EMAIL_VERIFICATION_EXISTS=$(recovery_psql "$TARGET_DB" -qAt -c "SELECT to_regclass('public.email_dispatch_verifications') IS NOT NULL")
if [[ "$EMAIL_VERIFICATION_EXISTS" == t ]]; then
  EMAIL_VERIFICATION_SAFE=$(recovery_psql "$TARGET_DB" -qAt <<'SQL'
SELECT
  (SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.email_dispatch_verifications'::regclass)
  AND has_table_privilege(current_user,'public.email_dispatch_verifications','SELECT')
  AND NOT has_table_privilege(current_user,'public.email_dispatch_verifications','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
  AND EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.email_dispatch_verifications'::regclass AND tgname='email_verification_immutable' AND tgenabled='O')
  AND NOT EXISTS (
    SELECT 1 FROM pg_attribute WHERE attrelid='public.email_dispatch_verifications'::regclass AND attnum>0 AND NOT attisdropped
    AND (
      (attname IN ('id','dispatchId','scopeKey','actorId','snapshotHash') AND NOT has_column_privilege(current_user,attrelid,attnum,'INSERT'))
      OR (attname NOT IN ('id','dispatchId','scopeKey','actorId','snapshotHash') AND has_column_privilege(current_user,attrelid,attnum,'INSERT'))
      OR (attname IN ('appliedAt','appliedBy','previousState','resultState') AND NOT has_column_privilege(current_user,attrelid,attnum,'UPDATE'))
      OR (attname NOT IN ('appliedAt','appliedBy','previousState','resultState') AND has_column_privilege(current_user,attrelid,attnum,'UPDATE'))
    )
  );
SQL
  )
  [[ "$EMAIL_VERIFICATION_SAFE" == t ]] || recovery_fail 'Restored email provider verification permissions are unsafe'
fi
# Verify the complete tenant inventory and retained financial evidence using the owner connection.
VERIFY_RLS_FILE="${SCRIPT_DIR}/../packages/db/src/rls/verify-rls.sql"
[[ -f "$VERIFY_RLS_FILE" ]] || recovery_fail 'RLS/evidence verification SQL is missing'
load_recovery_connection DATABASE_URL
recovery_psql "$TARGET_DB" --single-transaction -q < "$VERIFY_RLS_FILE"
load_recovery_connection APP_DATABASE_URL
APP_COUNT=$(recovery_psql "$TARGET_DB" -qAt -c 'SELECT count(*) FROM public.customer_profiles')
[[ "$APP_COUNT" == 0 ]] || recovery_fail 'Customer rows are visible without tenant context'
if [[ -n "$PROBE_TENANT" ]]; then
  SCOPED_COUNT=$(recovery_psql "$TARGET_DB" -qAt -v "tenant=$PROBE_TENANT" <<'SQL'
BEGIN;
SELECT set_config('app.current_organization_id', :'tenant', true);
SELECT count(*) FROM public.customer_profiles;
COMMIT;
SQL
  )
  SCOPED_COUNT=$(printf '%s\n' "$SCOPED_COUNT" | tail -1)
  [[ "$SCOPED_COUNT" == "$EXPECTED_COUNT" && "$SCOPED_COUNT" -gt 0 ]] || recovery_fail 'App tenant context does not expose exactly the restored tenant rows'
  OTHER_COUNT=$(recovery_psql "$TARGET_DB" -qAt -v "tenant=$PROBE_TENANT" <<'SQL'
BEGIN;
SELECT set_config('app.current_organization_id', :'tenant', true);
SELECT count(*) FROM public.customer_profiles WHERE "organizationId" <> :'tenant';
COMMIT;
SQL
  )
  [[ "$(printf '%s\n' "$OTHER_COUNT" | tail -1)" == 0 ]] || recovery_fail 'Cross-tenant rows are visible after restore'
else
  printf 'No customer rows exist; positive tenant visibility check is not applicable.\n'
fi
printf 'Restore checks passed in %ss: organizations=%s users=%s migrations=%s RLS tables=%s; app role verified.\n' \
  "$(( $(date +%s) - START_TIME ))" "$ORG_COUNT" "$USER_COUNT" "$MIGRATION_COUNT" "$RLS_COUNT"


