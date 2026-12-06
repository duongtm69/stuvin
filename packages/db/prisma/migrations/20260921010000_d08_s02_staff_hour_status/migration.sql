-- D08-S02: stop overloading StaffHour.payRateId with workflow status strings.
-- Preserve legacy read semantics: every existing row except explicit PENDING was
-- previously treated as approved by the API.
CREATE TYPE "StaffHourStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

ALTER TABLE "staff_hours"
  ADD COLUMN "status" "StaffHourStatus" NOT NULL DEFAULT 'APPROVED';

UPDATE "staff_hours"
SET "status" = 'PENDING'
WHERE "payRateId" = 'PENDING';

UPDATE "staff_hours"
SET "status" = 'REJECTED'
WHERE "payRateId" = 'REJECTED';

-- Remove legacy status sentinels and any orphaned snapshot references before
-- installing the real foreign key.
UPDATE "staff_hours"
SET "payRateId" = NULL
WHERE "payRateId" IN ('PENDING', 'APPROVED', 'REJECTED')
   OR NOT EXISTS (
     SELECT 1 FROM "pay_rates" pr WHERE pr."id" = "staff_hours"."payRateId"
   );

ALTER TABLE "staff_hours"
  ALTER COLUMN "status" SET DEFAULT 'PENDING';

CREATE INDEX "staff_hours_payRateId_idx" ON "staff_hours"("payRateId");

ALTER TABLE "staff_hours"
  ADD CONSTRAINT "staff_hours_payRateId_fkey"
  FOREIGN KEY ("payRateId") REFERENCES "pay_rates"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- Canonicalize the historical TeamInvitation store into invitations. Runtime
-- code no longer reads or writes team_invitations after this migration.
INSERT INTO "invitations" (
  "id", "email", "role", "token", "expiresAt", "organizationId",
  "invitedBy", "acceptedAt", "revokedAt", "createdAt", "updatedAt"
)
SELECT
  ti."id",
  lower(trim(ti."email")),
  CASE upper(ti."role")
    WHEN 'OWNER' THEN 'ADMIN'::"Role"
    WHEN 'ADMIN' THEN 'ADMIN'::"Role"
    WHEN 'MANAGER' THEN 'OPERATOR'::"Role"
    WHEN 'OPERATOR' THEN 'OPERATOR'::"Role"
    WHEN 'RECEPTIONIST' THEN 'FRONT_DESK'::"Role"
    WHEN 'FRONT_DESK' THEN 'FRONT_DESK'::"Role"
    ELSE 'INSTRUCTOR'::"Role"
  END,
  ti."token",
  ti."expiresAt",
  ti."organizationId",
  ti."invitedBy",
  ti."acceptedAt",
  CASE WHEN ti."status" = 'REVOKED' THEN ti."updatedAt" ELSE NULL END,
  ti."createdAt",
  ti."updatedAt"
FROM "team_invitations" ti
ON CONFLICT DO NOTHING;
