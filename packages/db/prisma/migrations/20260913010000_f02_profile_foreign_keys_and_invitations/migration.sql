-- =====================================================================
-- Migration: 20260913010000_f02_profile_foreign_keys_and_invitations
-- Description: 
--   1. Cleanse orphaned profile userId references.
--   2. Establish explicit foreign key constraints with ON DELETE SET NULL.
--   3. Create index on customer_profiles(userId).
--   4. Backfill active pending team_invitations into canonical invitations.
-- =====================================================================

-- 1. Data cleansing: nullify invalid userId references before establishing FKs
UPDATE "customer_profiles"
SET "userId" = NULL
WHERE "userId" IS NOT NULL
  AND "userId" NOT IN (SELECT "id" FROM "users");

UPDATE "staff_profiles"
SET "userId" = NULL
WHERE "userId" IS NOT NULL
  AND "userId" NOT IN (SELECT "id" FROM "users");

UPDATE "instructor_profiles"
SET "userId" = NULL
WHERE "userId" IS NOT NULL
  AND "userId" NOT IN (SELECT "id" FROM "users");

-- 2. Foreign Key constraints with ON DELETE SET NULL
ALTER TABLE "customer_profiles"
  DROP CONSTRAINT IF EXISTS "customer_profiles_userId_fkey",
  ADD CONSTRAINT "customer_profiles_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "staff_profiles"
  DROP CONSTRAINT IF EXISTS "staff_profiles_userId_fkey",
  ADD CONSTRAINT "staff_profiles_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "instructor_profiles"
  DROP CONSTRAINT IF EXISTS "instructor_profiles_userId_fkey",
  ADD CONSTRAINT "instructor_profiles_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- 3. Create index on customer_profiles(userId)
CREATE INDEX IF NOT EXISTS "customer_profiles_userId_idx" ON "customer_profiles"("userId");

-- 4. Safe cutover: migrate active pending team_invitations into canonical invitations
INSERT INTO "invitations" ("id", "organizationId", "email", "role", "token", "invitedBy", "expiresAt", "acceptedAt", "createdAt", "updatedAt")
SELECT 
  ti."id", 
  ti."organizationId", 
  LOWER(TRIM(ti."email")), 
  CASE 
    WHEN UPPER(ti."role") IN ('ADMIN') THEN 'ADMIN'::"Role"
    WHEN UPPER(ti."role") IN ('OPERATOR', 'MANAGER') THEN 'OPERATOR'::"Role"
    WHEN UPPER(ti."role") IN ('FRONT_DESK', 'RECEPTIONIST', 'STAFF') THEN 'FRONT_DESK'::"Role"
    ELSE 'INSTRUCTOR'::"Role"
  END,
  ti."token", 
  ti."invitedBy", 
  ti."expiresAt", 
  ti."acceptedAt", 
  ti."createdAt", 
  ti."updatedAt"
FROM "team_invitations" ti
WHERE ti."status" = 'PENDING'
  AND ti."expiresAt" > NOW()
  AND NOT EXISTS (
    SELECT 1 FROM "invitations" i 
    WHERE i."token" = ti."token" 
       OR (i."organizationId" = ti."organizationId" AND i."email" = LOWER(TRIM(ti."email")) AND i."acceptedAt" IS NULL AND i."revokedAt" IS NULL)
  )
ON CONFLICT ("token") DO NOTHING;
