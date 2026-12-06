-- CreateEnum if not exists
DO $$ BEGIN
    CREATE TYPE "MembershipFreezeStatus" AS ENUM ('PENDING', 'ACTIVE', 'COMPLETED', 'CANCELLED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "membership_freezes" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "membershipId" TEXT NOT NULL,
    "startDate" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "resumedAt" TIMESTAMP(3),
    "status" "MembershipFreezeStatus" NOT NULL DEFAULT 'ACTIVE',
    "freezeFee" DECIMAL(19,4),
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "membership_freezes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "membership_freezes_organizationId_idx" ON "membership_freezes"("organizationId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "membership_freezes_organizationId_membershipId_idx" ON "membership_freezes"("organizationId", "membershipId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "membership_freezes_organizationId_status_idx" ON "membership_freezes"("organizationId", "status");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "membership_freezes" ADD CONSTRAINT "membership_freezes_membershipId_fkey" FOREIGN KEY ("membershipId") REFERENCES "entitlements"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;
