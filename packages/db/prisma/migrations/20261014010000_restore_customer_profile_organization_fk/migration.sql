-- Repair schema drift observed when the D05 migration is marked applied but its
-- customer_profiles -> organizations foreign key is absent. NOT VALID enforces
-- the relationship for all new writes without discarding historical orphan rows.
-- Validate in a separate migration after those rows are reconciled.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'customer_profiles'::regclass
      AND conname = 'customer_profiles_organizationId_fkey'
  ) THEN
    ALTER TABLE "customer_profiles"
      ADD CONSTRAINT "customer_profiles_organizationId_fkey"
      FOREIGN KEY ("organizationId")
      REFERENCES "organizations"("id")
      ON DELETE RESTRICT
      ON UPDATE CASCADE
      NOT VALID;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'customer_profiles'::regclass
      AND conname = 'customer_profiles_organizationId_fkey'
      AND contype = 'f'
      AND confrelid = 'organizations'::regclass
      AND confdeltype = 'r'
      AND confupdtype = 'c'
  ) THEN
    RAISE EXCEPTION 'customer_profiles_organizationId_fkey has unexpected definition';
  END IF;
END $$;
