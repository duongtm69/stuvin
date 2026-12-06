-- Restore Tuition schema that existed in rehearsal databases but was absent
-- from migration history. Keep existing records and definitions intact.
BEGIN;
DO $$ BEGIN
  CREATE TYPE "TuitionDiscountCategory" AS ENUM ('NUMBER_OF_CHILDREN', 'NUMBER_OF_BOOKINGS', 'AVERAGE_HOURS_PER_WEEK');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "TuitionDiscountType" AS ENUM ('PERCENTAGE', 'FIXED_VALUE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "RegistrationFeeTiming" AS ENUM ('AT_FIRST_INSTALLMENT', 'AT_CHECKOUT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "tuition_ledgers" (
  "id" TEXT PRIMARY KEY, "organizationId" TEXT NOT NULL,
  "name" VARCHAR(255) NOT NULL, "description" TEXT,
  "onlyAllowBookingsViaTuitionLedger" BOOLEAN NOT NULL DEFAULT false,
  "totalTuitionPriceCap" DECIMAL(19,4),
  "registrationFeePerChild" DECIMAL(19,4) DEFAULT 0,
  "maxRegistrationFeePerParent" DECIMAL(19,4) DEFAULT 0,
  "registrationFeeTiming" "RegistrationFeeTiming" NOT NULL DEFAULT 'AT_FIRST_INSTALLMENT',
  "noRegistrationFeeIntervalDays" INTEGER NOT NULL DEFAULT 0,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'VND', "status" VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
  "deletedAt" TIMESTAMP(3), "deletedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE IF NOT EXISTS "tuition_ledger_installments" (
  "id" TEXT PRIMARY KEY, "organizationId" TEXT NOT NULL, "tuitionLedgerId" TEXT NOT NULL,
  "installmentNumber" INTEGER NOT NULL, "dueAt" TIMESTAMP(3) NOT NULL,
  "amount" DECIMAL(19,4), "percentage" DECIMAL(5,2),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "tuition_ledger_installments_tuitionLedgerId_fkey" FOREIGN KEY ("tuitionLedgerId") REFERENCES "tuition_ledgers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE TABLE IF NOT EXISTS "tuition_ledger_discounts" (
  "id" TEXT PRIMARY KEY, "organizationId" TEXT NOT NULL, "tuitionLedgerId" TEXT NOT NULL,
  "category" "TuitionDiscountCategory" NOT NULL DEFAULT 'NUMBER_OF_CHILDREN',
  "minValue" DECIMAL(10,2) NOT NULL, "discountType" "TuitionDiscountType" NOT NULL DEFAULT 'PERCENTAGE',
  "discountValue" DECIMAL(19,4) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "tuition_ledger_discounts_tuitionLedgerId_fkey" FOREIGN KEY ("tuitionLedgerId") REFERENCES "tuition_ledgers"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
ALTER TABLE "class_schedules" ADD COLUMN IF NOT EXISTS "tuitionLedgerId" TEXT;
ALTER TABLE "tuition_ledger_entries" ADD COLUMN IF NOT EXISTS "tuitionLedgerId" TEXT;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='class_schedules'::regclass AND conname='class_schedules_tuitionLedgerId_fkey') THEN
    ALTER TABLE "class_schedules" ADD CONSTRAINT "class_schedules_tuitionLedgerId_fkey" FOREIGN KEY ("tuitionLedgerId") REFERENCES "tuition_ledgers"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='tuition_ledger_entries'::regclass AND conname='tuition_ledger_entries_tuitionLedgerId_fkey') THEN
    ALTER TABLE "tuition_ledger_entries" ADD CONSTRAINT "tuition_ledger_entries_tuitionLedgerId_fkey" FOREIGN KEY ("tuitionLedgerId") REFERENCES "tuition_ledgers"("id") ON DELETE SET NULL ON UPDATE CASCADE NOT VALID;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS "tuition_ledgers_organizationId_idx" ON "tuition_ledgers"("organizationId");
CREATE INDEX IF NOT EXISTS "tuition_ledgers_organizationId_status_idx" ON "tuition_ledgers"("organizationId","status");
CREATE INDEX IF NOT EXISTS "tuition_ledger_installments_organizationId_idx" ON "tuition_ledger_installments"("organizationId");
CREATE INDEX IF NOT EXISTS "tuition_ledger_installments_tuitionLedgerId_idx" ON "tuition_ledger_installments"("tuitionLedgerId");
CREATE INDEX IF NOT EXISTS "tuition_ledger_discounts_organizationId_idx" ON "tuition_ledger_discounts"("organizationId");
CREATE INDEX IF NOT EXISTS "tuition_ledger_discounts_tuitionLedgerId_idx" ON "tuition_ledger_discounts"("tuitionLedgerId");
CREATE INDEX IF NOT EXISTS "tuition_ledger_entries_organizationId_tuitionLedgerId_idx" ON "tuition_ledger_entries"("organizationId","tuitionLedgerId");
COMMIT;
