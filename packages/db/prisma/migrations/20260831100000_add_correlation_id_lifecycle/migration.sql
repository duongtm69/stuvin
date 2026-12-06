-- AlterTable
ALTER TABLE "platform_subscription_lifecycle_events" ADD COLUMN IF NOT EXISTS "correlationId" TEXT;
