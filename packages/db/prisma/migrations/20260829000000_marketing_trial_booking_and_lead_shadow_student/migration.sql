-- CreateEnum
CREATE TYPE "LeadStatus" AS ENUM ('NEW', 'TRIAL_BOOKED', 'TRIAL_COMPLETED', 'CONVERTED', 'DEAD');

-- AlterTable
ALTER TABLE "students" 
ADD COLUMN IF NOT EXISTS "isProspect" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "students_organizationId_isProspect_idx" ON "students"("organizationId", "isProspect");

-- AlterTable
ALTER TABLE "enrollments" 
ADD COLUMN IF NOT EXISTS "isTrial" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "trialSource" TEXT;

-- AlterTable
ALTER TABLE "leads" 
ADD COLUMN IF NOT EXISTS "fullName" TEXT,
ADD COLUMN IF NOT EXISTS "phoneNumber" TEXT,
ADD COLUMN IF NOT EXISTS "status" "LeadStatus" NOT NULL DEFAULT 'NEW',
ADD COLUMN IF NOT EXISTS "studentId" TEXT,
ALTER COLUMN "displayName" DROP NOT NULL,
ALTER COLUMN "pipelineStageId" DROP NOT NULL,
ALTER COLUMN "source" SET DEFAULT 'DIRECT';

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "leads_studentId_key" ON "leads"("studentId");
CREATE INDEX IF NOT EXISTS "leads_organizationId_status_idx" ON "leads"("organizationId", "status");
CREATE INDEX IF NOT EXISTS "leads_organizationId_phoneNumber_idx" ON "leads"("organizationId", "phoneNumber");
CREATE INDEX IF NOT EXISTS "leads_organizationId_studentId_idx" ON "leads"("organizationId", "studentId");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "leads" ADD CONSTRAINT "leads_studentId_fkey" FOREIGN KEY ("studentId") REFERENCES "students"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
