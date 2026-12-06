-- AlterTable
ALTER TABLE "teacher_pay_configs" 
ADD COLUMN IF NOT EXISTS "baseAmount" DECIMAL(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS "perStudentBonus" DECIMAL(12,2) DEFAULT 0;

-- AlterTable
ALTER TABLE "payroll_records" 
ALTER COLUMN "periodId" DROP NOT NULL,
ADD COLUMN IF NOT EXISTS "classSessionId" TEXT,
ADD COLUMN IF NOT EXISTS "attendeeCount" INTEGER DEFAULT 0,
ADD COLUMN IF NOT EXISTS "basePay" DECIMAL(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS "bonusPay" DECIMAL(12,2) DEFAULT 0,
ADD COLUMN IF NOT EXISTS "totalPay" DECIMAL(12,2) DEFAULT 0;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "payroll_records_classSessionId_idx" ON "payroll_records"("classSessionId");

-- CreateTable
CREATE TABLE IF NOT EXISTS "session_payroll_records" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "classSessionId" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "isSubstitute" BOOLEAN NOT NULL DEFAULT false,
    "attendeeCount" INTEGER NOT NULL DEFAULT 0,
    "basePay" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "bonusPay" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "totalPay" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'VND',
    "calculatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "calculatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "session_payroll_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "session_payroll_records_classSessionId_key" ON "session_payroll_records"("classSessionId");
CREATE UNIQUE INDEX IF NOT EXISTS "session_payroll_records_organizationId_classSessionId_key" ON "session_payroll_records"("organizationId", "classSessionId");
CREATE INDEX IF NOT EXISTS "session_payroll_records_organizationId_idx" ON "session_payroll_records"("organizationId");
CREATE INDEX IF NOT EXISTS "session_payroll_records_teacherId_idx" ON "session_payroll_records"("teacherId");
CREATE INDEX IF NOT EXISTS "session_payroll_records_classSessionId_idx" ON "session_payroll_records"("classSessionId");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "session_payroll_records" ADD CONSTRAINT "session_payroll_records_classSessionId_fkey" FOREIGN KEY ("classSessionId") REFERENCES "class_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
