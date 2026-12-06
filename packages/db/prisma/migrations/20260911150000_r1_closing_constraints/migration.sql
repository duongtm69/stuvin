-- CreateEnum
CREATE TYPE "PaymentDomain" AS ENUM ('MEMBER_COMMERCE', 'PLATFORM_BILLING');

-- AlterTable: Add domain column to payment_attempts
ALTER TABLE "payment_attempts" ADD COLUMN "domain" "PaymentDomain" NOT NULL DEFAULT 'MEMBER_COMMERCE';

-- Add check constraint: PaymentAttempt domain isolation (Member attempts cannot reference Platform invoices, and vice versa)
ALTER TABLE "payment_attempts" ADD CONSTRAINT "chk_payment_attempt_domain_isolation"
  CHECK (
    NOT ("domain" = 'MEMBER_COMMERCE' AND "platformInvoiceId" IS NOT NULL) AND
    NOT ("domain" = 'PLATFORM_BILLING' AND "invoiceId" IS NOT NULL)
  );

-- Concurrency Partial Unique Index: Exactly one authoritative provider mapping per subscription
CREATE UNIQUE INDEX "uq_provider_sub_mapping_authoritative"
  ON "provider_subscription_mappings" ("subscriptionId")
  WHERE "isAuthoritative" = true;
