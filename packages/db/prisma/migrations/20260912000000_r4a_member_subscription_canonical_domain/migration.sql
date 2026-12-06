-- CreateEnum
CREATE TYPE "MemberSubscriptionStatus" AS ENUM ('PENDING', 'ACTIVE', 'PAST_DUE', 'PAUSED', 'SUSPENDED', 'CANCELING', 'CANCELED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "BillingIntervalUnit" AS ENUM ('DAY', 'WEEK', 'MONTH', 'YEAR');

-- CreateEnum
CREATE TYPE "MemberEntitlementType" AS ENUM ('UNLIMITED', 'CREDIT_BASED', 'TIME_ACCESS');

-- CreateEnum
CREATE TYPE "CreditRolloverPolicy" AS ENUM ('EXPIRE', 'ROLLOVER_ALL', 'ROLLOVER_LIMIT');

-- AlterEnum
ALTER TYPE "InvoiceSourceType" ADD VALUE 'MEMBER_SUBSCRIPTION';

-- AlterTable
ALTER TABLE "entitlements" ADD COLUMN     "memberSubscriptionId" TEXT;

-- AlterTable
ALTER TABLE "offerings" ADD COLUMN     "creditsPerPeriod" INTEGER,
ADD COLUMN     "entitlementType" "MemberEntitlementType",
ADD COLUMN     "intervalCount" INTEGER,
ADD COLUMN     "intervalUnit" "BillingIntervalUnit",
ADD COLUMN     "rolloverPolicy" "CreditRolloverPolicy";

-- CreateTable
CREATE TABLE "member_subscriptions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "customerProfileId" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "canonicalPriceId" TEXT,
    "status" "MemberSubscriptionStatus" NOT NULL DEFAULT 'PENDING',
    "currentPeriodStart" TIMESTAMP(3) NOT NULL,
    "currentPeriodEnd" TIMESTAMP(3) NOT NULL,
    "nextBillingAt" TIMESTAMP(3),
    "cancelAtPeriodEnd" BOOLEAN NOT NULL DEFAULT false,
    "canceledAt" TIMESTAMP(3),
    "pausedAt" TIMESTAMP(3),
    "resumeAt" TIMESTAMP(3),
    "billingProvider" VARCHAR(50) NOT NULL DEFAULT 'MANUAL',
    "billingExecutionMode" "BillingExecutionMode" NOT NULL DEFAULT 'MANUAL',
    "collectionMode" "CollectionMode" NOT NULL DEFAULT 'MANUAL_INVOICE',
    "commercialModel" "CommercialModel" NOT NULL DEFAULT 'DIRECT_MERCHANT',
    "intervalUnit" "BillingIntervalUnit" NOT NULL DEFAULT 'MONTH',
    "intervalCount" INTEGER NOT NULL DEFAULT 1,
    "paymentMethodRef" VARCHAR(255),
    "pendingOfferingId" TEXT,
    "pendingPriceId" TEXT,
    "pendingEffectiveAt" TIMESTAMP(3),
    "failedPaymentCount" INTEGER NOT NULL DEFAULT 0,
    "lastFailedPaymentAt" TIMESTAMP(3),
    "entitlementType" "MemberEntitlementType" NOT NULL DEFAULT 'TIME_ACCESS',
    "creditsPerPeriod" INTEGER,
    "rolloverPolicy" "CreditRolloverPolicy" NOT NULL DEFAULT 'EXPIRE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "member_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member_subscription_periods" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "memberSubscriptionId" TEXT NOT NULL,
    "periodStart" TIMESTAMP(3) NOT NULL,
    "periodEnd" TIMESTAMP(3) NOT NULL,
    "invoiceId" TEXT,
    "status" VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "member_subscription_periods_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "member_provider_subscription_mappings" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "memberSubscriptionId" TEXT NOT NULL,
    "provider" "PaymentProvider" NOT NULL,
    "externalSubscriptionId" VARCHAR(255) NOT NULL,
    "status" VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
    "isAuthoritative" BOOLEAN NOT NULL DEFAULT false,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "member_provider_subscription_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "member_subscriptions_organizationId_idx" ON "member_subscriptions"("organizationId");

-- CreateIndex
CREATE INDEX "member_subscriptions_organizationId_customerProfileId_idx" ON "member_subscriptions"("organizationId", "customerProfileId");

-- CreateIndex
CREATE INDEX "member_subscriptions_organizationId_status_idx" ON "member_subscriptions"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "member_subscription_periods_invoiceId_key" ON "member_subscription_periods"("invoiceId");

-- CreateIndex
CREATE INDEX "member_subscription_periods_organizationId_idx" ON "member_subscription_periods"("organizationId");

-- CreateIndex
CREATE INDEX "member_subscription_periods_memberSubscriptionId_idx" ON "member_subscription_periods"("memberSubscriptionId");

-- CreateIndex
CREATE UNIQUE INDEX "member_subscription_periods_memberSubscriptionId_periodStar_key" ON "member_subscription_periods"("memberSubscriptionId", "periodStart", "periodEnd");

-- CreateIndex
CREATE INDEX "member_provider_subscription_mappings_organizationId_idx" ON "member_provider_subscription_mappings"("organizationId");

-- CreateIndex
CREATE INDEX "member_provider_subscription_mappings_memberSubscriptionId_idx" ON "member_provider_subscription_mappings"("memberSubscriptionId");

-- CreateIndex
CREATE UNIQUE INDEX "member_provider_subscription_mappings_provider_externalSubs_key" ON "member_provider_subscription_mappings"("provider", "externalSubscriptionId");

-- CreateIndex
CREATE INDEX "entitlements_memberSubscriptionId_idx" ON "entitlements"("memberSubscriptionId");

-- AddForeignKey
ALTER TABLE "entitlements" ADD CONSTRAINT "entitlements_memberSubscriptionId_fkey" FOREIGN KEY ("memberSubscriptionId") REFERENCES "member_subscriptions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_subscriptions" ADD CONSTRAINT "member_subscriptions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_subscriptions" ADD CONSTRAINT "member_subscriptions_customerProfileId_fkey" FOREIGN KEY ("customerProfileId") REFERENCES "customer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_subscriptions" ADD CONSTRAINT "member_subscriptions_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "offerings"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_subscription_periods" ADD CONSTRAINT "member_subscription_periods_memberSubscriptionId_fkey" FOREIGN KEY ("memberSubscriptionId") REFERENCES "member_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_subscription_periods" ADD CONSTRAINT "member_subscription_periods_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_provider_subscription_mappings" ADD CONSTRAINT "member_provider_subscription_mappings_memberSubscriptionId_fkey" FOREIGN KEY ("memberSubscriptionId") REFERENCES "member_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
