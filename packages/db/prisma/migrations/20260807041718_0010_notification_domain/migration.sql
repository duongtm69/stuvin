-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('IN_APP', 'EMAIL', 'ZALO');

-- CreateEnum
CREATE TYPE "NotificationDeliveryStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'SKIPPED');

-- CreateEnum
CREATE TYPE "NotificationProvider" AS ENUM ('INTERNAL', 'RESEND', 'CONSOLE', 'ZALO_ZNS');

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "recipientUserId" TEXT,
    "recipientStudentId" TEXT,
    "type" VARCHAR(100) NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "body" VARCHAR(2000) NOT NULL,
    "data" JSONB,
    "sourceEventId" TEXT,
    "sourceEventType" VARCHAR(100),
    "readAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_deliveries" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "notificationId" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "destination" VARCHAR(255) NOT NULL,
    "status" "NotificationDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "provider" "NotificationProvider" NOT NULL DEFAULT 'INTERNAL',
    "providerMessageId" VARCHAR(255),
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "lastError" VARCHAR(2000),
    "scheduledAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "idempotencyKey" VARCHAR(255) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_templates" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "locale" VARCHAR(10) NOT NULL DEFAULT 'vi',
    "subject" VARCHAR(200),
    "templateBody" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "notification_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_notification_preferences" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "notificationType" VARCHAR(100) NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "notifications_organizationId_idx" ON "notifications"("organizationId");

-- CreateIndex
CREATE INDEX "notifications_organizationId_recipientUserId_readAt_idx" ON "notifications"("organizationId", "recipientUserId", "readAt");

-- CreateIndex
CREATE INDEX "notifications_organizationId_recipientStudentId_idx" ON "notifications"("organizationId", "recipientStudentId");

-- CreateIndex
CREATE INDEX "notification_deliveries_organizationId_idx" ON "notification_deliveries"("organizationId");

-- CreateIndex
CREATE INDEX "notification_deliveries_organizationId_status_idx" ON "notification_deliveries"("organizationId", "status");

-- CreateIndex
CREATE INDEX "notification_deliveries_notificationId_idx" ON "notification_deliveries"("notificationId");

-- CreateIndex
CREATE UNIQUE INDEX "notification_deliveries_organizationId_idempotencyKey_key" ON "notification_deliveries"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "notification_templates_organizationId_key_idx" ON "notification_templates"("organizationId", "key");

-- CreateIndex
CREATE UNIQUE INDEX "notification_templates_organizationId_key_channel_locale_key" ON "notification_templates"("organizationId", "key", "channel", "locale");

-- CreateIndex
CREATE INDEX "user_notification_preferences_organizationId_userId_idx" ON "user_notification_preferences"("organizationId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "user_notification_preferences_organizationId_userId_notific_key" ON "user_notification_preferences"("organizationId", "userId", "notificationType", "channel");

-- AddForeignKey
ALTER TABLE "notification_deliveries" ADD CONSTRAINT "notification_deliveries_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "notifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;
