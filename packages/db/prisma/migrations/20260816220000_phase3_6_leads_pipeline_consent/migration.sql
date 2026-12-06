-- CreateEnum
CREATE TYPE "LeadLifecycleStatus" AS ENUM ('OPEN', 'CONVERTED', 'LOST', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "PipelineStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "StageTerminalType" AS ENUM ('NONE', 'WON', 'LOST');

-- CreateEnum
CREATE TYPE "LeadActivityType" AS ENUM ('NOTE', 'CALL', 'EMAIL', 'MEETING', 'STAGE_CHANGED', 'ASSIGNEE_CHANGED', 'CONSENT_CHANGED', 'CONVERTED');

-- CreateEnum
CREATE TYPE "MarketingSubjectType" AS ENUM ('LEAD', 'CUSTOMER');

-- CreateEnum
CREATE TYPE "MarketingChannel" AS ENUM ('EMAIL', 'SMS', 'PHONE', 'ZALO');

-- CreateEnum
CREATE TYPE "MarketingConsentStatus" AS ENUM ('GRANTED', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "lead_pipelines" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "status" "PipelineStatus" NOT NULL DEFAULT 'ACTIVE',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "lead_pipelines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_pipeline_stages" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "pipelineId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "terminalType" "StageTerminalType" NOT NULL DEFAULT 'NONE',
    "archivedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "lead_pipeline_stages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leads" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceKey" TEXT,
    "displayName" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "lifecycleStatus" "LeadLifecycleStatus" NOT NULL DEFAULT 'OPEN',
    "pipelineStageId" TEXT NOT NULL,
    "assigneeStaffProfileId" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "convertedCustomerProfileId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_activities" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "type" "LeadActivityType" NOT NULL,
    "actorId" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "payload" JSONB NOT NULL DEFAULT '{}',
    "idempotencyKey" VARCHAR(255),
    "payloadHash" VARCHAR(64),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_activities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_consent_records" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "subjectType" "MarketingSubjectType" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "channel" "MarketingChannel" NOT NULL,
    "status" "MarketingConsentStatus" NOT NULL,
    "source" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "policyVersion" TEXT NOT NULL DEFAULT '1.0',
    "evidence" JSONB NOT NULL DEFAULT '{}',
    "idempotencyKey" VARCHAR(255),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "marketing_consent_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lead_pipelines_organizationId_idx" ON "lead_pipelines"("organizationId");
CREATE INDEX "lead_pipelines_organizationId_status_idx" ON "lead_pipelines"("organizationId", "status");
CREATE UNIQUE INDEX "lead_pipelines_id_organizationId_key" ON "lead_pipelines"("id", "organizationId");

-- CreateIndex
CREATE INDEX "lead_pipeline_stages_organizationId_idx" ON "lead_pipeline_stages"("organizationId");
CREATE INDEX "lead_pipeline_stages_pipelineId_idx" ON "lead_pipeline_stages"("pipelineId");
CREATE INDEX "lead_pipeline_stages_pipelineId_position_idx" ON "lead_pipeline_stages"("pipelineId", "position");
CREATE UNIQUE INDEX "lead_pipeline_stages_id_organizationId_key" ON "lead_pipeline_stages"("id", "organizationId");

-- CreateIndex
CREATE INDEX "leads_organizationId_idx" ON "leads"("organizationId");
CREATE INDEX "leads_organizationId_lifecycleStatus_idx" ON "leads"("organizationId", "lifecycleStatus");
CREATE INDEX "leads_organizationId_pipelineStageId_idx" ON "leads"("organizationId", "pipelineStageId");
CREATE INDEX "leads_organizationId_email_idx" ON "leads"("organizationId", "email");
CREATE INDEX "leads_organizationId_phone_idx" ON "leads"("organizationId", "phone");
CREATE INDEX "leads_organizationId_assigneeStaffProfileId_idx" ON "leads"("organizationId", "assigneeStaffProfileId");
CREATE UNIQUE INDEX "leads_id_organizationId_key" ON "leads"("id", "organizationId");

-- CreateIndex
CREATE INDEX "lead_activities_organizationId_idx" ON "lead_activities"("organizationId");
CREATE INDEX "lead_activities_leadId_idx" ON "lead_activities"("leadId");
CREATE INDEX "lead_activities_organizationId_idempotencyKey_idx" ON "lead_activities"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "marketing_consent_records_organizationId_idx" ON "marketing_consent_records"("organizationId");
CREATE INDEX "marketing_consent_records_organizationId_subjectType_subject_idx" ON "marketing_consent_records"("organizationId", "subjectType", "subjectId");
CREATE INDEX "marketing_consent_records_organizationId_subjectId_channel_idx" ON "marketing_consent_records"("organizationId", "subjectId", "channel");
CREATE INDEX "marketing_consent_records_organizationId_idempotencyKey_idx" ON "marketing_consent_records"("organizationId", "idempotencyKey");

-- AddForeignKey
ALTER TABLE "lead_pipeline_stages" ADD CONSTRAINT "lead_pipeline_stages_pipelineId_organizationId_fkey" FOREIGN KEY ("pipelineId", "organizationId") REFERENCES "lead_pipelines"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_pipelineStageId_organizationId_fkey" FOREIGN KEY ("pipelineStageId", "organizationId") REFERENCES "lead_pipeline_stages"("id", "organizationId") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leads" ADD CONSTRAINT "leads_convertedCustomerProfileId_organizationId_fkey" FOREIGN KEY ("convertedCustomerProfileId", "organizationId") REFERENCES "customer_profiles"("id", "organizationId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_activities" ADD CONSTRAINT "lead_activities_leadId_organizationId_fkey" FOREIGN KEY ("leadId", "organizationId") REFERENCES "leads"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
