import { z } from 'zod'
import {
  type MediaType,
  type MediaAssetStatus,
  type MediaStorageProvider,
  type MediaUploadSessionStatus,
  type MediaCollectionStatus,
  type MediaProcessingEventType,
  type CommunityAudienceType,
} from '@stuvin/db'

export {
  type MediaType,
  type MediaAssetStatus,
  type MediaStorageProvider,
  type MediaUploadSessionStatus,
  type MediaCollectionStatus,
  type MediaProcessingEventType,
  type CommunityAudienceType,
}

// -------------------------------------------------------------------------
// MIME Types & Size Constants
// -------------------------------------------------------------------------

export const ALLOWED_VIDEO_MIME_TYPES = [
  'video/mp4',
  'video/webm',
  'video/quicktime',
] as const

export const ALLOWED_AUDIO_MIME_TYPES = [
  'audio/mpeg',
  'audio/mp4',
  'audio/wav',
  'audio/aac',
  'audio/ogg',
] as const

export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
] as const

export const ALLOWED_MIME_TYPES = [
  ...ALLOWED_VIDEO_MIME_TYPES,
  ...ALLOWED_AUDIO_MIME_TYPES,
  ...ALLOWED_IMAGE_MIME_TYPES,
] as const

export const MAX_VIDEO_SIZE_BYTES = 500 * 1024 * 1024 // 500 MB
export const MAX_AUDIO_SIZE_BYTES = 50 * 1024 * 1024 // 50 MB
export const MAX_IMAGE_SIZE_BYTES = 10 * 1024 * 1024 // 10 MB

// -------------------------------------------------------------------------
// Quota Defaults
// -------------------------------------------------------------------------

export interface MediaQuotaConfig {
  maxTenantActiveSessions: number
  maxActorActiveSessions: number
  maxTenantAssetCount: number
  maxTenantCumulativeBytes: bigint
}

export const DEFAULT_MEDIA_QUOTA_CONFIG: MediaQuotaConfig = {
  maxTenantActiveSessions: 10,
  maxActorActiveSessions: 5,
  maxTenantAssetCount: 500,
  maxTenantCumulativeBytes: BigInt(50 * 1024 * 1024 * 1024), // 50 GB
}

// -------------------------------------------------------------------------
// Tenant & User Context
// -------------------------------------------------------------------------

export interface TenantContext {
  organizationId: string
  userId?: string
  staffProfileId?: string
  customerProfileId?: string
  isStaff?: boolean
  permissions?: string[]
}

// -------------------------------------------------------------------------
// Custom Domain Errors
// -------------------------------------------------------------------------

export class MediaAssetNotFoundError extends Error {
  readonly statusCode = 404
  readonly code = 'MEDIA_ASSET_NOT_FOUND'
  constructor(message = 'Media asset not found') {
    super(message)
    this.name = 'MediaAssetNotFoundError'
  }
}

export class MediaCollectionNotFoundError extends Error {
  readonly statusCode = 404
  readonly code = 'MEDIA_COLLECTION_NOT_FOUND'
  constructor(message = 'Media collection not found') {
    super(message)
    this.name = 'MediaCollectionNotFoundError'
  }
}

export class MediaAccessDeniedError extends Error {
  readonly statusCode = 404 // Zero metadata leakage — generic 404
  readonly code = 'NOT_FOUND'
  constructor(message = 'Media not found') {
    super(message)
    this.name = 'MediaAccessDeniedError'
  }
}

export class InvalidMimeTypeError extends Error {
  readonly statusCode = 400
  readonly code = 'INVALID_MIME_TYPE'
  constructor(message = 'MIME type is not allowed') {
    super(message)
    this.name = 'InvalidMimeTypeError'
  }
}

export class MimeTypeMismatchError extends Error {
  readonly statusCode = 400
  readonly code = 'MIME_TYPE_MISMATCH'
  constructor(message = 'Declared MIME type does not match verified content') {
    super(message)
    this.name = 'MimeTypeMismatchError'
  }
}

export class IntegrityVerificationError extends Error {
  readonly statusCode = 400
  readonly code = 'INTEGRITY_VERIFICATION_FAILED'
  constructor(message = 'Storage object content integrity verification failed') {
    super(message)
    this.name = 'IntegrityVerificationError'
  }
}

export class FileSizeBytesExceededError extends Error {
  readonly statusCode = 400
  readonly code = 'FILE_SIZE_EXCEEDED'
  constructor(message = 'File size exceeds allowed limit') {
    super(message)
    this.name = 'FileSizeBytesExceededError'
  }
}

export class ChecksumMismatchError extends Error {
  readonly statusCode = 400
  readonly code = 'CHECKSUM_MISMATCH'
  constructor(message = 'Server-observed checksum does not match declared checksum') {
    super(message)
    this.name = 'ChecksumMismatchError'
  }
}

export class AssetNotReadyError extends Error {
  readonly statusCode = 400
  readonly code = 'ASSET_NOT_READY'
  constructor(message = 'Media asset is not in READY status') {
    super(message)
    this.name = 'AssetNotReadyError'
  }
}

export class AssetQuarantinedError extends Error {
  readonly statusCode = 404 // Zero metadata leakage for customers
  readonly code = 'NOT_FOUND'
  constructor(message = 'Media asset is quarantined') {
    super(message)
    this.name = 'AssetQuarantinedError'
  }
}

export class AssetArchivedError extends Error {
  readonly statusCode = 404 // Zero metadata leakage for customers
  readonly code = 'NOT_FOUND'
  constructor(message = 'Media asset is archived') {
    super(message)
    this.name = 'AssetArchivedError'
  }
}

export class AssetObjectReplacementForbiddenError extends Error {
  readonly statusCode = 409
  readonly code = 'ASSET_REPLACEMENT_FORBIDDEN'
  constructor(message = 'Cannot replace or re-upload to an already finalized READY asset') {
    super(message)
    this.name = 'AssetObjectReplacementForbiddenError'
  }
}

export class ConcurrencyConflictError extends Error {
  readonly statusCode = 409
  readonly code = 'CONCURRENCY_CONFLICT'
  constructor(message = 'Operation failed due to concurrent modification. Please retry.') {
    super(message)
    this.name = 'ConcurrencyConflictError'
  }
}

export class IdempotencyConflictError extends Error {
  readonly statusCode = 409
  readonly code = 'IDEMPOTENCY_CONFLICT'
  constructor(message = 'Idempotency key reused with conflicting request payload') {
    super(message)
    this.name = 'IdempotencyConflictError'
  }
}

export class CrossTenantReferenceError extends Error {
  readonly statusCode = 404 // Generic 404
  readonly code = 'NOT_FOUND'
  constructor(message = 'Referenced resource not found') {
    super(message)
    this.name = 'CrossTenantReferenceError'
  }
}

export class StorageConfigurationError extends Error {
  readonly statusCode = 500
  readonly code = 'STORAGE_CONFIGURATION_ERROR'
  constructor(message = 'Media storage provider configuration is invalid or missing') {
    super(message)
    this.name = 'StorageConfigurationError'
  }
}

export class QuotaExceededError extends Error {
  readonly statusCode = 429
  readonly code = 'MEDIA_QUOTA_EXCEEDED'
  constructor(message = 'Upload quota limit exceeded') {
    super(message)
    this.name = 'QuotaExceededError'
  }
}

export class PlaybackTokenExpiredError extends Error {
  readonly statusCode = 404
  readonly code = 'NOT_FOUND'
  constructor(message = 'Playback token expired') {
    super(message)
    this.name = 'PlaybackTokenExpiredError'
  }
}

export class PlaybackTokenTamperedError extends Error {
  readonly statusCode = 404
  readonly code = 'NOT_FOUND'
  constructor(message = 'Playback token signature is invalid') {
    super(message)
    this.name = 'PlaybackTokenTamperedError'
  }
}

// -------------------------------------------------------------------------
// Storage & Playback DTOs
// -------------------------------------------------------------------------

export interface SignedUploadUrlResult {
  uploadUrl: string
  storageKey: string
  expiresAt: Date
  expectedChecksumSha256?: string | undefined
}

export interface PlaybackTokenPayload {
  tokenId: string
  organizationId: string
  assetId: string
  viewerId: string // customerProfileId
  assetVersion: number
  issuedAt: number
  expiresAt: number
  accessTierId?: string | null | undefined
}

export interface SignedPlaybackUrlResult {
  playbackUrl: string
  token: string
  expiresAt: Date
}

export interface VerifiedObjectMetadata {
  storageKey: string
  sizeBytes: number
  mimeType: string
  checksumSha256: string
  etag?: string | undefined
  versionId?: string | undefined
  lastModified?: Date | undefined
  buffer?: Buffer | undefined
}

// -------------------------------------------------------------------------
// Zod Schemas
// -------------------------------------------------------------------------

export const CreateUploadSessionSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  mediaType: z.enum(['VIDEO', 'AUDIO', 'IMAGE']),
  mimeType: z.string().min(1),
  fileSizeBytes: z.number().int().positive(),
  checksumSha256: z.string().length(64).regex(/^[a-f0-9]{64}$/i),
  accessTierId: z.string().optional().nullable(),
  idempotencyKey: z.string().max(128).optional(),
})
export type CreateUploadSessionDTO = z.input<typeof CreateUploadSessionSchema>

export const FinalizeUploadSchema = z.object({
  expectedVersion: z.number().int().positive().optional(),
  durationSeconds: z.number().int().nonnegative().optional(),
})
export type FinalizeUploadDTO = z.input<typeof FinalizeUploadSchema>

export const QuarantineMediaAssetSchema = z.object({
  reason: z.string().min(1).max(500),
  expectedVersion: z.number().int().positive(),
})
export type QuarantineMediaAssetDTO = z.input<typeof QuarantineMediaAssetSchema>

export const ArchiveMediaAssetSchema = z.object({
  expectedVersion: z.number().int().positive(),
})
export type ArchiveMediaAssetDTO = z.input<typeof ArchiveMediaAssetSchema>

export const ListMediaAssetsFilterSchema = z.object({
  status: z.enum(['UPLOADING', 'PROCESSING', 'READY', 'FAILED', 'QUARANTINED', 'ARCHIVED']).optional(),
  mediaType: z.enum(['VIDEO', 'AUDIO', 'IMAGE']).optional(),
  search: z.string().optional(),
})
export type ListMediaAssetsFilter = z.input<typeof ListMediaAssetsFilterSchema>

export const CollectionAudienceInputSchema = z.object({
  audienceType: z.enum(['ALL_ACTIVE_CUSTOMERS', 'ACCESS_TIER', 'STAFF_ONLY']),
  accessTierId: z.string().optional().nullable(),
})

export const CreateCollectionSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional().nullable(),
  slug: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/),
  thumbnailAssetId: z.string().optional().nullable(),
  audiences: z.array(CollectionAudienceInputSchema).optional(),
})
export type CreateCollectionDTO = z.input<typeof CreateCollectionSchema>

export const UpdateCollectionSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  description: z.string().max(2000).optional().nullable(),
  slug: z.string().min(1).max(100).regex(/^[a-z0-9-]+$/).optional(),
  thumbnailAssetId: z.string().optional().nullable(),
  audiences: z.array(CollectionAudienceInputSchema).optional(),
  expectedVersion: z.number().int().positive(),
})
export type UpdateCollectionDTO = z.input<typeof UpdateCollectionSchema>

export const SetCollectionItemEntrySchema = z.object({
  assetId: z.string().min(1),
  sortOrder: z.number().int().nonnegative(),
})
export type SetCollectionItemEntry = z.infer<typeof SetCollectionItemEntrySchema>

export const SetCollectionItemsSchema = z.object({
  items: z.array(SetCollectionItemEntrySchema),
  expectedVersion: z.number().int().positive(),
})
export type SetCollectionItemsDTO = z.infer<typeof SetCollectionItemsSchema>

export const PublishCollectionSchema = z.object({
  expectedVersion: z.number().int().positive(),
})
export type PublishCollectionDTO = z.infer<typeof PublishCollectionSchema>

export const ArchiveCollectionSchema = z.object({
  expectedVersion: z.number().int().positive(),
})
export type ArchiveCollectionDTO = z.infer<typeof ArchiveCollectionSchema>

export const AttachPostMediaSchema = z.object({
  assetIds: z.array(z.string().min(1)),
})
export type AttachPostMediaDTO = z.input<typeof AttachPostMediaSchema>

export const ListCollectionsFilterSchema = z.object({
  status: z.enum(['DRAFT', 'PUBLISHED', 'ARCHIVED']).optional(),
  search: z.string().optional(),
})
export type ListCollectionsFilter = z.input<typeof ListCollectionsFilterSchema>

// -------------------------------------------------------------------------
// BigInt Serializer Helper
// -------------------------------------------------------------------------

export function serializeBigInt<T>(obj: T): T {
  if (obj === null || obj === undefined) return obj
  if (typeof obj === 'bigint') {
    return obj.toString() as unknown as T
  }
  if (Array.isArray(obj)) {
    return obj.map(serializeBigInt) as unknown as T
  }
  if (typeof obj === 'object' && !(obj instanceof Date)) {
    const res: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(obj)) {
      res[k] = serializeBigInt(v)
    }
    return res as T
  }
  return obj
}
