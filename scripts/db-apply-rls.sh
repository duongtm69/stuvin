#!/usr/bin/env bash
# STUVIN RLS bootstrap: explicit connection, atomic install and verified evidence grants.
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "${SCRIPT_DIR}/db-recovery-common.sh"
load_recovery_connection DATABASE_URL
RLS_FILE="${SCRIPT_DIR}/../packages/db/src/rls/apply-rls.sql"
VERIFY_FILE="${SCRIPT_DIR}/../packages/db/src/rls/verify-rls.sql"
[[ -f "$RLS_FILE" && -f "$VERIFY_FILE" ]] || recovery_fail 'RLS installation or verification SQL is missing'
printf 'STUVIN RLS bootstrap: explicit host %s:%s database %s\n' "$DB_HOST" "$DB_PORT" "$DB_NAME"
cat "$RLS_FILE" "$VERIFY_FILE" | recovery_psql "$DB_NAME" --single-transaction -q
printf 'STUVIN RLS bootstrap committed; tenant coverage and evidence privileges verified.\n'
