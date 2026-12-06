-- AlterTable class_sessions: add version for optimistic concurrency control
ALTER TABLE "class_sessions" ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

-- Redefine foreign keys on enrollments to RESTRICT on delete
ALTER TABLE "enrollments" DROP CONSTRAINT IF EXISTS "enrollments_classSessionId_fkey";
ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_classSessionId_fkey" FOREIGN KEY ("classSessionId") REFERENCES "class_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Redefine foreign keys on session_payroll_records to RESTRICT on delete
ALTER TABLE "session_payroll_records" DROP CONSTRAINT IF EXISTS "session_payroll_records_classSessionId_fkey";
ALTER TABLE "session_payroll_records" ADD CONSTRAINT "session_payroll_records_classSessionId_fkey" FOREIGN KEY ("classSessionId") REFERENCES "class_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
