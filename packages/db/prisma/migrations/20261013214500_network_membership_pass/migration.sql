-- AlterTable
ALTER TABLE "offerings" ADD COLUMN IF NOT EXISTS "isAllLocations" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "offerings" ADD COLUMN IF NOT EXISTS "isNetworkPass" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "offerings" ADD COLUMN IF NOT EXISTS "networkId" TEXT;

-- CreateTable
CREATE TABLE IF NOT EXISTS "network_membership_networks" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "ownerOrgId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "network_membership_networks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "network_studio_members" (
    "id" TEXT NOT NULL,
    "networkId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "joinedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "network_studio_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "network_membership_passes" (
    "id" TEXT NOT NULL,
    "networkId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(19,4) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'VND',
    "validDays" INTEGER NOT NULL DEFAULT 30,
    "credits" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "network_membership_passes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "customer_network_pass_holders" (
    "id" TEXT NOT NULL,
    "passId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "validFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validUntil" TIMESTAMP(3) NOT NULL,
    "usedCredits" INTEGER NOT NULL DEFAULT 0,
    "totalCredits" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_network_pass_holders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "network_studio_members_networkId_organizationId_key" ON "network_studio_members"("networkId", "organizationId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "network_studio_members_organizationId_idx" ON "network_studio_members"("organizationId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "customer_network_pass_holders_customerId_idx" ON "customer_network_pass_holders"("customerId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "customer_network_pass_holders_passId_idx" ON "customer_network_pass_holders"("passId");

-- AddForeignKey
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'network_studio_members_networkId_fkey') THEN
        ALTER TABLE "network_studio_members" ADD CONSTRAINT "network_studio_members_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "network_membership_networks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'network_membership_passes_networkId_fkey') THEN
        ALTER TABLE "network_membership_passes" ADD CONSTRAINT "network_membership_passes_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "network_membership_networks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customer_network_pass_holders_passId_fkey') THEN
        ALTER TABLE "customer_network_pass_holders" ADD CONSTRAINT "customer_network_pass_holders_passId_fkey" FOREIGN KEY ("passId") REFERENCES "network_membership_passes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'customer_network_pass_holders_customerId_fkey') THEN
        ALTER TABLE "customer_network_pass_holders" ADD CONSTRAINT "customer_network_pass_holders_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
