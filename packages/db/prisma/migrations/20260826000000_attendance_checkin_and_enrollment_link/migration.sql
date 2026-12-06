-- AlterTable
ALTER TABLE "attendance_records" 
ADD COLUMN IF NOT EXISTS "enrollmentId" TEXT,
ADD COLUMN IF NOT EXISTS "checkInTime" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "checkInMethod" TEXT DEFAULT 'MANUAL';

-- CreateIndex
CREATE INDEX IF NOT EXISTS "attendance_records_enrollmentId_idx" ON "attendance_records"("enrollmentId");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_enrollmentId_fkey" FOREIGN KEY ("enrollmentId") REFERENCES "enrollments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
