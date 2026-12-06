-- CreateEnum safely
DO $$ BEGIN
    CREATE TYPE "JourneyStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'PAUSED', 'ARCHIVED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "JourneyVersionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'RETIRED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "AutomationEnrollmentStatus" AS ENUM ('ACTIVE', 'WAITING', 'COMPLETED', 'CANCELLED', 'FAILED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "StepExecutionStatus" AS ENUM ('PENDING', 'SCHEDULED', 'RUNNING', 'SUCCEEDED', 'SKIPPED', 'FAILED', 'CANCELLED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "StepActionType" AS ENUM ('WAIT_DURATION', 'WAIT_UNTIL_LOCAL_TIME', 'SEND_EMAIL', 'ADD_CUSTOMER_TAG', 'REMOVE_CUSTOMER_TAG', 'CREATE_STAFF_TASK');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

DO $$ BEGIN
    CREATE TYPE "StepExecutionResult" AS ENUM ('SUCCESS', 'FAILURE', 'SKIPPED_CONSENT', 'SKIPPED_POLICY', 'RETRY_EXHAUSTED');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Drop tables if exists
DROP TABLE IF EXISTS "automation_execution_attempts" CASCADE;
DROP TABLE IF EXISTS "automation_step_executions" CASCADE;
DROP TABLE IF EXISTS "automation_enrollments" CASCADE;
DROP TABLE IF EXISTS "automation_journey_versions" CASCADE;
DROP TABLE IF EXISTS "automation_journeys" CASCADE;

-- CreateTable
CREATE TABLE "automation_journeys" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "subjectType" "MarketingSubjectType" NOT NULL,
    "status" "JourneyStatus" NOT NULL DEFAULT 'DRAFT',
    "activeVersionId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT NOT NULL,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "automation_journeys_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_journey_versions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "journeyId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "triggerDefinition" JSONB NOT NULL,
    "entryFilterDefinition" JSONB,
    "stepDefinition" JSONB NOT NULL,
    "status" "JourneyVersionStatus" NOT NULL DEFAULT 'DRAFT',
    "publishedAt" TIMESTAMP(3),
    "publishedBy" TEXT,
    "checksum" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "automation_journey_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_enrollments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "journeyId" TEXT NOT NULL,
    "journeyVersionId" TEXT NOT NULL,
    "subjectType" "MarketingSubjectType" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "sourceEventId" TEXT NOT NULL,
    "sourceEventType" TEXT NOT NULL,
    "status" "AutomationEnrollmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "currentStepIndex" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "failedAt" TIMESTAMP(3),
    "failureReason" TEXT,
    "correlationId" TEXT,
    "causationId" TEXT,
    "originJourneyRunId" TEXT,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "automation_enrollments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_step_executions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "stepIndex" INTEGER NOT NULL,
    "actionType" "StepActionType" NOT NULL,
    "status" "StepExecutionStatus" NOT NULL DEFAULT 'PENDING',
    "idempotencyKey" TEXT NOT NULL,
    "payloadHash" TEXT NOT NULL,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "scheduledFor" TIMESTAMP(3),
    "timezone" TEXT,
    "startedAt" TIMESTAMP(3),
    "completedAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "automation_step_executions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "automation_execution_attempts" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "stepExecutionId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "status" "StepExecutionResult" NOT NULL,
    "errorCode" TEXT,
    "errorCategory" TEXT,
    "metadata" JSONB,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automation_execution_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "automation_journeys_organizationId_idx" ON "automation_journeys"("organizationId");

-- CreateIndex
CREATE INDEX "automation_journeys_organizationId_status_idx" ON "automation_journeys"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "automation_journeys_id_organizationId_key" ON "automation_journeys"("id", "organizationId");

-- CreateIndex
CREATE INDEX "automation_journey_versions_organizationId_idx" ON "automation_journey_versions"("organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "automation_journey_versions_journeyId_versionNumber_key" ON "automation_journey_versions"("journeyId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "automation_journey_versions_id_organizationId_key" ON "automation_journey_versions"("id", "organizationId");

-- CreateIndex
CREATE INDEX "automation_enrollments_organizationId_status_idx" ON "automation_enrollments"("organizationId", "status");

-- CreateIndex
CREATE INDEX "automation_enrollments_organizationId_subjectType_subjectId_idx" ON "automation_enrollments"("organizationId", "subjectType", "subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "automation_enrollments_journeyVersionId_sourceEventId_subjec_key" ON "automation_enrollments"("journeyVersionId", "sourceEventId", "subjectId");

-- CreateIndex
CREATE UNIQUE INDEX "automation_enrollments_id_organizationId_key" ON "automation_enrollments"("id", "organizationId");

-- CreateIndex
CREATE INDEX "automation_step_executions_organizationId_status_scheduledFo_idx" ON "automation_step_executions"("organizationId", "status", "scheduledFor");

-- CreateIndex
CREATE UNIQUE INDEX "automation_step_executions_enrollmentId_stepIndex_key" ON "automation_step_executions"("enrollmentId", "stepIndex");

-- CreateIndex
CREATE UNIQUE INDEX "automation_step_executions_organizationId_idempotencyKey_key" ON "automation_step_executions"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "automation_step_executions_id_organizationId_key" ON "automation_step_executions"("id", "organizationId");

-- CreateIndex
CREATE INDEX "automation_execution_attempts_organizationId_idx" ON "automation_execution_attempts"("organizationId");

-- CreateIndex
CREATE INDEX "automation_execution_attempts_stepExecutionId_idx" ON "automation_execution_attempts"("stepExecutionId");

-- AddForeignKey
ALTER TABLE "automation_journey_versions" ADD CONSTRAINT "automation_journey_versions_journeyId_organizationId_fkey" FOREIGN KEY ("journeyId", "organizationId") REFERENCES "automation_journeys"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_enrollments" ADD CONSTRAINT "automation_enrollments_journeyId_organizationId_fkey" FOREIGN KEY ("journeyId", "organizationId") REFERENCES "automation_journeys"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_enrollments" ADD CONSTRAINT "automation_enrollments_journeyVersionId_organizationId_fkey" FOREIGN KEY ("journeyVersionId", "organizationId") REFERENCES "automation_journey_versions"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_step_executions" ADD CONSTRAINT "automation_step_executions_enrollmentId_organizationId_fkey" FOREIGN KEY ("enrollmentId", "organizationId") REFERENCES "automation_enrollments"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "automation_execution_attempts" ADD CONSTRAINT "automation_execution_attempts_stepExecutionId_fkey" FOREIGN KEY ("stepExecutionId") REFERENCES "automation_step_executions"("id") ON DELETE CASCADE ON UPDATE CASCADE;
