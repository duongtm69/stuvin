-- Two historical migrations create the same enum/column. Keep both applied
-- migration checksums intact. Existing installations that finished the later
-- migration do not change. Only an empty intermediate table can be rebuilt.
DO $$
DECLARE
  status_type oid;
  status_labels text[];
BEGIN
  IF EXISTS (
    SELECT 1 FROM "_prisma_migrations"
    WHERE migration_name = '20260921010000_d08_s02_staff_hour_status'
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL
  ) THEN
    RETURN;
  END IF;

  SELECT to_regtype('public."StaffHourStatus"')::oid INTO status_type;
  IF status_type IS NULL THEN RETURN; END IF;

  SELECT array_agg(enumlabel::text ORDER BY enumsortorder)
    INTO status_labels FROM pg_enum WHERE enumtypid = status_type;
  IF status_labels IS DISTINCT FROM ARRAY['PENDING', 'APPROVED', 'REJECTED']::text[] THEN
    RAISE EXCEPTION 'STUVIN migration history bridge: unexpected StaffHourStatus definition';
  END IF;
  IF EXISTS (SELECT 1 FROM staff_hours LIMIT 1) THEN
    RAISE EXCEPTION 'STUVIN migration history bridge requires an empty intermediate staff_hours table; preserve data and review migration history before proceeding';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = 'public.staff_hours'::regclass AND attname = 'status'
      AND NOT attisdropped AND atttypid <> status_type
  ) THEN
    RAISE EXCEPTION 'STUVIN migration history bridge: unexpected staff_hours.status type';
  END IF;

  -- The next unchanged migration recreates this column and its default.
  -- RESTRICT is intentional: an unexpected dependency aborts the whole block.
  ALTER TABLE public.staff_hours DROP COLUMN IF EXISTS status;
  DROP TYPE public."StaffHourStatus" RESTRICT;
END $$;
