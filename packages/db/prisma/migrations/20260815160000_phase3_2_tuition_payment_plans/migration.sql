-- CreateEnum
CREATE TYPE "PaymentPlanStatus" AS ENUM ('DRAFT', 'ACTIVE', 'COMPLETED', 'DEFAULTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PaymentPlanFrequency" AS ENUM ('WEEKLY', 'BIWEEKLY', 'MONTHLY', 'CUSTOM');

-- CreateEnum
CREATE TYPE "InstallmentStatus" AS ENUM ('PENDING', 'UPCOMING', 'DUE', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'WAIVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TuitionLedgerEntryType" AS ENUM ('DEBIT_INVOICE', 'DEBIT_FEE', 'CREDIT_PAYMENT', 'CREDIT_DISCOUNT', 'DEBIT_REFUND', 'CREDIT_ADJUSTMENT', 'CREDIT_WAIVER');

-- CreateTable
CREATE TABLE "payment_plans" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT,
    "studentId" TEXT,
    "invoiceId" TEXT NOT NULL,
    "status" "PaymentPlanStatus" NOT NULL DEFAULT 'DRAFT',
    "frequency" "PaymentPlanFrequency" NOT NULL DEFAULT 'MONTHLY',
    "totalAmount" DECIMAL(19,4) NOT NULL,
    "depositAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "planFeeAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "discountAmount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "gracePeriodDays" INTEGER NOT NULL DEFAULT 3,
    "version" INTEGER NOT NULL DEFAULT 1,
    "scheduleSnapshot" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "payment_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_plan_installments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "installmentNumber" INTEGER NOT NULL,
    "title" VARCHAR(100),
    "amount" DECIMAL(19,4) NOT NULL,
    "remainingAmount" DECIMAL(19,4) NOT NULL,
    "lateFee" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "dueAt" TIMESTAMP(3) NOT NULL,
    "gracePeriodDays" INTEGER NOT NULL DEFAULT 3,
    "paidAt" TIMESTAMP(3),
    "status" "InstallmentStatus" NOT NULL DEFAULT 'PENDING',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_plan_installments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_allocations" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "invoiceId" TEXT,
    "installmentId" TEXT,
    "amount" DECIMAL(19,4) NOT NULL,
    "idempotencyKey" VARCHAR(255) NOT NULL,
    "allocatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tuition_ledger_entries" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT,
    "studentId" TEXT,
    "invoiceId" TEXT,
    "installmentId" TEXT,
    "paymentId" TEXT,
    "type" "TuitionLedgerEntryType" NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "balanceAfter" DECIMAL(19,4) NOT NULL,
    "sourceType" VARCHAR(100) NOT NULL,
    "sourceId" TEXT NOT NULL,
    "idempotencyKey" VARCHAR(255) NOT NULL,
    "payloadHash" VARCHAR(64),
    "reversalOfId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tuition_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_plans_invoiceId_key" ON "payment_plans"("invoiceId");
CREATE INDEX "payment_plans_organizationId_idx" ON "payment_plans"("organizationId");
CREATE INDEX "payment_plans_organizationId_status_idx" ON "payment_plans"("organizationId", "status");
CREATE INDEX "payment_plans_invoiceId_idx" ON "payment_plans"("invoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "payment_plan_installments_planId_installmentNumber_key" ON "payment_plan_installments"("planId", "installmentNumber");
CREATE INDEX "payment_plan_installments_organizationId_idx" ON "payment_plan_installments"("organizationId");
CREATE INDEX "payment_plan_installments_organizationId_status_idx" ON "payment_plan_installments"("organizationId", "status");
CREATE INDEX "payment_plan_installments_dueAt_idx" ON "payment_plan_installments"("dueAt");

-- CreateIndex
CREATE UNIQUE INDEX "payment_allocations_idempotencyKey_key" ON "payment_allocations"("idempotencyKey");
CREATE INDEX "payment_allocations_organizationId_idx" ON "payment_allocations"("organizationId");
CREATE INDEX "payment_allocations_paymentId_idx" ON "payment_allocations"("paymentId");
CREATE INDEX "payment_allocations_installmentId_idx" ON "payment_allocations"("installmentId");

-- CreateIndex
CREATE UNIQUE INDEX "tuition_ledger_entries_idempotencyKey_key" ON "tuition_ledger_entries"("idempotencyKey");
CREATE INDEX "tuition_ledger_entries_organizationId_idx" ON "tuition_ledger_entries"("organizationId");
CREATE INDEX "tuition_ledger_entries_organizationId_customerId_idx" ON "tuition_ledger_entries"("organizationId", "customerId");
CREATE INDEX "tuition_ledger_entries_organizationId_studentId_idx" ON "tuition_ledger_entries"("organizationId", "studentId");
CREATE INDEX "tuition_ledger_entries_invoiceId_idx" ON "tuition_ledger_entries"("invoiceId");
CREATE INDEX "tuition_ledger_entries_installmentId_idx" ON "tuition_ledger_entries"("installmentId");

-- AddForeignKey
ALTER TABLE "payment_plans" ADD CONSTRAINT "payment_plans_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_plan_installments" ADD CONSTRAINT "payment_plan_installments_planId_fkey" FOREIGN KEY ("planId") REFERENCES "payment_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "payment_allocations" ADD CONSTRAINT "payment_allocations_installmentId_fkey" FOREIGN KEY ("installmentId") REFERENCES "payment_plan_installments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tuition_ledger_entries" ADD CONSTRAINT "tuition_ledger_entries_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "tuition_ledger_entries" ADD CONSTRAINT "tuition_ledger_entries_installmentId_fkey" FOREIGN KEY ("installmentId") REFERENCES "payment_plan_installments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "tuition_ledger_entries" ADD CONSTRAINT "tuition_ledger_entries_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
