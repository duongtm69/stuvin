-- CreateEnum
CREATE TYPE "PortalAccessRole" AS ENUM ('SELF', 'GUARDIAN', 'PAYER');

-- CreateEnum
CREATE TYPE "PortalAccessStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REVOKED');

-- CreateEnum
CREATE TYPE "CheckoutSessionType" AS ENUM ('CLASS_ENROLLMENT', 'APPOINTMENT', 'MEMBERSHIP_OR_PACK');

-- CreateEnum
CREATE TYPE "CheckoutSessionStatus" AS ENUM ('PENDING', 'HELD', 'COMPLETED', 'EXPIRED', 'CANCELLED', 'FAILED');

-- CreateTable
CREATE TABLE "customer_portal_accesses" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "customerProfileId" TEXT NOT NULL,
    "accessRole" "PortalAccessRole" NOT NULL DEFAULT 'SELF',
    "status" "PortalAccessStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "customer_portal_accesses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "online_checkout_sessions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "customerProfileId" TEXT NOT NULL,
    "studentId" TEXT,
    "sessionType" "CheckoutSessionType" NOT NULL,
    "status" "CheckoutSessionStatus" NOT NULL DEFAULT 'PENDING',
    "offeringId" TEXT,
    "offeringPriceId" TEXT,
    "classScheduleId" TEXT,
    "appointmentId" TEXT,
    "entitlementId" TEXT,
    "invoiceId" TEXT,
    "itemSnapshot" JSONB NOT NULL,
    "totalAmount" DECIMAL(19,4) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'VND',
    "holdExpiresAt" TIMESTAMP(3),
    "idempotencyKey" VARCHAR(255),
    "payloadHash" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),

    CONSTRAINT "online_checkout_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "customer_portal_accesses_organizationId_idx" ON "customer_portal_accesses"("organizationId");

-- CreateIndex
CREATE INDEX "customer_portal_accesses_userId_idx" ON "customer_portal_accesses"("userId");

-- CreateIndex
CREATE INDEX "customer_portal_accesses_customerProfileId_idx" ON "customer_portal_accesses"("customerProfileId");

-- CreateIndex
CREATE UNIQUE INDEX "customer_portal_accesses_organizationId_userId_customerProfileId_key" ON "customer_portal_accesses"("organizationId", "userId", "customerProfileId");

-- CreateIndex
CREATE INDEX "online_checkout_sessions_organizationId_idx" ON "online_checkout_sessions"("organizationId");

-- CreateIndex
CREATE INDEX "online_checkout_sessions_userId_idx" ON "online_checkout_sessions"("userId");

-- CreateIndex
CREATE INDEX "online_checkout_sessions_customerProfileId_idx" ON "online_checkout_sessions"("customerProfileId");

-- CreateIndex
CREATE INDEX "online_checkout_sessions_organizationId_status_idx" ON "online_checkout_sessions"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "online_checkout_sessions_idempotencyKey_key" ON "online_checkout_sessions"("idempotencyKey");

-- AddForeignKey
ALTER TABLE "customer_portal_accesses" ADD CONSTRAINT "customer_portal_accesses_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_portal_accesses" ADD CONSTRAINT "customer_portal_accesses_customerProfileId_organizationId_fkey" FOREIGN KEY ("customerProfileId", "organizationId") REFERENCES "customer_profiles"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;
