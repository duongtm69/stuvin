BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
ALTER TABLE email_dispatches
  ADD COLUMN "historyPurgedAt" TIMESTAMP(3),
  ADD COLUMN "attemptProofRegistered" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT email_dispatch_retained_attempt_proof CHECK (
    NOT "attemptProofRegistered" OR (
      "historyPurgedAt" IS NOT NULL AND "attemptCount">0 AND "firstAttemptAt" IS NOT NULL
    )
  );
-- Closed outcomes only. Uncertain/active commands and conflict evidence remain on hold.
CREATE INDEX email_dispatches_closed_history_idx
  ON email_dispatches ((COALESCE("deliveryEventAt","deliveredAt","updatedAt")),id)
  WHERE state IN ('DELIVERED','BOUNCED','FAILED','COMPLAINED','EXPIRED','CANCELLED')
    AND "payloadCiphertext" IS NULL AND NOT "deliveryConflict";
CREATE INDEX email_receipts_closed_orphan_history_idx ON email_dispatch_provider_receipts("receivedAt",id)
  WHERE "dispatchId" IS NULL AND status IN ('APPLIED','IGNORED');
COMMIT;
