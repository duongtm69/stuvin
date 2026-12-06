CREATE TABLE "member_provider_webhook_events" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "organizationId" TEXT,
  "providerAccountId" VARCHAR(255) NOT NULL,
  "providerEventId" VARCHAR(255) NOT NULL,
  "eventType" VARCHAR(120) NOT NULL,
  "apiVersion" VARCHAR(80),
  "livemode" BOOLEAN NOT NULL,
  "providerCreatedAt" TIMESTAMP(3) NOT NULL,
  "providerObjectId" VARCHAR(255) NOT NULL,
  "externalSubscriptionId" VARCHAR(255),
  "paymentIntentId" VARCHAR(255),
  "payloadHash" VARCHAR(64) NOT NULL,
  "processingStatus" VARCHAR(30) NOT NULL DEFAULT 'WAITING_MAPPING',
  "outcome" VARCHAR(100),
  "lastErrorCode" VARCHAR(100),
  "processedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "member_provider_webhook_events_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "member_provider_webhook_status_check" CHECK ("processingStatus" IN ('WAITING_MAPPING','RECEIVED','PROCESSED','IGNORED','RETRY','DEAD_LETTER')),
  CONSTRAINT "member_provider_webhook_tenant_check" CHECK ("processingStatus" IN ('WAITING_MAPPING','IGNORED','DEAD_LETTER') OR "organizationId" IS NOT NULL)
);
CREATE UNIQUE INDEX "member_provider_webhook_events_providerAccountId_providerEventId_key" ON "member_provider_webhook_events"("providerAccountId", "providerEventId");
CREATE INDEX "member_provider_webhook_events_processingStatus_createdAt_idx" ON "member_provider_webhook_events"("processingStatus", "createdAt");
CREATE INDEX "member_provider_webhook_events_organizationId_createdAt_idx" ON "member_provider_webhook_events"("organizationId", "createdAt");
ALTER TABLE "member_provider_webhook_events" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "member_provider_webhook_events" FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation_member_provider_webhook_events ON "member_provider_webhook_events" FOR ALL TO stuvin_app
  USING ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''))
  WITH CHECK ("organizationId" = NULLIF(current_setting('app.current_organization_id', true), ''));
GRANT SELECT, INSERT, UPDATE, DELETE ON "member_provider_webhook_events" TO stuvin_app, stuvin_platform_admin;
