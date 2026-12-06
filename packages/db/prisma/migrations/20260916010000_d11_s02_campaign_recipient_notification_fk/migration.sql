-- AlterTable: add notificationId to campaign_recipients
ALTER TABLE "campaign_recipients" ADD COLUMN IF NOT EXISTS "notificationId" TEXT;

-- AddForeignKey: campaign_recipients -> notifications
ALTER TABLE "campaign_recipients" DROP CONSTRAINT IF EXISTS "campaign_recipients_notificationId_fkey";
ALTER TABLE "campaign_recipients" ADD CONSTRAINT "campaign_recipients_notificationId_fkey" FOREIGN KEY ("notificationId") REFERENCES "notifications"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX IF NOT EXISTS "campaign_recipients_notificationId_idx" ON "campaign_recipients"("notificationId");
