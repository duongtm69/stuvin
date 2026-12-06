-- AlterTable online_checkout_sessions: add classSessionId reference and index
ALTER TABLE "online_checkout_sessions" ADD COLUMN IF NOT EXISTS "classSessionId" TEXT;

ALTER TABLE "online_checkout_sessions" DROP CONSTRAINT IF EXISTS "online_checkout_sessions_classSessionId_fkey";
ALTER TABLE "online_checkout_sessions" ADD CONSTRAINT "online_checkout_sessions_classSessionId_fkey" FOREIGN KEY ("classSessionId") REFERENCES "class_sessions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "online_checkout_sessions_classSessionId_idx" ON "online_checkout_sessions"("classSessionId");

-- Deterministic backfill of single-occurrence schedule enrollments (831 rows)
-- Rows with 0 sessions (142) or >1 sessions (8) remain classSessionId: NULL without heuristic guessing.
WITH single_session_schedules AS (
  SELECT "classScheduleId", min(id) as single_session_id
  FROM "class_sessions"
  WHERE "deletedAt" IS NULL
  GROUP BY "classScheduleId"
  HAVING count(*) = 1
)
UPDATE "enrollments" e
SET "classSessionId" = s.single_session_id
FROM single_session_schedules s
WHERE e."classScheduleId" = s."classScheduleId"
  AND e."classSessionId" IS NULL;

-- Partial unique index to harden group booking duplicate prevention (D04-FIND-09)
-- Guards against duplicate active/booked/waitlisted enrollments for the same customer and occurrence.
CREATE UNIQUE INDEX IF NOT EXISTS "idx_enrollments_unique_active_occurrence"
ON "enrollments" ("organizationId", "customerProfileId", "classSessionId")
WHERE "classSessionId" IS NOT NULL
  AND "status" IN ('BOOKED', 'ACTIVE', 'WAITLISTED')
  AND "deletedAt" IS NULL;
