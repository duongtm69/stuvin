/*
  Warnings:

  - A unique constraint covering the columns `[organizationId,customerId,studentId]` on the table `customer_student_relationships` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "DiscountStackingPolicy" AS ENUM ('EXCLUSIVE', 'STACKABLE');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "EntitlementStatus" ADD VALUE 'PAUSED';
ALTER TYPE "EntitlementStatus" ADD VALUE 'CANCELLED';

-- AlterTable
ALTER TABLE "credit_ledger_entries" ADD COLUMN     "payloadHash" VARCHAR(64);

-- AlterTable
ALTER TABLE "discounts" ADD COLUMN     "eligibleCustomerIds" TEXT[],
ADD COLUMN     "eligibleLocationIds" TEXT[],
ADD COLUMN     "eligibleOfferingIds" TEXT[],
ADD COLUMN     "maxUsesPerCustomer" INTEGER,
ADD COLUMN     "stackingPolicy" "DiscountStackingPolicy" NOT NULL DEFAULT 'EXCLUSIVE',
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

