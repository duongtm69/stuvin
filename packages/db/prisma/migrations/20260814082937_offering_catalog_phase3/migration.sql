/*
  Warnings:

  - A unique constraint covering the columns `[organizationId,customerId,studentId]` on the table `customer_student_relationships` will be added. If there are existing duplicate values, this will fail.

*/
-- CreateEnum
CREATE TYPE "OfferingStatus" AS ENUM ('ACTIVE', 'ARCHIVED', 'DRAFT');

-- AlterTable
ALTER TABLE "class_schedules" ADD COLUMN     "offeringId" TEXT,
ADD COLUMN     "offeringPriceId" TEXT;

-- CreateTable
CREATE TABLE "offerings" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "OfferingStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "offerings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offering_prices" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "amount" DECIMAL(19,4) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'VND',
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "offering_prices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "offering_location_availabilities" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "offeringId" TEXT NOT NULL,
    "locationId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "offering_location_availabilities_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "offerings_organizationId_idx" ON "offerings"("organizationId");

-- CreateIndex
CREATE INDEX "offerings_organizationId_status_idx" ON "offerings"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "offerings_organizationId_name_key" ON "offerings"("organizationId", "name");

-- CreateIndex
CREATE INDEX "offering_prices_organizationId_idx" ON "offering_prices"("organizationId");

-- CreateIndex
CREATE INDEX "offering_prices_offeringId_idx" ON "offering_prices"("offeringId");

-- CreateIndex
CREATE INDEX "offering_location_availabilities_organizationId_idx" ON "offering_location_availabilities"("organizationId");

-- CreateIndex
CREATE INDEX "offering_location_availabilities_offeringId_idx" ON "offering_location_availabilities"("offeringId");

-- CreateIndex
CREATE UNIQUE INDEX "offering_location_availabilities_organizationId_offeringId__key" ON "offering_location_availabilities"("organizationId", "offeringId", "locationId");


-- AddForeignKey
ALTER TABLE "offering_prices" ADD CONSTRAINT "offering_prices_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "offerings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "offering_location_availabilities" ADD CONSTRAINT "offering_location_availabilities_offeringId_fkey" FOREIGN KEY ("offeringId") REFERENCES "offerings"("id") ON DELETE CASCADE ON UPDATE CASCADE;
