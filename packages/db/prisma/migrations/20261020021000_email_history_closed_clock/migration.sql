BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
ALTER TABLE email_dispatches ADD COLUMN "historyClosedAt" TIMESTAMP(3);
-- Conservative bootstrap: the latest known business update is the closure clock.
UPDATE email_dispatches SET "historyClosedAt"="updatedAt"
  WHERE state IN ('DELIVERED','BOUNCED','FAILED','COMPLAINED','EXPIRED','CANCELLED');
DROP INDEX email_dispatches_closed_history_idx;
CREATE INDEX email_dispatches_closed_history_idx
  ON email_dispatches ((COALESCE("historyClosedAt","updatedAt")),id)
  WHERE state IN ('DELIVERED','BOUNCED','FAILED','COMPLAINED','EXPIRED','CANCELLED')
    AND "payloadCiphertext" IS NULL AND NOT "deliveryConflict";
COMMIT;
