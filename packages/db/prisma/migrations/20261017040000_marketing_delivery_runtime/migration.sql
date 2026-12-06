ALTER TYPE "CampaignStatus" ADD VALUE IF NOT EXISTS 'NEEDS_RECONCILIATION';
ALTER TYPE "RecipientDeliveryStatus" ADD VALUE IF NOT EXISTS 'PROCESSING';
ALTER TYPE "RecipientDeliveryStatus" ADD VALUE IF NOT EXISTS 'UNKNOWN_RECONCILIATION_REQUIRED';
ALTER TYPE "DeliveryAttemptStatus" ADD VALUE IF NOT EXISTS 'PROCESSING';
ALTER TYPE "DeliveryAttemptStatus" ADD VALUE IF NOT EXISTS 'UNKNOWN';
ALTER TABLE marketing_campaigns ADD COLUMN "unknownCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE campaign_recipients
  ADD COLUMN "deliveryKey" TEXT,
  ADD COLUMN "lockedBy" TEXT,
  ADD COLUMN "lockedUntil" TIMESTAMP(3),
  ADD COLUMN "sendStartedAt" TIMESTAMP(3),
  ADD COLUMN "attemptCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lastError" TEXT,
  ADD COLUMN "deliveryStatus" TEXT,
  ADD COLUMN "deliveryEventAt" TIMESTAMP(3);
CREATE UNIQUE INDEX campaign_recipients_delivery_key_key ON campaign_recipients ("deliveryKey");
CREATE INDEX campaign_recipients_recovery_idx ON campaign_recipients ("organizationId",status,"lockedUntil");
CREATE UNIQUE INDEX campaign_delivery_attempts_number_key ON campaign_delivery_attempts ("campaignRecipientId","attemptNumber");
UPDATE campaign_recipients r SET "attemptCount" = a.n FROM
  (SELECT "campaignRecipientId", max("attemptNumber") n FROM campaign_delivery_attempts GROUP BY "campaignRecipientId") a
  WHERE r.id = a."campaignRecipientId";
CREATE TABLE marketing_delivery_webhook_events (
  id TEXT PRIMARY KEY, "organizationId" TEXT NOT NULL,
  provider TEXT NOT NULL, "providerEventId" TEXT NOT NULL, "providerMessageId" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL, "eventType" TEXT NOT NULL, "occurredAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX marketing_delivery_webhook_identity_key ON marketing_delivery_webhook_events ("organizationId",provider,"providerEventId");
CREATE INDEX marketing_delivery_webhook_message_idx ON marketing_delivery_webhook_events ("organizationId","providerMessageId");
ALTER TABLE marketing_delivery_webhook_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE marketing_delivery_webhook_events FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON marketing_delivery_webhook_events
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id',true),''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id',true),''));
GRANT SELECT,INSERT,UPDATE,DELETE ON marketing_delivery_webhook_events TO stuvin_app,stuvin_platform_admin;
