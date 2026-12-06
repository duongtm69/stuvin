#!/usr/bin/env bash
set -euo pipefail

# Idempotently provision least-privilege RLS runtime roles for STUVIN Community self-hosting.
APP_PWD="${APP_DB_PASSWORD:-stuvin_app_community_pwd}"
PLATFORM_PWD="${PLATFORM_DB_PASSWORD:-stuvin_platform_community_pwd}"

psql -v ON_ERROR_STOP=1 --username "${POSTGRES_USER}" --dbname "${POSTGRES_DB}" \
  -v app_pwd="${APP_PWD}" \
  -v platform_pwd="${PLATFORM_PWD}" <<-'EOSQL'
  DO $$
  BEGIN
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'stuvin_app') THEN
      CREATE ROLE stuvin_app
        WITH LOGIN
        NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
    END IF;
    IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'stuvin_platform_admin') THEN
      CREATE ROLE stuvin_platform_admin
        WITH LOGIN
        NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
    END IF;
    EXECUTE format('GRANT CONNECT ON DATABASE %I TO stuvin_app, stuvin_platform_admin', current_database());
  END
  $$;

  ALTER ROLE stuvin_app WITH PASSWORD :'app_pwd' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  ALTER ROLE stuvin_platform_admin WITH PASSWORD :'platform_pwd' NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;

  GRANT USAGE ON SCHEMA public TO stuvin_app, stuvin_platform_admin;
EOSQL
