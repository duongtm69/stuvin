-- Phase 3.0 v2 schema: DRAFT status, OCC version, PricingModel, OfferingPriceStatus, Location FK
-- Applied manually via docker psql due to PostgreSQL enum commit ordering constraint.

-- AlterEnum: Add DRAFT to OfferingStatus
-- Moved to a separate migration 20260814155959_add_draft_enum to avoid transaction commit ordering issues.
-- CreateEnum
CREATE TYPE "PricingModel" AS ENUM ('FLAT_FEE', 'PER_SESSION');

-- CreateEnum
CREATE TYPE "OfferingPriceStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- DropIndex
DROP INDEX IF EXISTS "offering_prices_offeringId_idx";

-- AlterTable: offering_prices
ALTER TABLE "offering_prices"
  ADD COLUMN IF NOT EXISTS "pricingModel" "PricingModel" NOT NULL DEFAULT 'FLAT_FEE',
  ADD COLUMN IF NOT EXISTS "status" "OfferingPriceStatus" NOT NULL DEFAULT 'ACTIVE';

ALTER TABLE "offering_prices" ALTER COLUMN "effectiveFrom" DROP DEFAULT;

-- AlterTable: offerings
ALTER TABLE "offerings"
  ADD COLUMN IF NOT EXISTS "version" INTEGER NOT NULL DEFAULT 1;

ALTER TABLE "offerings" ALTER COLUMN "status" SET DEFAULT 'DRAFT';

-- CreateIndex (Removed because it was already created in phase_2_2_correctness_gates)
CREATE INDEX IF NOT EXISTS "offering_prices_offeringId_effectiveFrom_idx"
  ON "offering_prices"("offeringId", "effectiveFrom");

-- AddForeignKey
ALTER TABLE "offering_location_availabilities"
  ADD CONSTRAINT "offering_location_availabilities_locationId_fkey"
  FOREIGN KEY ("locationId") REFERENCES "locations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
