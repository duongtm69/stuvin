BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
ALTER TABLE email_dispatches ADD COLUMN "deliveryConfirmedAt" TIMESTAMP(3);
ALTER TABLE email_dispatches DROP CONSTRAINT email_dispatch_delivered_evidence;
ALTER TABLE email_dispatches ADD CONSTRAINT email_dispatch_delivered_evidence CHECK (
  state<>'DELIVERED' OR "deliveredAt" IS NOT NULL OR "deliveryConfirmedAt" IS NOT NULL
);
CREATE UNIQUE INDEX "email_dispatches_id_scopeKey_key" ON email_dispatches(id,"scopeKey");
CREATE TABLE email_dispatch_verifications (
  id TEXT PRIMARY KEY,
  "dispatchId" TEXT NOT NULL,
  "scopeKey" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "snapshotHash" VARCHAR(64) NOT NULL CHECK ("snapshotHash" ~ '^[a-f0-9]{64}$'),
  outcome VARCHAR(16) NOT NULL DEFAULT 'PENDING' CHECK (outcome IN ('PENDING','VERIFIED','CONFLICT','UNAVAILABLE')),
  "errorCode" VARCHAR(80),
  "providerMessageId" VARCHAR(256),
  "providerCreatedAt" TIMESTAMP(3),
  "lastEvent" VARCHAR(40),
  "proposedState" "EmailDispatchState",
  evidence JSONB NOT NULL DEFAULT '{}',
  "checkedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL DEFAULT (CURRENT_TIMESTAMP + interval '5 minutes'),
  "appliedAt" TIMESTAMP(3),
  "appliedBy" TEXT,
  "previousState" "EmailDispatchState",
  "resultState" "EmailDispatchState",
  CONSTRAINT email_verification_owner_fkey FOREIGN KEY ("dispatchId","scopeKey") REFERENCES email_dispatches(id,"scopeKey") ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT email_verification_proof CHECK (outcome<>'VERIFIED' OR (
    "checkedAt" IS NOT NULL AND "providerMessageId" IS NOT NULL AND "providerCreatedAt" IS NOT NULL
    AND "proposedState" IS NOT NULL AND "proposedState" IN ('SENT','DELIVERED','FAILED','BOUNCED','COMPLAINED')
  )),
  CONSTRAINT email_verification_applied CHECK (("appliedAt" IS NULL AND "appliedBy" IS NULL AND "previousState" IS NULL AND "resultState" IS NULL) OR
    ("appliedAt" IS NOT NULL AND "appliedBy" IS NOT NULL AND "previousState" IS NOT NULL AND "resultState" IS NOT NULL AND outcome='VERIFIED'))
);
CREATE INDEX "email_dispatch_verifications_dispatchId_createdAt_idx" ON email_dispatch_verifications("dispatchId","createdAt");
CREATE INDEX "email_dispatch_verifications_scopeKey_actorId_createdAt_idx" ON email_dispatch_verifications("scopeKey","actorId","createdAt");
ALTER TABLE email_dispatch_verifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE email_dispatch_verifications FORCE ROW LEVEL SECURITY;
CREATE POLICY email_verification_owner ON email_dispatch_verifications FOR ALL TO stuvin_app
USING (EXISTS(SELECT 1 FROM email_dispatches d WHERE d.id="dispatchId" AND d."scopeKey"=email_dispatch_verifications."scopeKey"))
WITH CHECK (EXISTS(SELECT 1 FROM email_dispatches d WHERE d.id="dispatchId" AND d."scopeKey"=email_dispatch_verifications."scopeKey"));
REVOKE ALL PRIVILEGES ON email_dispatch_verifications FROM PUBLIC,stuvin_app;
GRANT SELECT ON email_dispatch_verifications TO stuvin_app;
GRANT INSERT(id,"dispatchId","scopeKey","actorId","snapshotHash") ON email_dispatch_verifications TO stuvin_app;
GRANT UPDATE("appliedAt","appliedBy","previousState","resultState") ON email_dispatch_verifications TO stuvin_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON email_dispatch_verifications TO stuvin_platform_admin;
CREATE FUNCTION email_verification_immutable() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF OLD.outcome<>'PENDING' AND ROW(NEW.outcome,NEW."errorCode",NEW."providerMessageId",NEW."providerCreatedAt",NEW."lastEvent",NEW."proposedState",NEW.evidence,NEW."checkedAt") IS DISTINCT FROM
    ROW(OLD.outcome,OLD."errorCode",OLD."providerMessageId",OLD."providerCreatedAt",OLD."lastEvent",OLD."proposedState",OLD.evidence,OLD."checkedAt") THEN
    RAISE EXCEPTION 'Provider verification evidence is immutable' USING ERRCODE='23514';
  END IF;
  IF ROW(NEW.id,NEW."dispatchId",NEW."scopeKey",NEW."actorId",NEW."snapshotHash",NEW."createdAt",NEW."expiresAt") IS DISTINCT FROM
    ROW(OLD.id,OLD."dispatchId",OLD."scopeKey",OLD."actorId",OLD."snapshotHash",OLD."createdAt",OLD."expiresAt") OR
    (OLD."appliedAt" IS NOT NULL AND ROW(NEW."appliedAt",NEW."appliedBy",NEW."previousState",NEW."resultState") IS DISTINCT FROM ROW(OLD."appliedAt",OLD."appliedBy",OLD."previousState",OLD."resultState")) THEN
    RAISE EXCEPTION 'Provider verification identity and applied audit are immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER email_verification_immutable BEFORE UPDATE ON email_dispatch_verifications FOR EACH ROW EXECUTE FUNCTION email_verification_immutable();
COMMIT;
