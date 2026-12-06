-- AlterEnum EmailDeliveryStatus
ALTER TYPE "EmailDeliveryStatus" ADD VALUE IF NOT EXISTS 'UNKNOWN_RECONCILIATION_REQUIRED';

-- AlterTable email_delivery_logs: add idempotencyKey & unique constraint
ALTER TABLE "email_delivery_logs" ADD COLUMN IF NOT EXISTS "idempotencyKey" VARCHAR(255);
CREATE UNIQUE INDEX IF NOT EXISTS "email_delivery_logs_organizationId_idempotencyKey_key" ON "email_delivery_logs"("organizationId", "idempotencyKey");

-- CreateTable notification_provider_attempts
CREATE TABLE IF NOT EXISTS "notification_provider_attempts" (
  "id" TEXT NOT NULL,
  "organizationId" TEXT NOT NULL,
  "deliveryId" TEXT,
  "emailDeliveryLogId" TEXT,
  "attemptNumber" INTEGER NOT NULL DEFAULT 1,
  "provider" "NotificationProvider" NOT NULL,
  "status" "NotificationDeliveryStatus" NOT NULL,
  "providerMessageId" VARCHAR(255),
  "error" TEXT,
  "durationMs" INTEGER,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "notification_provider_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "notification_provider_attempts_organizationId_idx" ON "notification_provider_attempts"("organizationId");
CREATE INDEX IF NOT EXISTS "notification_provider_attempts_deliveryId_idx" ON "notification_provider_attempts"("deliveryId");
CREATE INDEX IF NOT EXISTS "notification_provider_attempts_emailDeliveryLogId_idx" ON "notification_provider_attempts"("emailDeliveryLogId");

-- AddForeignKey
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'notification_provider_attempts_deliveryId_fkey'
  ) THEN
    ALTER TABLE "notification_provider_attempts" ADD CONSTRAINT "notification_provider_attempts_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "notification_deliveries"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'notification_provider_attempts_emailDeliveryLogId_fkey'
  ) THEN
    ALTER TABLE "notification_provider_attempts" ADD CONSTRAINT "notification_provider_attempts_emailDeliveryLogId_fkey" FOREIGN KEY ("emailDeliveryLogId") REFERENCES "email_delivery_logs"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;
