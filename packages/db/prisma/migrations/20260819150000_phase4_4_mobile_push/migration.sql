-- CreateEnum
CREATE TYPE "MobilePlatform" AS ENUM ('IOS', 'ANDROID', 'WEB');

-- CreateEnum
CREATE TYPE "MobileInstallationStatus" AS ENUM ('ACTIVE', 'REVOKED');

-- CreateEnum
CREATE TYPE "MobilePushSubscriptionStatus" AS ENUM ('ACTIVE', 'INACTIVE', 'REVOKED');

-- AlterTable
ALTER TABLE "notification_deliveries" ADD COLUMN IF NOT EXISTS "leaseExpiresAt" TIMESTAMP(3);
ALTER TABLE "notification_deliveries" ADD COLUMN IF NOT EXISTS "leaseWorkerId" VARCHAR(100);

-- CreateTable
CREATE TABLE "mobile_installations" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "platform" "MobilePlatform" NOT NULL,
    "appVersion" VARCHAR(50) NOT NULL,
    "deviceModel" VARCHAR(100),
    "osVersion" VARCHAR(50),
    "status" "MobileInstallationStatus" NOT NULL DEFAULT 'ACTIVE',
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mobile_installations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mobile_push_subscriptions" (
    "id" TEXT NOT NULL,
    "installationId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "provider" "NotificationProvider" NOT NULL DEFAULT 'EXPO_PUSH',
    "providerToken" TEXT NOT NULL,
    "tokenFingerprint" VARCHAR(64) NOT NULL,
    "status" "MobilePushSubscriptionStatus" NOT NULL DEFAULT 'ACTIVE',
    "failureCount" INTEGER NOT NULL DEFAULT 0,
    "lastValidatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "mobile_push_subscriptions_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "mobile_installations" ADD CONSTRAINT "mobile_installations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mobile_push_subscriptions" ADD CONSTRAINT "mobile_push_subscriptions_installationId_fkey" FOREIGN KEY ("installationId") REFERENCES "mobile_installations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "mobile_installations_userId_idx" ON "mobile_installations"("userId");
CREATE INDEX "mobile_installations_userId_status_idx" ON "mobile_installations"("userId", "status");

-- CreateIndex
CREATE INDEX "mobile_push_subscriptions_organizationId_status_idx" ON "mobile_push_subscriptions"("organizationId", "status");
CREATE INDEX "mobile_push_subscriptions_installationId_idx" ON "mobile_push_subscriptions"("installationId");
CREATE INDEX "mobile_push_subscriptions_provider_tokenFingerprint_idx" ON "mobile_push_subscriptions"("provider", "tokenFingerprint");

-- PostgreSQL Partial Unique Index: provider token has at most ONE active owner/installation
CREATE UNIQUE INDEX "mobile_push_subscriptions_provider_tokenFingerprint_active_key" ON "mobile_push_subscriptions"("provider", "tokenFingerprint") WHERE "status" = 'ACTIVE';
