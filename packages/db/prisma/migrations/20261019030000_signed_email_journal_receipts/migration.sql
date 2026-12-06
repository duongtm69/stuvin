ALTER TYPE "EmailDispatchState" ADD VALUE IF NOT EXISTS 'FAILED';
ALTER TYPE "EmailDispatchState" ADD VALUE IF NOT EXISTS 'COMPLAINED';
BEGIN;
ALTER TABLE email_dispatches
  ADD COLUMN "protocolVersion" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "deliveryKey" VARCHAR(80),
  ADD COLUMN "recipientHash" VARCHAR(64),
  ADD COLUMN "deliveryEventAt" TIMESTAMP(3),
  ADD COLUMN "deliveryConflict" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE email_dispatches ADD CONSTRAINT email_dispatch_protocol CHECK (
  "protocolVersion"=1 OR ("protocolVersion"=2 AND "deliveryKey" IS NOT NULL AND "deliveryKey" ~ '^email-[a-f0-9]{64}$' AND "recipientHash" IS NOT NULL AND "recipientHash" ~ '^[a-f0-9]{64}$')
);
ALTER TABLE email_dispatches DROP CONSTRAINT email_dispatch_sent_evidence;
ALTER TABLE email_dispatches ADD CONSTRAINT email_dispatch_sent_evidence CHECK (
  state::text NOT IN ('SENT','DELIVERED','BOUNCED','FAILED','COMPLAINED') OR ("providerMessageId" IS NOT NULL AND "acceptedAt" IS NOT NULL)
);
CREATE UNIQUE INDEX "email_dispatches_deliveryKey_key" ON email_dispatches("deliveryKey");
CREATE TABLE email_dispatch_provider_receipts (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL DEFAULT 'RESEND' CHECK (provider='RESEND'),
  "eventId" VARCHAR(255) NOT NULL,
  "eventType" VARCHAR(80) NOT NULL,
  "bodyHash" VARCHAR(64) NOT NULL CHECK ("bodyHash" ~ '^[a-f0-9]{64}$'),
  "providerMessageId" VARCHAR(256) NOT NULL,
  "deliveryKey" VARCHAR(80),
  "recipientHash" VARCHAR(64) NOT NULL CHECK ("recipientHash" ~ '^[a-f0-9]{64}$'),
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "emailCreatedAt" TIMESTAMP(3) NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "processedAt" TIMESTAMP(3),
  status VARCHAR(16) NOT NULL DEFAULT 'RECEIVED' CHECK (status IN ('RECEIVED','APPLIED','IGNORED','CONFLICT')),
  "errorCode" VARCHAR(80),
  "dispatchId" TEXT REFERENCES email_dispatches(id) ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "email_dispatch_provider_receipts_provider_eventId_key" ON email_dispatch_provider_receipts(provider,"eventId");
CREATE INDEX "email_dispatch_provider_receipts_status_updatedAt_idx" ON email_dispatch_provider_receipts(status,"updatedAt");
CREATE INDEX "email_dispatch_provider_receipts_dispatchId_occurredAt_idx" ON email_dispatch_provider_receipts("dispatchId","occurredAt");
ALTER TABLE email_dispatch_provider_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_dispatch_provider_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY email_receipt_owner ON email_dispatch_provider_receipts FOR ALL TO stuvin_app
USING (EXISTS(SELECT 1 FROM email_dispatches d WHERE d.id="dispatchId"))
WITH CHECK (EXISTS(SELECT 1 FROM email_dispatches d WHERE d.id="dispatchId"));
GRANT SELECT ON email_dispatch_provider_receipts TO stuvin_app;
GRANT UPDATE(status,"errorCode","processedAt","updatedAt") ON email_dispatch_provider_receipts TO stuvin_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON email_dispatch_provider_receipts TO stuvin_platform_admin;
COMMIT;
