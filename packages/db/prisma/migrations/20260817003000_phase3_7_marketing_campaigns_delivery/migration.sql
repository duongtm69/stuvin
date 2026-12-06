-- CreateEnum
CREATE TYPE "SegmentStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "TemplateFormat" AS ENUM ('TEXT', 'HTML');

-- CreateEnum
CREATE TYPE "TemplateStatus" AS ENUM ('DRAFT', 'ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'SENDING', 'SENT', 'PARTIALLY_FAILED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "RecipientDeliveryStatus" AS ENUM ('PENDING', 'SUPPRESSED', 'QUEUED', 'SENT', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "DeliveryAttemptStatus" AS ENUM ('SUCCESS', 'FAILED', 'BOUNCED');

-- CreateEnum
CREATE TYPE "SuppressionReason" AS ENUM ('UNSUBSCRIBED', 'HARD_BOUNCE', 'COMPLAINT', 'MANUAL');

-- CreateTable
CREATE TABLE "marketing_segments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "subjectType" "MarketingSubjectType" NOT NULL,
    "filterDefinition" JSONB NOT NULL DEFAULT '{}',
    "status" "SegmentStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdBy" TEXT,
    "updatedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "marketing_segments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_templates" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "format" "TemplateFormat" NOT NULL DEFAULT 'HTML',
    "status" "TemplateStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "marketing_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_campaigns" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "channel" "MarketingChannel" NOT NULL DEFAULT 'EMAIL',
    "segmentId" TEXT,
    "templateId" TEXT,
    "templateSnapshot" JSONB,
    "segmentSnapshot" JSONB,
    "scheduleAt" TIMESTAMP(3),
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "expectedRecipientCount" INTEGER NOT NULL DEFAULT 0,
    "sentCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "suppressedCount" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedBy" TEXT,

    CONSTRAINT "marketing_campaigns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_recipients" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "campaignId" TEXT NOT NULL,
    "subjectType" "MarketingSubjectType" NOT NULL,
    "subjectId" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "destinationHash" VARCHAR(64) NOT NULL,
    "consentSnapshot" JSONB NOT NULL DEFAULT '{}',
    "status" "RecipientDeliveryStatus" NOT NULL DEFAULT 'PENDING',
    "providerMessageId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "campaign_recipients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign_delivery_attempts" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "campaignRecipientId" TEXT NOT NULL,
    "attemptNumber" INTEGER NOT NULL,
    "provider" TEXT NOT NULL,
    "providerMessageId" TEXT,
    "status" "DeliveryAttemptStatus" NOT NULL,
    "errorCode" TEXT,
    "errorCategory" TEXT,
    "providerMetadata" JSONB,
    "attemptedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaign_delivery_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "marketing_suppressions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "channel" "MarketingChannel" NOT NULL DEFAULT 'EMAIL',
    "normalizedDestinationHash" VARCHAR(64) NOT NULL,
    "destination" TEXT,
    "reason" "SuppressionReason" NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "marketing_suppressions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "marketing_segments_id_organizationId_key" ON "marketing_segments"("id", "organizationId");

-- CreateIndex
CREATE INDEX "marketing_segments_organizationId_idx" ON "marketing_segments"("organizationId");

-- CreateIndex
CREATE INDEX "marketing_segments_organizationId_status_idx" ON "marketing_segments"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_templates_id_organizationId_key" ON "marketing_templates"("id", "organizationId");

-- CreateIndex
CREATE INDEX "marketing_templates_organizationId_idx" ON "marketing_templates"("organizationId");

-- CreateIndex
CREATE INDEX "marketing_templates_organizationId_status_idx" ON "marketing_templates"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_campaigns_id_organizationId_key" ON "marketing_campaigns"("id", "organizationId");

-- CreateIndex
CREATE INDEX "marketing_campaigns_organizationId_idx" ON "marketing_campaigns"("organizationId");

-- CreateIndex
CREATE INDEX "marketing_campaigns_organizationId_status_idx" ON "marketing_campaigns"("organizationId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "campaign_recipients_campaignId_subjectType_subjectId_organizationId_key" ON "campaign_recipients"("campaignId", "subjectType", "subjectId", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "campaign_recipients_id_organizationId_key" ON "campaign_recipients"("id", "organizationId");

-- CreateIndex
CREATE INDEX "campaign_recipients_organizationId_idx" ON "campaign_recipients"("organizationId");

-- CreateIndex
CREATE INDEX "campaign_recipients_campaignId_status_idx" ON "campaign_recipients"("campaignId", "status");

-- CreateIndex
CREATE INDEX "campaign_recipients_organizationId_destinationHash_idx" ON "campaign_recipients"("organizationId", "destinationHash");

-- CreateIndex
CREATE INDEX "campaign_delivery_attempts_organizationId_idx" ON "campaign_delivery_attempts"("organizationId");

-- CreateIndex
CREATE INDEX "campaign_delivery_attempts_campaignRecipientId_idx" ON "campaign_delivery_attempts"("campaignRecipientId");

-- CreateIndex
CREATE UNIQUE INDEX "marketing_suppressions_organizationId_channel_normalizedDestinationHash_key" ON "marketing_suppressions"("organizationId", "channel", "normalizedDestinationHash");

-- CreateIndex
CREATE INDEX "marketing_suppressions_organizationId_idx" ON "marketing_suppressions"("organizationId");

-- AddForeignKey
ALTER TABLE "marketing_campaigns" ADD CONSTRAINT "marketing_campaigns_segmentId_organizationId_fkey" FOREIGN KEY ("segmentId", "organizationId") REFERENCES "marketing_segments"("id", "organizationId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_campaigns" ADD CONSTRAINT "marketing_campaigns_templateId_organizationId_fkey" FOREIGN KEY ("templateId", "organizationId") REFERENCES "marketing_templates"("id", "organizationId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_recipients" ADD CONSTRAINT "campaign_recipients_campaignId_organizationId_fkey" FOREIGN KEY ("campaignId", "organizationId") REFERENCES "marketing_campaigns"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign_delivery_attempts" ADD CONSTRAINT "campaign_delivery_attempts_campaignRecipientId_fkey" FOREIGN KEY ("campaignRecipientId") REFERENCES "campaign_recipients"("id") ON DELETE CASCADE ON UPDATE CASCADE;
