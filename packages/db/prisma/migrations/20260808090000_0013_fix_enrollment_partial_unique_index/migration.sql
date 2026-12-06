-- Drop old un-scoped unique index that prevented re-enrollment after CANCELLED / COMPLETED
DROP INDEX IF EXISTS "enrollments_studentId_classScheduleId_key";

-- Create partial unique index enforcing only ONE active or waitlisted enrollment per (organizationId, classScheduleId, studentId)
CREATE UNIQUE INDEX "enrollments_active_waitlisted_unique"
ON "enrollments" ("organizationId", "classScheduleId", "studentId")
WHERE "deletedAt" IS NULL AND "status" IN ('ACTIVE', 'WAITLISTED');
