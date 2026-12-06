-- CreateEnum
CREATE TYPE "PlatformIncidentSeverity" AS ENUM ('SEV1', 'SEV2', 'SEV3', 'SEV4');

-- CreateEnum
CREATE TYPE "PlatformIncidentStatus" AS ENUM ('OPEN', 'INVESTIGATING', 'MITIGATED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "PaymentEventProcessingStatus" AS ENUM ('PENDING', 'PROCESSED', 'DUPLICATE', 'FAILED');

-- CreateEnum
CREATE TYPE "PaymentReconciliationStatus" AS ENUM ('MATCHED', 'UNMATCHED', 'AMBIGUOUS', 'DUPLICATE', 'IGNORED', 'REVIEW_REQUIRED');

-- CreateTable platform_incidents
CREATE TABLE IF NOT EXISTS "platform_incidents" (
  "id" TEXT NOT NULL,
  "title" VARCHAR(255) NOT NULL,
  "description" TEXT NOT NULL,
  "subsystem" VARCHAR(100) NOT NULL,
  "severity" "PlatformIncidentSeverity" NOT NULL DEFAULT 'SEV3',
  "status" "PlatformIncidentStatus" NOT NULL DEFAULT 'OPEN',
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  "owner" VARCHAR(100),
  "notes" TEXT,
  "affectedTenants" JSONB DEFAULT '[]',
  "correlationId" VARCHAR(100),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable platform_scheduled_jobs
CREATE TABLE IF NOT EXISTS "platform_scheduled_jobs" (
  "id" TEXT NOT NULL,
  "key" VARCHAR(100) NOT NULL,
  "name" VARCHAR(200) NOT NULL,
  "schedule" VARCHAR(50) NOT NULL,
  "subsystem" VARCHAR(100) NOT NULL,
  "lastRunAt" TIMESTAMP(3),
  "lastSuccessAt" TIMESTAMP(3),
  "nextExpectedRunAt" TIMESTAMP(3),
  "durationMs" INTEGER,
  "processedCount" INTEGER NOT NULL DEFAULT 0,
  "failureCount" INTEGER NOT NULL DEFAULT 0,
  "status" TEXT NOT NULL DEFAULT 'OK',
  "lastError" TEXT,
  "metadata" JSONB DEFAULT '{}',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_scheduled_jobs_pkey" PRIMARY KEY ("id")
);

-- CreateTable platform_payment_events
CREATE TABLE IF NOT EXISTS "platform_payment_events" (
  "id" TEXT NOT NULL,
  "provider" "PlatformPaymentProvider" NOT NULL,
  "providerEventId" TEXT NOT NULL,
  "transactionRef" TEXT NOT NULL,
  "organizationId" TEXT,
  "invoiceId" TEXT,
  "amount" DECIMAL(19,4) NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'VND',
  "rawPayload" JSONB NOT NULL,
  "processingStatus" "PaymentEventProcessingStatus" NOT NULL DEFAULT 'PENDING',
  "reconciliationStatus" "PaymentReconciliationStatus" NOT NULL DEFAULT 'UNMATCHED',
  "confidenceScore" DOUBLE PRECISION DEFAULT 0,
  "reconciliationNotes" TEXT,
  "matchedPaymentId" TEXT,
  "matchedBy" TEXT,
  "matchedAt" TIMESTAMP(3),
  "matchReason" TEXT,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_payment_events_pkey" PRIMARY KEY ("id")
);

-- Indexes
CREATE INDEX IF NOT EXISTS "platform_incidents_status_idx" ON "platform_incidents"("status");
CREATE INDEX IF NOT EXISTS "platform_incidents_severity_idx" ON "platform_incidents"("severity");
CREATE INDEX IF NOT EXISTS "platform_incidents_startedAt_idx" ON "platform_incidents"("startedAt");

CREATE UNIQUE INDEX IF NOT EXISTS "platform_scheduled_jobs_key_key" ON "platform_scheduled_jobs"("key");
CREATE INDEX IF NOT EXISTS "platform_scheduled_jobs_status_idx" ON "platform_scheduled_jobs"("status");

CREATE UNIQUE INDEX IF NOT EXISTS "platform_payment_events_provider_providerEventId_key" ON "platform_payment_events"("provider", "providerEventId");
CREATE INDEX IF NOT EXISTS "platform_payment_events_transactionRef_idx" ON "platform_payment_events"("transactionRef");
CREATE INDEX IF NOT EXISTS "platform_payment_events_reconciliationStatus_idx" ON "platform_payment_events"("reconciliationStatus");
CREATE INDEX IF NOT EXISTS "platform_payment_events_organizationId_idx" ON "platform_payment_events"("organizationId");
