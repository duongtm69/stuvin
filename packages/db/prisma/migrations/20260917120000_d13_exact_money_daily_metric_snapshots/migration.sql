-- AlterTable
ALTER TABLE "daily_metric_snapshots" ALTER COLUMN "totalRevenue" TYPE DECIMAL(19,4) USING "totalRevenue"::numeric(19,4);
ALTER TABLE "daily_metric_snapshots" ALTER COLUMN "totalRevenue" SET DEFAULT 0;
