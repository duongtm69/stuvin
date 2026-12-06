#!/usr/bin/env bash
# Shared connection and integrity helpers for STUVIN database recovery.

recovery_fail() { printf '[ERROR] %s\n' "$*" >&2; exit 1; }

load_recovery_connection() {
  local variable="$1" value
  local parts=()
  command -v node >/dev/null 2>&1 || recovery_fail 'Node.js is required to parse PostgreSQL URLs safely'
  while IFS= read -r -d '' value; do parts+=("$value"); done < <(
    node "${SCRIPT_DIR}/db-recovery-connection.mjs" "$variable"
  )
  [[ ${#parts[@]} -eq 9 ]] || recovery_fail "Could not parse ${variable}"
  DB_HOST="${parts[0]}"; DB_PORT="${parts[1]}"; DB_USER="${parts[2]}"; DB_PASS="${parts[3]}"; DB_NAME="${parts[4]}"
  DB_SSLMODE="${parts[5]}"; DB_SSLROOTCERT="${parts[6]}"; DB_SSLCERT="${parts[7]}"; DB_SSLKEY="${parts[8]}"
  if [[ -n "${PG_CONTAINER:-}" ]]; then
    [[ "$PG_CONTAINER" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]] || recovery_fail 'Invalid explicit PostgreSQL container name'
    local endpoint_key="${PG_CONTAINER}|${DB_HOST}|${DB_PORT}|${PG_CONTAINER_PORT:-5432}"
    if [[ "${RECOVERY_VERIFIED_ENDPOINT:-}" != "$endpoint_key" ]]; then
      docker inspect --type container --format '{{json .NetworkSettings}}' "$PG_CONTAINER" \
        | node "${SCRIPT_DIR}/db-recovery-connection.mjs" --container "$PG_CONTAINER" "$DB_HOST" "$DB_PORT" "${PG_CONTAINER_PORT:-5432}" \
        || recovery_fail 'Refusing a mismatched Docker database endpoint'
      RECOVERY_VERIFIED_ENDPOINT="$endpoint_key"
    fi
  fi
}

recovery_db_command() {
  local tool="$1" database="$2"
  shift 2
  if [[ -n "${PG_CONTAINER:-}" ]]; then
    [[ "$PG_CONTAINER" =~ ^[a-zA-Z0-9][a-zA-Z0-9_.-]*$ ]] || recovery_fail 'Invalid explicit PostgreSQL container name'
    command -v docker >/dev/null 2>&1 || recovery_fail 'Docker is unavailable'
    PGPASSWORD="$DB_PASS" PGSSLMODE="$DB_SSLMODE" PGSSLROOTCERT="$DB_SSLROOTCERT" PGSSLCERT="$DB_SSLCERT" PGSSLKEY="$DB_SSLKEY" \
      docker exec -i -e PGPASSWORD -e PGSSLMODE -e PGSSLROOTCERT -e PGSSLCERT -e PGSSLKEY \
      "$PG_CONTAINER" "$tool" -h 127.0.0.1 -p "${PG_CONTAINER_PORT:-5432}" -U "$DB_USER" -d "$database" "$@"
  else
    command -v "$tool" >/dev/null 2>&1 || recovery_fail "${tool} is unavailable; set PG_CONTAINER explicitly for a local Docker target"
    PGPASSWORD="$DB_PASS" PGSSLMODE="$DB_SSLMODE" PGSSLROOTCERT="$DB_SSLROOTCERT" PGSSLCERT="$DB_SSLCERT" PGSSLKEY="$DB_SSLKEY" \
      "$tool" -h "$DB_HOST" -p "$DB_PORT" -U "$DB_USER" -d "$database" "$@"
  fi
}

recovery_psql() { local database="$1"; shift; recovery_db_command psql "$database" -X -v ON_ERROR_STOP=1 "$@"; }

recovery_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'
  elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | awk '{print $1}'
  else recovery_fail 'A SHA-256 utility is required'; fi
}
