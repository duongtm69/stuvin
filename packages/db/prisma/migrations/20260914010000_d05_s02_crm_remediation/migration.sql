-- ============================================================
-- MISSION D05-S02: CRM & CUSTOMER REMEDIATION MIGRATION
-- 1. Safely delete deterministic test orphans with no history
-- 2. Add emailNormalized and phoneNormalized contact coordinates
-- 3. Populate normalized contact representations deterministically
-- 4. Add NOT VALID organization FK to customer_profiles (ON DELETE RESTRICT)
-- 5. Harden member_subscriptions FK to customer_profiles (ON DELETE RESTRICT)
-- 6. Harden invoices FK to customer_profiles (ON DELETE RESTRICT)
-- ============================================================

-- Step 1: Remove deterministic test orphans that have no protected downstream history
DELETE FROM "customer_profiles"
WHERE "id" IN (
  SELECT cp.id
  FROM "customer_profiles" cp
  LEFT JOIN "organizations" o ON cp."organizationId" = o.id
  WHERE o.id IS NULL
    AND (
      cp."organizationId" LIKE 'org_test_%'
      OR cp."organizationId" LIKE 'test_%'
      OR cp."organizationId" LIKE 'org_e2e_%'
      OR cp."organizationId" LIKE '%probe%'
      OR cp.email LIKE '%test%'
      OR cp.email LIKE '%example.com%'
      OR LOWER(cp."fullName") LIKE '%probe%'
      OR LOWER(cp."fullName") LIKE '%test%'
    )
    AND NOT EXISTS (SELECT 1 FROM "enrollments" e WHERE e."customerProfileId" = cp.id)
    AND NOT EXISTS (SELECT 1 FROM "invoices" inv WHERE inv."customerProfileId" = cp.id)
    AND NOT EXISTS (SELECT 1 FROM "member_subscriptions" sub WHERE sub."customerProfileId" = cp.id)
    AND NOT EXISTS (SELECT 1 FROM "attendance_records" att WHERE att."customerProfileId" = cp.id)
);

-- Step 2: Add normalized columns
ALTER TABLE "customer_profiles" ADD COLUMN IF NOT EXISTS "emailNormalized" TEXT;
ALTER TABLE "customer_profiles" ADD COLUMN IF NOT EXISTS "phoneNormalized" TEXT;

-- Step 3: Populate emailNormalized with lowercase trimmed email
UPDATE "customer_profiles"
SET "emailNormalized" = LOWER(TRIM("email"))
WHERE "email" IS NOT NULL AND TRIM("email") != '';

-- Step 4: Populate phoneNormalized deterministically
-- For Vietnam local format (09... 10 digits) -> convert to +84
UPDATE "customer_profiles"
SET "phoneNormalized" = '+84' || SUBSTRING(REGEXP_REPLACE("phone", '[\s().-]', '', 'g') FROM 2)
WHERE "phone" IS NOT NULL 
  AND REGEXP_REPLACE("phone", '[\s().-]', '', 'g') ~ '^0[0-9]{9}$';

-- For international format (+[country][number]) -> clean whitespace/punctuation
UPDATE "customer_profiles"
SET "phoneNormalized" = REGEXP_REPLACE("phone", '[\s().-]', '', 'g')
WHERE "phone" IS NOT NULL 
  AND REGEXP_REPLACE("phone", '[\s().-]', '', 'g') ~ '^[+][1-9][0-9]{7,14}$'
  AND "phoneNormalized" IS NULL;

-- Create indexes on normalized contact coordinates
CREATE INDEX IF NOT EXISTS "customer_profiles_organizationId_emailNormalized_idx" ON "customer_profiles"("organizationId", "emailNormalized");
CREATE INDEX IF NOT EXISTS "customer_profiles_organizationId_phoneNormalized_idx" ON "customer_profiles"("organizationId", "phoneNormalized");

-- Step 5: Add Foreign Key Constraint on organizationId with ON DELETE RESTRICT NOT VALID
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'customer_profiles_organizationId_fkey'
  ) THEN
    ALTER TABLE "customer_profiles" 
    ADD CONSTRAINT "customer_profiles_organizationId_fkey" 
    FOREIGN KEY ("organizationId") 
    REFERENCES "organizations"("id") 
    ON DELETE RESTRICT 
    NOT VALID;
  END IF;
END $$;

-- Step 6: Harden member_subscriptions FK to ON DELETE RESTRICT
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'member_subscriptions_customerProfileId_fkey'
  ) THEN
    ALTER TABLE "member_subscriptions" DROP CONSTRAINT "member_subscriptions_customerProfileId_fkey";
  END IF;

  ALTER TABLE "member_subscriptions" 
  ADD CONSTRAINT "member_subscriptions_customerProfileId_fkey" 
  FOREIGN KEY ("customerProfileId") 
  REFERENCES "customer_profiles"("id") 
  ON DELETE RESTRICT 
  ON UPDATE CASCADE;
END $$;

-- Step 7: Harden invoices FK to ON DELETE RESTRICT
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'invoices_customerProfileId_fkey'
  ) THEN
    ALTER TABLE "invoices" DROP CONSTRAINT "invoices_customerProfileId_fkey";
  END IF;

  ALTER TABLE "invoices" 
  ADD CONSTRAINT "invoices_customerProfileId_fkey" 
  FOREIGN KEY ("customerProfileId") 
  REFERENCES "customer_profiles"("id") 
  ON DELETE RESTRICT 
  ON UPDATE CASCADE;
END $$;
