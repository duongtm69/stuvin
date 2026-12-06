-- CreateEnum
CREATE TYPE "BillingExecutionMode" AS ENUM ('PROVIDER_MANAGED', 'STUVIN_MANAGED', 'MANUAL');

-- CreateEnum
CREATE TYPE "CollectionMode" AS ENUM ('AUTO_CHARGE', 'PROVIDER_SUBSCRIPTION', 'MANUAL_INVOICE', 'PAYMENT_LINK', 'BANK_TRANSFER');

-- CreateEnum
CREATE TYPE "CommercialModel" AS ENUM ('DIRECT_MERCHANT', 'MERCHANT_OF_RECORD', 'CONNECTED_MERCHANT');

-- CreateEnum
CREATE TYPE "PaymentAttemptStatus" AS ENUM ('PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'CANCELED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "RefundStatus" AS ENUM ('REQUESTED', 'PROCESSING', 'SUCCEEDED', 'FAILED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PaymentProvider" ADD VALUE 'POLAR';
ALTER TYPE "PaymentProvider" ADD VALUE 'PAYPAL';

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "PlatformPaymentProvider" ADD VALUE 'POLAR';
ALTER TYPE "PlatformPaymentProvider" ADD VALUE 'PAYPAL';

-- AlterTable
ALTER TABLE "platform_subscriptions" ADD COLUMN     "billingExecutionMode" "BillingExecutionMode" NOT NULL DEFAULT 'PROVIDER_MANAGED',
ADD COLUMN     "commercialModel" "CommercialModel" NOT NULL DEFAULT 'DIRECT_MERCHANT';

-- CreateTable
CREATE TABLE "payment_attempts" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT,
    "invoiceId" TEXT,
    "platformInvoiceId" TEXT,
    "provider" VARCHAR(50) NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "status" "PaymentAttemptStatus" NOT NULL DEFAULT 'PENDING',
    "externalAttemptId" VARCHAR(255),
    "idempotencyKey" VARCHAR(255) NOT NULL,
    "errorCode" VARCHAR(100),
    "errorMessage" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payment_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'REQUESTED',
    "reason" TEXT,
    "requestedBy" TEXT,
    "approvedBy" TEXT,
    "provider" "PaymentProvider" NOT NULL,
    "providerRefundId" VARCHAR(255),
    "idempotencyKey" VARCHAR(255) NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_refunds" (
    "id" TEXT NOT NULL,
    "platformPaymentId" TEXT NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "status" "RefundStatus" NOT NULL DEFAULT 'REQUESTED',
    "reason" TEXT,
    "requestedBy" TEXT,
    "provider" "PlatformPaymentProvider" NOT NULL,
    "providerRefundId" VARCHAR(255),
    "idempotencyKey" VARCHAR(255) NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "platform_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_customer_mappings" (
    "id" TEXT NOT NULL,
    "domain" VARCHAR(50) NOT NULL,
    "entityId" TEXT NOT NULL,
    "provider" VARCHAR(50) NOT NULL,
    "externalCustomerId" VARCHAR(255) NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "provider_customer_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_subscription_mappings" (
    "id" TEXT NOT NULL,
    "subscriptionId" TEXT NOT NULL,
    "provider" "PlatformPaymentProvider" NOT NULL,
    "externalSubscriptionId" VARCHAR(255) NOT NULL,
    "status" VARCHAR(50) NOT NULL DEFAULT 'ACTIVE',
    "isAuthoritative" BOOLEAN NOT NULL DEFAULT false,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "provider_subscription_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_price_mappings" (
    "id" TEXT NOT NULL,
    "planTier" "PlanTier" NOT NULL,
    "billingCycle" "BillingCycle" NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "provider" "PlatformPaymentProvider" NOT NULL,
    "externalProductId" VARCHAR(255),
    "externalPriceId" VARCHAR(255) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "provider_price_mappings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoice_lines" (
    "id" TEXT NOT NULL,
    "invoiceId" TEXT NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitAmount" DECIMAL(19,4) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "discount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "tax" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "lineTotal" DECIMAL(19,4) NOT NULL,
    "pricingSourceType" VARCHAR(50),
    "pricingSourceId" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "platform_invoice_lines" (
    "id" TEXT NOT NULL,
    "platformInvoiceId" TEXT NOT NULL,
    "description" VARCHAR(500) NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unitAmount" DECIMAL(19,4) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "discount" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "tax" DECIMAL(19,4) NOT NULL DEFAULT 0,
    "lineTotal" DECIMAL(19,4) NOT NULL,
    "catalogVersion" VARCHAR(50) DEFAULT 'v1.0',
    "planTier" "PlanTier",
    "addonKey" VARCHAR(100),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "platform_invoice_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "payment_attempts_idempotencyKey_key" ON "payment_attempts"("idempotencyKey");

-- CreateIndex
CREATE INDEX "payment_attempts_organizationId_idx" ON "payment_attempts"("organizationId");

-- CreateIndex
CREATE INDEX "payment_attempts_invoiceId_idx" ON "payment_attempts"("invoiceId");

-- CreateIndex
CREATE INDEX "payment_attempts_platformInvoiceId_idx" ON "payment_attempts"("platformInvoiceId");

-- CreateIndex
CREATE INDEX "payment_attempts_status_idx" ON "payment_attempts"("status");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_idempotencyKey_key" ON "refunds"("idempotencyKey");

-- CreateIndex
CREATE INDEX "refunds_organizationId_idx" ON "refunds"("organizationId");

-- CreateIndex
CREATE INDEX "refunds_paymentId_idx" ON "refunds"("paymentId");

-- CreateIndex
CREATE INDEX "refunds_status_idx" ON "refunds"("status");

-- CreateIndex
CREATE UNIQUE INDEX "platform_refunds_idempotencyKey_key" ON "platform_refunds"("idempotencyKey");

-- CreateIndex
CREATE INDEX "platform_refunds_platformPaymentId_idx" ON "platform_refunds"("platformPaymentId");

-- CreateIndex
CREATE INDEX "platform_refunds_status_idx" ON "platform_refunds"("status");

-- CreateIndex
CREATE INDEX "provider_customer_mappings_domain_entityId_idx" ON "provider_customer_mappings"("domain", "entityId");

-- CreateIndex
CREATE UNIQUE INDEX "provider_customer_mappings_provider_externalCustomerId_key" ON "provider_customer_mappings"("provider", "externalCustomerId");

-- CreateIndex
CREATE INDEX "provider_subscription_mappings_subscriptionId_idx" ON "provider_subscription_mappings"("subscriptionId");

-- CreateIndex
CREATE UNIQUE INDEX "provider_subscription_mappings_provider_externalSubscriptio_key" ON "provider_subscription_mappings"("provider", "externalSubscriptionId");

-- CreateIndex
CREATE INDEX "provider_price_mappings_planTier_billingCycle_currency_idx" ON "provider_price_mappings"("planTier", "billingCycle", "currency");

-- CreateIndex
CREATE UNIQUE INDEX "provider_price_mappings_provider_externalPriceId_key" ON "provider_price_mappings"("provider", "externalPriceId");

-- CreateIndex
CREATE INDEX "invoice_lines_invoiceId_idx" ON "invoice_lines"("invoiceId");

-- CreateIndex
CREATE INDEX "platform_invoice_lines_platformInvoiceId_idx" ON "platform_invoice_lines"("platformInvoiceId");

-- AddForeignKey
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_platformInvoiceId_fkey" FOREIGN KEY ("platformInvoiceId") REFERENCES "platform_invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_refunds" ADD CONSTRAINT "platform_refunds_platformPaymentId_fkey" FOREIGN KEY ("platformPaymentId") REFERENCES "platform_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_subscription_mappings" ADD CONSTRAINT "provider_subscription_mappings_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "platform_subscriptions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoice_lines" ADD CONSTRAINT "invoice_lines_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "platform_invoice_lines" ADD CONSTRAINT "platform_invoice_lines_platformInvoiceId_fkey" FOREIGN KEY ("platformInvoiceId") REFERENCES "platform_invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;

