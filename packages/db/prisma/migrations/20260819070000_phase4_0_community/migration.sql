-- CreateEnum
CREATE TYPE "CommunityTierStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CommunityRuleType" AS ENUM ('OFFERING_ENTITLEMENT', 'MEMBERSHIP_STATUS', 'CUSTOMER_TAG');

-- CreateEnum
CREATE TYPE "CommunityRuleStatus" AS ENUM ('ACTIVE', 'ENDED');

-- CreateEnum
CREATE TYPE "CommunityGrantSource" AS ENUM ('MANUAL', 'IMPORT', 'SYSTEM');

-- CreateEnum
CREATE TYPE "CommunityGrantStatus" AS ENUM ('ACTIVE', 'REVOKED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "CommunityPostStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "CommunityBodyFormat" AS ENUM ('TEXT', 'SANITIZED_HTML');

-- CreateEnum
CREATE TYPE "CommunityAudienceType" AS ENUM ('ALL_ACTIVE_CUSTOMERS', 'ACCESS_TIER', 'STAFF_ONLY');

-- CreateEnum
CREATE TYPE "CommunityCommentStatus" AS ENUM ('VISIBLE', 'HIDDEN', 'REMOVED');

-- CreateEnum
CREATE TYPE "CommunityReactionType" AS ENUM ('LIKE', 'LOVE', 'CELEBRATE');

-- CreateEnum
CREATE TYPE "CommunityModerationEntityType" AS ENUM ('POST', 'COMMENT');

-- CreateEnum
CREATE TYPE "CommunityModerationAction" AS ENUM ('HIDE', 'RESTORE', 'REMOVE', 'ARCHIVE');

-- CreateTable
CREATE TABLE "community_access_tiers" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "status" "CommunityTierStatus" NOT NULL DEFAULT 'ACTIVE',
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "community_access_tiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "community_access_tier_rules" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "tierId" TEXT NOT NULL,
    "ruleType" "CommunityRuleType" NOT NULL,
    "referenceId" TEXT NOT NULL,
    "status" "CommunityRuleStatus" NOT NULL DEFAULT 'ACTIVE',
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "community_access_tier_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "community_access_grants" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "tierId" TEXT NOT NULL,
    "customerProfileId" TEXT NOT NULL,
    "source" "CommunityGrantSource" NOT NULL DEFAULT 'MANUAL',
    "status" "CommunityGrantStatus" NOT NULL DEFAULT 'ACTIVE',
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "effectiveTo" TIMESTAMP(3),
    "grantedBy" TEXT,
    "revokedBy" TEXT,
    "revokedAt" TIMESTAMP(3),
    "idempotencyKey" TEXT,
    "payloadHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "community_access_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "community_posts" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "authorStaffProfileId" TEXT NOT NULL,
    "status" "CommunityPostStatus" NOT NULL DEFAULT 'DRAFT',
    "currentRevisionId" TEXT,
    "publishAt" TIMESTAMP(3),
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 1,
    "leaseLockedUntil" TIMESTAMP(3),
    "leaseLockedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "community_posts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "community_post_revisions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "revisionNumber" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "bodyFormat" "CommunityBodyFormat" NOT NULL DEFAULT 'TEXT',
    "checksum" TEXT NOT NULL,
    "createdByStaffProfileId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "community_post_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "community_post_audiences" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "audienceType" "CommunityAudienceType" NOT NULL,
    "accessTierId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "community_post_audiences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "community_comments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "customerProfileId" TEXT,
    "staffProfileId" TEXT,
    "parentCommentId" TEXT,
    "body" TEXT NOT NULL,
    "status" "CommunityCommentStatus" NOT NULL DEFAULT 'VISIBLE',
    "moderationReason" TEXT,
    "moderatedBy" TEXT,
    "moderatedAt" TIMESTAMP(3),
    "idempotencyKey" TEXT,
    "payloadHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "community_comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "community_reactions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "customerProfileId" TEXT NOT NULL,
    "type" "CommunityReactionType" NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "community_reactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "community_moderation_events" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "entityType" "CommunityModerationEntityType" NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" "CommunityModerationAction" NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "metadata" JSONB,
    "postId" TEXT,

    CONSTRAINT "community_moderation_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "community_rate_limit_hits" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "community_rate_limit_hits_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "community_access_tiers_organizationId_status_idx" ON "community_access_tiers"("organizationId", "status");
CREATE UNIQUE INDEX "community_access_tiers_id_organizationId_key" ON "community_access_tiers"("id", "organizationId");

-- CreateIndex
CREATE INDEX "community_access_tier_rules_organizationId_tierId_status_idx" ON "community_access_tier_rules"("organizationId", "tierId", "status");
CREATE INDEX "community_access_tier_rules_organizationId_ruleType_referenceId_idx" ON "community_access_tier_rules"("organizationId", "ruleType", "referenceId");

-- CreateIndex
CREATE INDEX "community_access_grants_organizationId_customerProfileId_status_idx" ON "community_access_grants"("organizationId", "customerProfileId", "status");
CREATE INDEX "community_access_grants_organizationId_tierId_status_idx" ON "community_access_grants"("organizationId", "tierId", "status");
CREATE INDEX "community_access_grants_organizationId_idempotencyKey_idx" ON "community_access_grants"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE INDEX "community_posts_organizationId_status_publishedAt_idx" ON "community_posts"("organizationId", "status", "publishedAt");
CREATE INDEX "community_posts_organizationId_status_publishAt_idx" ON "community_posts"("organizationId", "status", "publishAt");
CREATE INDEX "community_posts_organizationId_leaseLockedUntil_idx" ON "community_posts"("organizationId", "leaseLockedUntil");
CREATE UNIQUE INDEX "community_posts_id_organizationId_key" ON "community_posts"("id", "organizationId");

-- CreateIndex
CREATE INDEX "community_post_revisions_organizationId_postId_idx" ON "community_post_revisions"("organizationId", "postId");
CREATE UNIQUE INDEX "community_post_revisions_postId_revisionNumber_key" ON "community_post_revisions"("postId", "revisionNumber");

-- CreateIndex
CREATE INDEX "community_post_audiences_organizationId_postId_idx" ON "community_post_audiences"("organizationId", "postId");
CREATE INDEX "community_post_audiences_organizationId_accessTierId_idx" ON "community_post_audiences"("organizationId", "accessTierId");

-- CreateIndex
CREATE INDEX "community_comments_organizationId_postId_status_createdAt_idx" ON "community_comments"("organizationId", "postId", "status", "createdAt");
CREATE INDEX "community_comments_organizationId_parentCommentId_idx" ON "community_comments"("organizationId", "parentCommentId");
CREATE INDEX "community_comments_organizationId_idempotencyKey_idx" ON "community_comments"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "community_reactions_organizationId_postId_customerProfileId_key" ON "community_reactions"("organizationId", "postId", "customerProfileId");
CREATE INDEX "community_reactions_organizationId_postId_type_idx" ON "community_reactions"("organizationId", "postId", "type");

-- CreateIndex
CREATE INDEX "community_moderation_events_organizationId_entityType_entityId_occurredAt_idx" ON "community_moderation_events"("organizationId", "entityType", "entityId", "occurredAt");
CREATE INDEX "community_moderation_events_organizationId_actorId_idx" ON "community_moderation_events"("organizationId", "actorId");

-- CreateIndex
CREATE INDEX "community_rate_limit_hits_organizationId_key_createdAt_idx" ON "community_rate_limit_hits"("organizationId", "key", "createdAt");

-- AddForeignKey
ALTER TABLE "community_access_tier_rules" ADD CONSTRAINT "community_access_tier_rules_tierId_organizationId_fkey" FOREIGN KEY ("tierId", "organizationId") REFERENCES "community_access_tiers"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_access_grants" ADD CONSTRAINT "community_access_grants_tierId_organizationId_fkey" FOREIGN KEY ("tierId", "organizationId") REFERENCES "community_access_tiers"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_access_grants" ADD CONSTRAINT "community_access_grants_customerProfileId_organizationId_fkey" FOREIGN KEY ("customerProfileId", "organizationId") REFERENCES "customer_profiles"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_post_revisions" ADD CONSTRAINT "community_post_revisions_postId_organizationId_fkey" FOREIGN KEY ("postId", "organizationId") REFERENCES "community_posts"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_post_audiences" ADD CONSTRAINT "community_post_audiences_postId_organizationId_fkey" FOREIGN KEY ("postId", "organizationId") REFERENCES "community_posts"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_post_audiences" ADD CONSTRAINT "community_post_audiences_accessTierId_organizationId_fkey" FOREIGN KEY ("accessTierId", "organizationId") REFERENCES "community_access_tiers"("id", "organizationId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_comments" ADD CONSTRAINT "community_comments_postId_organizationId_fkey" FOREIGN KEY ("postId", "organizationId") REFERENCES "community_posts"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_comments" ADD CONSTRAINT "community_comments_customerProfileId_organizationId_fkey" FOREIGN KEY ("customerProfileId", "organizationId") REFERENCES "customer_profiles"("id", "organizationId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_comments" ADD CONSTRAINT "community_comments_parentCommentId_fkey" FOREIGN KEY ("parentCommentId") REFERENCES "community_comments"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_reactions" ADD CONSTRAINT "community_reactions_postId_organizationId_fkey" FOREIGN KEY ("postId", "organizationId") REFERENCES "community_posts"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_reactions" ADD CONSTRAINT "community_reactions_customerProfileId_organizationId_fkey" FOREIGN KEY ("customerProfileId", "organizationId") REFERENCES "customer_profiles"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_moderation_events" ADD CONSTRAINT "community_moderation_events_postId_organizationId_fkey" FOREIGN KEY ("postId", "organizationId") REFERENCES "community_posts"("id", "organizationId") ON DELETE SET NULL ON UPDATE CASCADE;
