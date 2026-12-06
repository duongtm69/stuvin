-- Phase 5.3 — Daily Metric Snapshots

CREATE TABLE "daily_metric_snapshots" (
  "id"                TEXT         NOT NULL,
  "organizationId"    TEXT         NOT NULL,
  "date"              DATE         NOT NULL,
  "totalRevenue"      DOUBLE PRECISION NOT NULL DEFAULT 0,
  "newCustomers"      INTEGER      NOT NULL DEFAULT 0,
  "attendanceCount"   INTEGER      NOT NULL DEFAULT 0,
  "activeMemberships" INTEGER      NOT NULL DEFAULT 0,
  "churnedCustomers"  INTEGER      NOT NULL DEFAULT 0,
  "conversionRate"    DOUBLE PRECISION NOT NULL DEFAULT 0,
  "extraMetrics"      JSONB,
  "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "daily_metric_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "daily_metric_snapshots_organizationId_date_key" ON "daily_metric_snapshots"("organizationId", "date");
CREATE INDEX "daily_metric_snapshots_organizationId_date_idx" ON "daily_metric_snapshots"("organizationId", "date");
