-- CreateEnum
CREATE TYPE "MediaType" AS ENUM ('VIDEO', 'AUDIO', 'IMAGE');

-- CreateEnum
CREATE TYPE "MediaAssetStatus" AS ENUM ('UPLOADING', 'PROCESSING', 'READY', 'FAILED', 'QUARANTINED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "MediaStorageProvider" AS ENUM ('R2', 'S3', 'LOCAL_MOCK');

-- CreateEnum
CREATE TYPE "MediaUploadSessionStatus" AS ENUM ('PENDING', 'COMPLETED', 'EXPIRED', 'FAILED');

-- CreateEnum
CREATE TYPE "MediaCollectionStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "MediaProcessingEventType" AS ENUM ('UPLOAD_INITIATED', 'UPLOAD_FINALIZED', 'METADATA_EXTRACTED', 'PROCESSING_STARTED', 'PROCESSING_COMPLETED', 'PROCESSING_FAILED', 'QUARANTINED', 'ARCHIVED');

-- CreateTable
CREATE TABLE "media_assets" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "mediaType" "MediaType" NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSizeBytes" BIGINT NOT NULL DEFAULT 0,
    "checksumSha256" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "storageProvider" "MediaStorageProvider" NOT NULL DEFAULT 'LOCAL_MOCK',
    "status" "MediaAssetStatus" NOT NULL DEFAULT 'UPLOADING',
    "failureReason" TEXT,
    "durationSeconds" INTEGER,
    "thumbnailStorageKey" TEXT,
    "uploadedByStaffProfileId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "accessTierId" TEXT,
    "providerVersionId" TEXT,
    "etag" TEXT,
    "verifiedMimeType" TEXT,
    "verifiedSizeBytes" BIGINT,
    "verifiedChecksumSha256" TEXT,
    "serverVerifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3),
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "media_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_upload_sessions" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "staffProfileId" TEXT NOT NULL,
    "uploadUrl" TEXT,
    "storageKey" TEXT NOT NULL,
    "expectedMimeType" TEXT NOT NULL,
    "expectedSizeBytes" BIGINT NOT NULL DEFAULT 0,
    "quotaReservedBytes" BIGINT NOT NULL DEFAULT 0,
    "etag" TEXT,
    "status" "MediaUploadSessionStatus" NOT NULL DEFAULT 'PENDING',
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "idempotencyKey" TEXT,
    "payloadHash" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "media_upload_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_collections" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "slug" TEXT NOT NULL,
    "thumbnailAssetId" TEXT,
    "status" "MediaCollectionStatus" NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "publishedAt" TIMESTAMP(3),
    "archivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "media_collections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_collection_items" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "media_collection_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_collection_audiences" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "collectionId" TEXT NOT NULL,
    "audienceType" "CommunityAudienceType" NOT NULL,
    "accessTierId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_collection_audiences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "community_post_media_attachments" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "community_post_media_attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "media_processing_events" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "eventType" "MediaProcessingEventType" NOT NULL,
    "details" JSONB,
    "actorId" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "media_processing_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "media_assets_id_organizationId_key" ON "media_assets"("id", "organizationId");
CREATE INDEX "media_assets_organizationId_status_mediaType_idx" ON "media_assets"("organizationId", "status", "mediaType");
CREATE INDEX "media_assets_organizationId_checksumSha256_idx" ON "media_assets"("organizationId", "checksumSha256");
CREATE INDEX "media_assets_organizationId_uploadedByStaffProfileId_idx" ON "media_assets"("organizationId", "uploadedByStaffProfileId");

-- CreateIndex
CREATE INDEX "media_upload_sessions_organizationId_assetId_idx" ON "media_upload_sessions"("organizationId", "assetId");
CREATE INDEX "media_upload_sessions_organizationId_idempotencyKey_idx" ON "media_upload_sessions"("organizationId", "idempotencyKey");

-- CreateIndex
CREATE UNIQUE INDEX "media_collections_id_organizationId_key" ON "media_collections"("id", "organizationId");
CREATE UNIQUE INDEX "media_collections_organizationId_slug_key" ON "media_collections"("organizationId", "slug");
CREATE INDEX "media_collections_organizationId_status_publishedAt_idx" ON "media_collections"("organizationId", "status", "publishedAt");

-- CreateIndex
CREATE UNIQUE INDEX "media_collection_items_collectionId_assetId_key" ON "media_collection_items"("collectionId", "assetId");
CREATE UNIQUE INDEX "media_collection_items_collectionId_sortOrder_key" ON "media_collection_items"("collectionId", "sortOrder");
CREATE INDEX "media_collection_items_organizationId_assetId_idx" ON "media_collection_items"("organizationId", "assetId");

-- CreateIndex
CREATE INDEX "media_collection_audiences_organizationId_collectionId_idx" ON "media_collection_audiences"("organizationId", "collectionId");
CREATE INDEX "media_collection_audiences_organizationId_accessTierId_idx" ON "media_collection_audiences"("organizationId", "accessTierId");

-- CreateIndex
CREATE UNIQUE INDEX "community_post_media_attachments_postId_assetId_key" ON "community_post_media_attachments"("postId", "assetId");
CREATE INDEX "community_post_media_attachments_organizationId_postId_idx" ON "community_post_media_attachments"("organizationId", "postId");
CREATE INDEX "community_post_media_attachments_organizationId_assetId_idx" ON "community_post_media_attachments"("organizationId", "assetId");

-- CreateIndex
CREATE INDEX "media_processing_events_organizationId_assetId_occurredAt_idx" ON "media_processing_events"("organizationId", "assetId", "occurredAt");

-- AddForeignKey
ALTER TABLE "media_upload_sessions" ADD CONSTRAINT "media_upload_sessions_assetId_organizationId_fkey" FOREIGN KEY ("assetId", "organizationId") REFERENCES "media_assets"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_collection_items" ADD CONSTRAINT "media_collection_items_collectionId_organizationId_fkey" FOREIGN KEY ("collectionId", "organizationId") REFERENCES "media_collections"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_collection_items" ADD CONSTRAINT "media_collection_items_assetId_organizationId_fkey" FOREIGN KEY ("assetId", "organizationId") REFERENCES "media_assets"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_collection_audiences" ADD CONSTRAINT "media_collection_audiences_collectionId_organizationId_fkey" FOREIGN KEY ("collectionId", "organizationId") REFERENCES "media_collections"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_collection_audiences" ADD CONSTRAINT "media_collection_audiences_accessTierId_organizationId_fkey" FOREIGN KEY ("accessTierId", "organizationId") REFERENCES "community_access_tiers"("id", "organizationId") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_post_media_attachments" ADD CONSTRAINT "community_post_media_attachments_postId_organizationId_fkey" FOREIGN KEY ("postId", "organizationId") REFERENCES "community_posts"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_post_media_attachments" ADD CONSTRAINT "community_post_media_attachments_assetId_organizationId_fkey" FOREIGN KEY ("assetId", "organizationId") REFERENCES "media_assets"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "media_processing_events" ADD CONSTRAINT "media_processing_events_assetId_organizationId_fkey" FOREIGN KEY ("assetId", "organizationId") REFERENCES "media_assets"("id", "organizationId") ON DELETE CASCADE ON UPDATE CASCADE;
