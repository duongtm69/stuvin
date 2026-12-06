-- STUVIN snapshot aggregates must retain the exact sum of recorded receipts.
-- Widening preserves existing stored values; it cannot recover previously rounded legacy amounts.
BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE "daily_metric_snapshots"
  ALTER COLUMN "totalRevenue" TYPE DECIMAL(38,4)
  USING "totalRevenue"::numeric(38,4);
ALTER TABLE "daily_metric_snapshots" ALTER COLUMN "totalRevenue" SET DEFAULT 0;
COMMENT ON COLUMN "daily_metric_snapshots"."totalRevenue" IS
  'STUVIN recorded-cash projection. Legacy amounts remain unverified until reconciled with source receipts.';
COMMIT;
