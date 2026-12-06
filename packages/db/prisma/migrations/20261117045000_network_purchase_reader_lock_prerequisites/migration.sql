-- STUVIN C3 cold-bootstrap prerequisite, ordered before the immutable purchase-journal migration.
-- Existing installations obtained these reader/lock rights from the generic RLS installer.
-- Fresh installations must have the same narrow row-lock prerequisites before C3's verifier runs.
-- No application business writer, global role capability, or customer data is changed.
BEGIN;
SET LOCAL lock_timeout='5s';
DO $stuvin_c3_reader_prerequisites$
DECLARE tab TEXT;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stuvin_platform_admin' AND NOT rolsuper AND rolbypassrls)
  OR NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='stuvin_app' AND NOT rolsuper AND NOT rolbypassrls)
 THEN RAISE EXCEPTION 'STUVIN_C3_ROLE_MODEL';END IF;
 -- PostgreSQL FOR SHARE/FOR UPDATE requires UPDATE on at least one column.
 -- Only id is granted here. The platform's general administration authority remains defined by its existing installer.
 FOREACH tab IN ARRAY ARRAY['organizations','platform_subscriptions','class_schedules','offerings','rooms','locations','offering_location_availabilities'] LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace JOIN pg_attribute a ON a.attrelid=c.oid WHERE n.nspname='public' AND c.relname=tab AND c.relkind='r' AND a.attname='id' AND NOT a.attisdropped)
  THEN RAISE EXCEPTION 'STUVIN_C3_READER_PREREQUISITE_MISSING: %',tab;END IF;
  EXECUTE format('GRANT SELECT ON TABLE public.%I TO stuvin_platform_admin',tab);
  EXECUTE format('GRANT UPDATE(id) ON TABLE public.%I TO stuvin_platform_admin',tab);
 END LOOP;
END $stuvin_c3_reader_prerequisites$;
COMMIT;
