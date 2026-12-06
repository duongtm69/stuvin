-- CreateEnum
CREATE TYPE "OfferingType" AS ENUM ('CLASS', 'MEMBERSHIP', 'CREDIT_PACK');

-- CreateEnum
CREATE TYPE "EntitlementStatus" AS ENUM ('PENDING', 'ACTIVE', 'EXPIRED', 'REVOKED');

-- CreateEnum
CREATE TYPE "CreditLedgerEntryType" AS ENUM ('CREDIT_ADDED', 'CREDIT_CONSUMED', 'CREDIT_REVERSED');

-- CreateEnum
CREATE TYPE "DiscountType" AS ENUM ('PERCENTAGE', 'FIXED_AMOUNT');

-- AlterTable
ALTER TABLE "invoices" ADD COLUMN     "discountAmount" DECIMAL(19,4),
ADD COLUMN     "discountId" TEXT;

-- AlterTable
ALTER TABLE "offerings" ADD COLUMN     "type" "OfferingType" NOT NULL DEFAULT 'CLASS';

-- CreateTable
CREATE TABLE "entitlements" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "invoiceId" TEXT,
    "status" "EntitlementStatus" NOT NULL DEFAULT 'PENDING',
    "validFrom" TIMESTAMP(3),
    "validUntil" TIMESTAMP(3),
    "initialCredits" INTEGER,
    "remainingCredits" INTEGER,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "entitlements_pkey" PRIMARY KEY ("id")
);

-- Phase 3.1: Database-level invariant
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_remainingCredits_check" CHECK ("remainingCredits" >= 0);

-- CreateTable
CREATE TABLE "credit_ledger_entries" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "entitlementId" TEXT NOT NULL,
    "type" "CreditLedgerEntryType" NOT NULL,
    "amount" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "sourceType" VARCHAR(100) NOT NULL,
    "sourceId" TEXT NOT NULL,
    "idempotencyKey" VARCHAR(255) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "discounts" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "type" "DiscountType" NOT NULL,
    "value" DECIMAL(19,4) NOT NULL,
    "maxUses" INTEGER,
    "uses" INTEGER NOT NULL DEFAULT 0,
    "validFrom" TIMESTAMP(3),
    "validUntil" TIMESTAMP(3),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "discounts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "entitlements_organizationId_idx" ON "entitlements"("organizationId");

-- CreateIndex
CREATE INDEX "entitlements_organizationId_customerId_idx" ON "entitlements"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "entitlements_organizationId_status_idx" ON "entitlements"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "credit_ledger_entries_idempotencyKey_key" ON "credit_ledger_entries"("idempotencyKey");

-- CreateIndex
CREATE INDEX "credit_ledger_entries_organizationId_idx" ON "credit_ledger_entries"("organizationId");

-- CreateIndex
CREATE INDEX "credit_ledger_entries_organizationId_customerId_idx" ON "credit_ledger_entries"("organizationId", "customerId");

-- CreateIndex
CREATE INDEX "credit_ledger_entries_entitlementId_idx" ON "credit_ledger_entries"("entitlementId");

-- CreateIndex
CREATE INDEX "discounts_organizationId_idx" ON "discounts"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "discounts_organizationId_code_key" ON "discounts"("organizationId", "code");

-- Index already exists from phase 2.2

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_discountId_fkey" FOREIGN KEY ("discountId") REFERENCES "discounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "offerings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "credit_ledger_entries" ADD CONSTRAINT "credit_ledger_entries_entitlementId_fkey" FOREIGN KEY ("entitlementId") REFERENCES "entitlements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

