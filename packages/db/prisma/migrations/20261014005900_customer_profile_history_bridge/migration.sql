-- D05 originally installs CASCADE; the later drift repair requires RESTRICT.
-- Preserve applied migration checksums and normalize only that exact known FK.
DO $$
DECLARE legacy_fk record;
BEGIN
  IF EXISTS (
    SELECT 1 FROM "_prisma_migrations"
    WHERE migration_name = '20261014010000_restore_customer_profile_organization_fk'
      AND finished_at IS NOT NULL AND rolled_back_at IS NULL
  ) THEN RETURN; END IF;

  SELECT * INTO legacy_fk FROM pg_constraint
  WHERE conrelid = 'public.customer_profiles'::regclass
    AND conname = 'customer_profiles_organizationId_fkey';
  IF NOT FOUND OR legacy_fk.confdeltype = 'r' THEN RETURN; END IF;

  IF legacy_fk.contype <> 'f'
    OR legacy_fk.confrelid <> 'public.organizations'::regclass
    OR legacy_fk.confdeltype <> 'c' OR legacy_fk.confupdtype <> 'c'
    OR legacy_fk.conkey <> ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.customer_profiles'::regclass AND attname='organizationId')]::smallint[]
    OR legacy_fk.confkey <> ARRAY[(SELECT attnum FROM pg_attribute WHERE attrelid='public.organizations'::regclass AND attname='id')]::smallint[]
  THEN RAISE EXCEPTION 'STUVIN migration history bridge: unexpected customer profile organization FK'; END IF;

  ALTER TABLE public.customer_profiles DROP CONSTRAINT "customer_profiles_organizationId_fkey";
  ALTER TABLE public.customer_profiles ADD CONSTRAINT "customer_profiles_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES public.organizations(id)
    ON DELETE RESTRICT ON UPDATE CASCADE NOT VALID;
END $$;
