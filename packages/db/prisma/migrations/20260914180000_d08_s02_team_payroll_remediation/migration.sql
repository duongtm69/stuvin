-- ============================================================
-- MISSION D08-S02: TEAM / STAFF / PAYROLL REMEDIATION MIGRATION
-- 1. Create StaffHourStatus enum
-- 2. Add status column to staff_hours table
-- 3. Reconcile polluted staff_hours records (migrate status from payRateId)
-- 4. Clean verified synthetic test orphan staff profiles
-- ============================================================

-- Step 1: Create StaffHourStatus enum
DO $$ BEGIN
  CREATE TYPE "StaffHourStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');
EXCEPTION
  WHEN duplicate_object THEN null;
END $$;

-- Step 2: Add status column to staff_hours
ALTER TABLE "staff_hours" ADD COLUMN IF NOT EXISTS "status" "StaffHourStatus" NOT NULL DEFAULT 'APPROVED';

-- Step 3: Reconcile polluted staff_hours records
-- Move recognized status strings from payRateId into status column, then clear payRateId
UPDATE "staff_hours"
SET "status" = 'APPROVED', "payRateId" = NULL
WHERE "payRateId" = 'APPROVED';

UPDATE "staff_hours"
SET "status" = 'PENDING', "payRateId" = NULL
WHERE "payRateId" = 'PENDING';

UPDATE "staff_hours"
SET "status" = 'REJECTED', "payRateId" = NULL
WHERE "payRateId" = 'REJECTED';

-- Step 4: Clean deterministic synthetic test orphan staff profiles (proven from test suites test_isolation_*)
DELETE FROM "staff_profiles"
WHERE "id" IN (
  'cmtqlldcd0003i1wzgbe0m8w9',
  'cmtqlldc20000i1wz5e7imnxj',
  'cmtql7xm00003i1b4gf9tba9z'
);

-- Step 5: Add index for performance on status queries
CREATE INDEX IF NOT EXISTS "staff_hours_organizationId_status_idx" ON "staff_hours"("organizationId", "status");
