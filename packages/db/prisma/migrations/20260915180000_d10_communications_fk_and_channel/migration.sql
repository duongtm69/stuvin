-- AlterEnum NotificationChannel
ALTER TYPE "NotificationChannel" ADD VALUE IF NOT EXISTS 'WEBHOOK';
ALTER TYPE "NotificationChannel" ADD VALUE IF NOT EXISTS 'SMS';

-- Ensure platform system organization exists for platform email logs
INSERT INTO "organizations" ("id", "name", "slug", "country", "timezone", "currency", "locale", "updatedAt")
VALUES ('system', 'STUVIN Platform', 'system-platform', 'VN', 'Asia/Ho_Chi_Minh', 'VND', 'vi-VN', NOW())
ON CONFLICT ("id") DO NOTHING;

-- Cleanup synthetic test artifacts from ephemeral test runs (Section 32)
DELETE FROM "notification_deliveries" WHERE "organizationId" NOT IN (SELECT id FROM "organizations");
DELETE FROM "notifications" WHERE "organizationId" NOT IN (SELECT id FROM "organizations");
DELETE FROM "email_delivery_logs" WHERE "organizationId" NOT IN (SELECT id FROM "organizations");

-- AddForeignKey: notifications -> organizations
ALTER TABLE "notifications" DROP CONSTRAINT IF EXISTS "notifications_organizationId_fkey";
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey: email_delivery_logs -> organizations
ALTER TABLE "email_delivery_logs" DROP CONSTRAINT IF EXISTS "email_delivery_logs_organizationId_fkey";
ALTER TABLE "email_delivery_logs" ADD CONSTRAINT "email_delivery_logs_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
