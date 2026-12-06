BEGIN;
CREATE TYPE "EmailDispatchScope" AS ENUM ('TENANT','ACCOUNT');
CREATE TYPE "EmailDispatchState" AS ENUM ('PENDING','PROCESSING','SENT','DELIVERED','REJECTED','UNKNOWN','EXPIRED','CANCELLED','BOUNCED');
CREATE TABLE "email_dispatches" (
  "id" TEXT PRIMARY KEY,
  "scope" "EmailDispatchScope" NOT NULL,
  "scopeKey" TEXT NOT NULL,
  "organizationId" TEXT REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "userId" TEXT REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "commandKey" VARCHAR(200) NOT NULL,
  "purpose" VARCHAR(80) NOT NULL,
  "provider" TEXT NOT NULL DEFAULT 'RESEND',
  "payloadHash" VARCHAR(64) NOT NULL,
  "payloadCiphertext" TEXT,
  "payloadKeyId" VARCHAR(64) NOT NULL,
  "payloadExpiresAt" TIMESTAMP(3) NOT NULL,
  "state" "EmailDispatchState" NOT NULL DEFAULT 'PENDING',
  "providerMessageId" VARCHAR(256),
  "leaseToken" TEXT,
  "leaseExpiresAt" TIMESTAMP(3),
  "firstAttemptAt" TIMESTAMP(3),
  "replayUntil" TIMESTAMP(3),
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "errorCode" VARCHAR(80),
  "acceptedAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "email_dispatch_scope_xor" CHECK (
    ("scope"='TENANT' AND "organizationId" IS NOT NULL AND "userId" IS NULL AND "scopeKey"='tenant:'||"organizationId") OR
    ("scope"='ACCOUNT' AND "userId" IS NOT NULL AND "organizationId" IS NULL AND "scopeKey"='account:'||"userId")
  ),
  CONSTRAINT "email_dispatch_provider" CHECK ("provider"='RESEND'),
  CONSTRAINT "email_dispatch_attempt_nonnegative" CHECK ("attemptCount">=0),
  CONSTRAINT "email_dispatch_sent_evidence" CHECK ("state" NOT IN ('SENT','DELIVERED','BOUNCED') OR ("providerMessageId" IS NOT NULL AND "acceptedAt" IS NOT NULL)),
  CONSTRAINT "email_dispatch_delivered_evidence" CHECK ("state"<>'DELIVERED' OR "deliveredAt" IS NOT NULL)
);
CREATE UNIQUE INDEX "email_dispatches_scopeKey_commandKey_key" ON "email_dispatches"("scopeKey","commandKey");
CREATE UNIQUE INDEX "email_dispatches_provider_providerMessageId_key" ON "email_dispatches"("provider","providerMessageId");
CREATE INDEX "email_dispatches_organizationId_createdAt_idx" ON "email_dispatches"("organizationId","createdAt");
CREATE INDEX "email_dispatches_userId_createdAt_idx" ON "email_dispatches"("userId","createdAt");
CREATE INDEX "email_dispatches_state_leaseExpiresAt_idx" ON "email_dispatches"("state","leaseExpiresAt");
CREATE INDEX "email_dispatches_payloadExpiresAt_idx" ON "email_dispatches"("payloadExpiresAt");
CREATE TABLE "email_dispatch_attempts" (
  "id" TEXT PRIMARY KEY,
  "dispatchId" TEXT NOT NULL REFERENCES "email_dispatches"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "number" INTEGER NOT NULL CHECK ("number">0),
  "leaseToken" TEXT NOT NULL,
  "state" "EmailDispatchState" NOT NULL DEFAULT 'PROCESSING',
  "providerMessageId" VARCHAR(256),
  "errorCode" VARCHAR(80),
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3)
);
CREATE UNIQUE INDEX "email_dispatch_attempts_leaseToken_key" ON "email_dispatch_attempts"("leaseToken");
CREATE UNIQUE INDEX "email_dispatch_attempts_dispatchId_number_key" ON "email_dispatch_attempts"("dispatchId","number");

ALTER TABLE "email_dispatches" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "email_dispatches" FORCE ROW LEVEL SECURITY;
CREATE POLICY email_dispatch_owner ON "email_dispatches" FOR ALL TO stuvin_app
USING (
  ("scope"='TENANT' AND "organizationId"=NULLIF(current_setting('app.current_organization_id',true),'')) OR
  ("scope"='ACCOUNT' AND "userId"=NULLIF(current_setting('app.current_user_id',true),''))
) WITH CHECK (
  ("scope"='TENANT' AND "organizationId"=NULLIF(current_setting('app.current_organization_id',true),'')) OR
  ("scope"='ACCOUNT' AND "userId"=NULLIF(current_setting('app.current_user_id',true),''))
);
ALTER TABLE "email_dispatch_attempts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "email_dispatch_attempts" FORCE ROW LEVEL SECURITY;
CREATE POLICY email_attempt_owner ON "email_dispatch_attempts" FOR ALL TO stuvin_app
USING (EXISTS(SELECT 1 FROM "email_dispatches" d WHERE d.id="dispatchId"))
WITH CHECK (EXISTS(SELECT 1 FROM "email_dispatches" d WHERE d.id="dispatchId"));
GRANT SELECT,INSERT,UPDATE,DELETE ON "email_dispatches","email_dispatch_attempts" TO stuvin_app,stuvin_platform_admin;
COMMIT;
