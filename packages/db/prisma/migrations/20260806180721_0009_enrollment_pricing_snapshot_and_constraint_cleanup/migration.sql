-- DropIndex
DROP INDEX "invoices_organizationId_paymentCode_key";

-- DropIndex
DROP INDEX "invoices_organizationId_sourceKey_key";

-- DropIndex
DROP INDEX "payments_organizationId_provider_externalTransactionId_key";

-- AlterTable
ALTER TABLE "enrollments" ADD COLUMN     "activatedAt" TIMESTAMP(3),
ADD COLUMN     "enrollmentFeeAmountSnapshot" DECIMAL(19,4),
ADD COLUMN     "enrollmentFeeCurrencySnapshot" VARCHAR(3),
ADD COLUMN     "pricingSourceId" TEXT,
ADD COLUMN     "pricingSourceType" VARCHAR(50);
