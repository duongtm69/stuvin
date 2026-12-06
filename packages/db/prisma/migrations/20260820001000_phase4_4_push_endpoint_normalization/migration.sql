-- CreateEnum
CREATE TYPE "MobilePushEndpointStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- Drop old subscriptions table to migrate cleanly
DROP TABLE IF EXISTS "mobile_push_subscriptions" CASCADE;
DROP TABLE IF EXISTS "mobile_push_endpoints" CASCADE;

-- CreateTable mobile_push_endpoints
CREATE TABLE "mobile_push_endpoints" (
    "id" TEXT NOT NULL,
    "installationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "provider" "NotificationProvider" NOT NULL DEFAULT 'EXPO_PUSH',
    "encryptedProviderToken" TEXT NOT NULL,
    "tokenFingerprint" VARCHAR(64) NOT NULL,
    "status" "MobilePushEndpointStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastValidatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mobile_push_endpoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable mobile_push_subscriptions
CREATE TABLE "mobile_push_subscriptions" (
    "id" TEXT NOT NULL,
    "endpointId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "status" "MobilePushSubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "notificationPreferences" JSONB,
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "lastFailureAt" TIMESTAMP(3),
    "lastFailureReason" TEXT,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mobile_push_subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateIndexes
CREATE INDEX "mobile_push_endpoints_userId_idx" ON "mobile_push_endpoints"("userId");
CREATE INDEX "mobile_push_endpoints_installationId_idx" ON "mobile_push_endpoints"("installationId");
CREATE INDEX "mobile_push_endpoints_provider_tokenFingerprint_idx" ON "mobile_push_endpoints"("provider", "tokenFingerprint");

-- Partial Unique Index on mobile_push_endpoints for ACTIVE status
CREATE UNIQUE INDEX "mobile_push_endpoints_provider_tokenFingerprint_active_key" 
ON "mobile_push_endpoints"("provider", "tokenFingerprint") 
WHERE status = 'ACTIVE';

CREATE INDEX "mobile_push_subscriptions_organizationId_status_idx" ON "mobile_push_subscriptions"("organizationId", "status");
CREATE INDEX "mobile_push_subscriptions_endpointId_idx" ON "mobile_push_subscriptions"("endpointId");

-- Partial Unique Index on mobile_push_subscriptions for ACTIVE status
CREATE UNIQUE INDEX "mobile_push_subscriptions_endpointId_organizationId_active_key" 
ON "mobile_push_subscriptions"("endpointId", "organizationId") 
WHERE status = 'ACTIVE';

-- AddForeignKeys
ALTER TABLE "mobile_push_endpoints" ADD CONSTRAINT "mobile_push_endpoints_installationId_fkey" FOREIGN KEY ("installationId") REFERENCES "mobile_installations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "mobile_push_endpoints" ADD CONSTRAINT "mobile_push_endpoints_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "mobile_push_subscriptions" ADD CONSTRAINT "mobile_push_subscriptions_endpointId_fkey" FOREIGN KEY ("endpointId") REFERENCES "mobile_push_endpoints"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "mobile_push_subscriptions" ADD CONSTRAINT "mobile_push_subscriptions_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
