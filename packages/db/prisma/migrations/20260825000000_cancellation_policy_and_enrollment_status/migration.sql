-- AlterEnum
ALTER TYPE "EnrollmentStatus" ADD VALUE IF NOT EXISTS 'BOOKED';
ALTER TYPE "EnrollmentStatus" ADD VALUE IF NOT EXISTS 'ATTENDED';
ALTER TYPE "EnrollmentStatus" ADD VALUE IF NOT EXISTS 'NO_SHOW';
ALTER TYPE "EnrollmentStatus" ADD VALUE IF NOT EXISTS 'CANCELLED_EARLY';
ALTER TYPE "EnrollmentStatus" ADD VALUE IF NOT EXISTS 'CANCELLED_LATE';
ALTER TYPE "EnrollmentStatus" ADD VALUE IF NOT EXISTS 'CANCELLED_BY_STUDIO';

-- AlterTable
ALTER TABLE "enrollments" 
ADD COLUMN IF NOT EXISTS "classSessionId" TEXT,
ADD COLUMN IF NOT EXISTS "entitlementId" TEXT,
ADD COLUMN IF NOT EXISTS "cancelReason" TEXT,
ADD COLUMN IF NOT EXISTS "hoursUntilClassAtCancellation" DOUBLE PRECISION,
ADD COLUMN IF NOT EXISTS "refundedCredit" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "enrollments_classSessionId_idx" ON "enrollments"("classSessionId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "enrollments_entitlementId_idx" ON "enrollments"("entitlementId");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_classSessionId_fkey" FOREIGN KEY ("classSessionId") REFERENCES "class_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    ALTER TABLE "enrollments" ADD CONSTRAINT "enrollments_entitlementId_fkey" FOREIGN KEY ("entitlementId") REFERENCES "entitlements"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
