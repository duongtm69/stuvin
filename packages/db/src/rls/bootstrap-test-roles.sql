-- Bootstrap roles required by RLS migrations in disposable local/CI databases.
-- Production environments must provision these roles with managed secrets.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'stuvin_app') THEN
    CREATE ROLE stuvin_app
      WITH LOGIN PASSWORD 'stuvin_app_local_pwd'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'stuvin_platform_admin') THEN
    CREATE ROLE stuvin_platform_admin
      WITH LOGIN PASSWORD 'stuvin_platform_admin_local_pwd'
      NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
  END IF;
END $$;
