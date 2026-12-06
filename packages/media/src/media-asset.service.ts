import { withTenantContext } from '@stuvin/db'
import crypto from 'node:crypto'
import {
  type TenantContext,
  type CreateUploadSessionDTO,
  type FinalizeUploadDTO,
  type ListMediaAssetsFilter,
  type AttachPostMediaDTO,
  type MediaQuotaConfig,
  DEFAULT_MEDIA_QUOTA_CONFIG,
  MediaAssetNotFoundError,
  AssetNotReadyError,
  AssetArchivedError,
  AssetQuarantinedError,
  ConcurrencyConflictError,
  IdempotencyConflictError,
  ChecksumMismatchError,
  FileSizeBytesExceededError,
  MimeTypeMismatchError,
  IntegrityVerificationError,
  QuotaExceededError,
  CrossTenantReferenceError,
} from './types'
import { type MediaStoragePort } from './storage-port'
import { validateMimeTypeAndSize, computePayloadHash } from './policies'

export class MediaAssetService {
  constructor(
    private readonly storagePort: MediaStoragePort,
    private readonly quotaConfig: MediaQuotaConfig = DEFAULT_MEDIA_QUOTA_CONFIG,
  ) {}

  /**
   * Generates a deterministic 32-bit integer lock key from a string.
   */
  private computeLockKey(key: string): number {
    let hash = 0
    for (let i = 0; i < key.length; i++) {
      hash = (hash * 31 + key.charCodeAt(i)) | 0
    }
    return Math.abs(hash)
  }

  /**
   * Initializes an upload session for a new media asset under database-safe quota controls.
   */
  async createUploadSession(ctx: TenantContext, dto: CreateUploadSessionDTO) {
    const { organizationId, staffProfileId, userId } = ctx
    const actorId = staffProfileId || userId || 'staff'

    validateMimeTypeAndSize({
      mediaType: dto.mediaType,
      mimeType: dto.mimeType,
      fileSizeBytes: dto.fileSizeBytes,
    })

    const payloadHash = dto.idempotencyKey ? computePayloadHash(dto) : undefined

    // Verify Access Tier if specified
    const accessTierId = dto.accessTierId
    if (accessTierId) {
      const tier = await withTenantContext(organizationId, (db) => db.communityAccessTier.findFirst({
        where: { id: accessTierId, organizationId, deletedAt: null },
      }))
      if (!tier) {
        throw new CrossTenantReferenceError('Access tier not found')
      }
    }

    const quotaLockKey = this.computeLockKey(`media_quota:${organizationId}`)

    return withTenantContext(organizationId, async (tx) => {
      // 1. Acquire advisory lock on tenant quota reservation
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${quotaLockKey})`

      // 2. Idempotency replay check
      if (dto.idempotencyKey) {
        const existingSession = await tx.mediaUploadSession.findFirst({
          where: {
            organizationId,
            idempotencyKey: dto.idempotencyKey,
          },
          include: { asset: true },
        })

        if (existingSession) {
          if (existingSession.payloadHash !== payloadHash) {
            throw new IdempotencyConflictError()
          }
          const { asset: existingAsset, ...sessionData } = existingSession
          return {
            asset: existingAsset,
            session: sessionData,
          }
        }
      }

      // 3. Clean up expired sessions to release reserved quota
      const now = new Date()
      await tx.mediaUploadSession.updateMany({
        where: {
          organizationId,
          status: 'PENDING',
          expiresAt: { lte: now },
        },
        data: { status: 'EXPIRED' },
      })

      // 4. Check active tenant upload sessions quota
      const activeTenantSessions = await tx.mediaUploadSession.count({
        where: {
          organizationId,
          status: 'PENDING',
          expiresAt: { gt: now },
        },
      })
      if (activeTenantSessions >= this.quotaConfig.maxTenantActiveSessions) {
        throw new QuotaExceededError(
          `Tenant active upload sessions quota exceeded (limit: ${this.quotaConfig.maxTenantActiveSessions}).`,
        )
      }

      // 5. Check active actor upload sessions quota
      const activeActorSessions = await tx.mediaUploadSession.count({
        where: {
          organizationId,
          staffProfileId: actorId,
          status: 'PENDING',
          expiresAt: { gt: now },
        },
      })
      if (activeActorSessions >= this.quotaConfig.maxActorActiveSessions) {
        throw new QuotaExceededError(
          `Actor active upload sessions quota exceeded (limit: ${this.quotaConfig.maxActorActiveSessions}).`,
        )
      }

      // 6. Check total tenant asset count quota
      const totalAssets = await tx.mediaAsset.count({
        where: {
          organizationId,
          deletedAt: null,
          status: { not: 'FAILED' },
        },
      })
      if (totalAssets >= this.quotaConfig.maxTenantAssetCount) {
        throw new QuotaExceededError(
          `Tenant asset count quota exceeded (limit: ${this.quotaConfig.maxTenantAssetCount}).`,
        )
      }

      // 7. Check cumulative storage bytes quota
      const assetsAggregate = await tx.mediaAsset.aggregate({
        where: {
          organizationId,
          deletedAt: null,
          status: { in: ['READY', 'PROCESSING', 'UPLOADING'] },
        },
        _sum: { fileSizeBytes: true },
      })
      const currentCumulativeBytes = assetsAggregate._sum.fileSizeBytes ?? BigInt(0)
      const requestedBytes = BigInt(dto.fileSizeBytes)

      if (
        currentCumulativeBytes + requestedBytes >
        this.quotaConfig.maxTenantCumulativeBytes
      ) {
        throw new QuotaExceededError(
          `Tenant cumulative storage quota exceeded (limit: ${this.quotaConfig.maxTenantCumulativeBytes} bytes).`,
        )
      }

      // 8. Generate exact tenant-bound storage key: media/{orgId}/{assetId}/{sessionId}
      const assetId = `ast_${crypto.randomBytes(12).toString('hex')}`
      const sessionId = `ses_${crypto.randomBytes(12).toString('hex')}`
      const storageKey = `media/${organizationId}/${assetId}/${sessionId}`

      // 9. Generate signed upload URL outside DB lock if possible, or from port
      const signedUpload = await this.storagePort.generateSignedUploadUrl({
        storageKey,
        mimeType: dto.mimeType,
        maxSizeBytes: dto.fileSizeBytes,
        checksumSha256: dto.checksumSha256.toLowerCase(),
        expiresInSeconds: 3600,
      })

      // 10. Persist Asset & Upload Session in DB
      const asset = await tx.mediaAsset.create({
        data: {
          id: assetId,
          organizationId,
          title: dto.title.trim(),
          description: dto.description?.trim() || null,
          mediaType: dto.mediaType,
          mimeType: dto.mimeType,
          fileSizeBytes: requestedBytes,
          checksumSha256: dto.checksumSha256.toLowerCase(),
          storageKey,
          storageProvider: this.storagePort.providerName,
          status: 'UPLOADING',
          uploadedByStaffProfileId: actorId,
          accessTierId: dto.accessTierId || null,
          version: 1,
        },
      })

      const session = await tx.mediaUploadSession.create({
        data: {
          id: sessionId,
          organizationId,
          assetId: asset.id,
          staffProfileId: actorId,
          uploadUrl: signedUpload.uploadUrl,
          storageKey,
          expectedMimeType: dto.mimeType,
          expectedSizeBytes: requestedBytes,
          quotaReservedBytes: requestedBytes,
          status: 'PENDING',
          expiresAt: signedUpload.expiresAt,
          idempotencyKey: dto.idempotencyKey || null,
          payloadHash: payloadHash || null,
        },
      })

      await tx.mediaProcessingEvent.create({
        data: {
          organizationId,
          assetId: asset.id,
          eventType: 'UPLOAD_INITIATED',
          details: {
            storageKey,
            expectedMimeType: dto.mimeType,
            expectedSizeBytes: dto.fileSizeBytes,
            checksumSha256: dto.checksumSha256,
          },
          actorId,
        },
      })

      return { asset, session }
    })
  }

  /**
   * Finalizes an upload using a bounded two-phase verification flow:
   * Phase 1: Storage inspection, content sniffing, and hashing outside the DB transaction.
   * Phase 2: Short advisory-locked OCC database commit with persisted verification evidence.
   */
  async finalizeUpload(
    ctx: TenantContext,
    assetId: string,
    dto: FinalizeUploadDTO,
  ) {
    const { organizationId, staffProfileId, userId } = ctx
    const actorId = staffProfileId || userId || 'staff'

    // 1. Fetch initial asset metadata
    const existing = await withTenantContext(organizationId, (db) => db.mediaAsset.findFirst({
      where: { id: assetId, organizationId, deletedAt: null },
      include: {
        uploadSessions: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
    }))

    if (!existing) {
      throw new MediaAssetNotFoundError()
    }

    if (existing.status === 'READY') {
      if (dto.expectedVersion !== undefined && existing.version !== dto.expectedVersion) {
        throw new ConcurrencyConflictError()
      }
      return existing
    }

    if (existing.status === 'ARCHIVED') {
      throw new AssetArchivedError()
    }

    if (existing.status === 'QUARANTINED') {
      throw new AssetQuarantinedError()
    }

    if (dto.expectedVersion !== undefined && existing.version !== dto.expectedVersion) {
      throw new ConcurrencyConflictError()
    }

    const latestSession = existing.uploadSessions[0]
    if (latestSession && latestSession.expiresAt < new Date()) {
      await withTenantContext(organizationId, (db) => db.mediaUploadSession.update({
        where: { id: latestSession.id },
        data: { status: 'EXPIRED' },
      }))
      await withTenantContext(organizationId, (db) => db.mediaAsset.update({
        where: { id: assetId },
        data: { status: 'FAILED', failureReason: 'Upload session expired' },
      }))
      throw new IntegrityVerificationError('Upload session has expired.')
    }

    // -----------------------------------------------------------------------
    // PHASE 1: Storage Verification & Sniffing (OUTSIDE DB TRANSACTION)
    // -----------------------------------------------------------------------
    let verifiedMetadata
    try {
      verifiedMetadata = await this.storagePort.verifyObject({
        storageKey: existing.storageKey,
        expectedChecksumSha256: existing.checksumSha256,
        expectedMimeType: existing.mimeType,
        expectedSizeBytes: Number(existing.fileSizeBytes),
      })
    } catch (err: unknown) {
      // If verification fails due to checksum, mime, or size mismatch: auto-quarantine!
      const quarantineReason = err instanceof Error ? err.message : 'Integrity verification failed'

      await this.storagePort.quarantineObject({
        storageKey: existing.storageKey,
        reason: quarantineReason,
      }).catch(() => null)

      // Short DB update to record quarantine
      await withTenantContext(organizationId, (db) => db.mediaAsset.update({
        where: { id: assetId },
        data: {
          status: 'QUARANTINED',
          failureReason: quarantineReason,
          version: { increment: 1 },
        },
      }))

      await withTenantContext(organizationId, (db) => db.mediaProcessingEvent.create({
        data: {
          organizationId,
          assetId,
          eventType: 'QUARANTINED',
          details: { reason: quarantineReason },
          actorId,
        },
      }))

      if (
        err instanceof ChecksumMismatchError ||
        err instanceof FileSizeBytesExceededError ||
        err instanceof MimeTypeMismatchError ||
        err instanceof IntegrityVerificationError
      ) {
        throw err
      }

      throw new IntegrityVerificationError(quarantineReason)
    }

    // -----------------------------------------------------------------------
    // PHASE 2: Short Advisory-Locked OCC Database Commit & Quota Validation
    // -----------------------------------------------------------------------
    const finalizeLockKey = this.computeLockKey(`media_finalize:${organizationId}:${assetId}`)
    const quotaLockKey = this.computeLockKey(`media_quota:${organizationId}`)

    return withTenantContext(organizationId, async (tx) => {
      // 1. Acquire locks in deterministic order to prevent deadlocks
      const [firstLock, secondLock] =
        finalizeLockKey < quotaLockKey
          ? [finalizeLockKey, quotaLockKey]
          : [quotaLockKey, finalizeLockKey]

      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${firstLock})`
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${secondLock})`

      const current = await tx.mediaAsset.findFirst({
        where: { id: assetId, organizationId, deletedAt: null },
      })

      if (!current) throw new MediaAssetNotFoundError()
      if (current.status === 'READY') return current

      if (dto.expectedVersion !== undefined && current.version !== dto.expectedVersion) {
        throw new ConcurrencyConflictError()
      }

      if (current.status === 'QUARANTINED' || current.status === 'ARCHIVED') {
        throw new AssetQuarantinedError()
      }

      // TOCTOU Safety check: assert object has not changed in storage
      const unchanged = await this.storagePort.assertObjectUnchanged({
        storageKey: current.storageKey,
        expectedEtag: verifiedMetadata.etag,
        expectedVersionId: verifiedMetadata.versionId,
        expectedChecksumSha256: verifiedMetadata.checksumSha256,
      })

      if (!unchanged) {
        await withTenantContext(organizationId, (db) => db.mediaAsset.update({
          where: { id: assetId },
          data: {
            status: 'QUARANTINED',
            failureReason:
              'Object content was replaced or modified during finalization verification window',
            version: { increment: 1 },
          },
        }))
        await withTenantContext(organizationId, (db) => db.mediaProcessingEvent.create({
          data: {
            organizationId,
            assetId,
            eventType: 'QUARANTINED',
            details: { reason: 'TOCTOU object replacement detected' },
            actorId,
          },
        }))
        throw new IntegrityVerificationError(
          'Object content was replaced or modified during finalization verification window.',
        )
      }

      // Verified-size quota enforcement: compute cumulative storage using server-observed verifiedSizeBytes
      const verifiedBytes = BigInt(verifiedMetadata.sizeBytes)
      const existingAssetsAggregate = await tx.mediaAsset.aggregate({
        where: {
          organizationId,
          id: { not: assetId },
          deletedAt: null,
          status: { in: ['READY', 'PROCESSING'] },
        },
        _sum: { fileSizeBytes: true },
      })
      const otherAssetsBytes = existingAssetsAggregate._sum.fileSizeBytes ?? BigInt(0)

      if (otherAssetsBytes + verifiedBytes > this.quotaConfig.maxTenantCumulativeBytes) {
        await withTenantContext(organizationId, (db) => db.mediaAsset.update({
          where: { id: assetId },
          data: {
            status: 'FAILED',
            failureReason: 'Tenant storage quota exceeded by server-observed file size',
            version: { increment: 1 },
          },
        }))
        if (latestSession) {
          await withTenantContext(organizationId, (db) => db.mediaUploadSession.update({
            where: { id: latestSession.id },
            data: { status: 'FAILED' },
          }))
        }
        await withTenantContext(organizationId, (db) => db.mediaProcessingEvent.create({
          data: {
            organizationId,
            assetId,
            eventType: 'PROCESSING_FAILED',
            details: {
              reason: 'Quota exceeded by server-observed size',
              observedBytes: verifiedBytes.toString(),
              limitBytes: this.quotaConfig.maxTenantCumulativeBytes.toString(),
            },
            actorId,
          },
        }))
        throw new QuotaExceededError(
          `Tenant storage quota exceeded by server-observed file size (${verifiedBytes} bytes).`,
        )
      }

      const updated = await tx.mediaAsset.update({
        where: { id: assetId },
        data: {
          status: 'READY',
          fileSizeBytes: verifiedBytes,
          verifiedSizeBytes: verifiedBytes,
          verifiedChecksumSha256: verifiedMetadata.checksumSha256,
          verifiedMimeType: verifiedMetadata.mimeType,
          etag: verifiedMetadata.etag ?? null,
          providerVersionId: verifiedMetadata.versionId ?? null,
          serverVerifiedAt: new Date(),
          durationSeconds: dto.durationSeconds ?? current.durationSeconds,
          version: { increment: 1 },
        },
      })

      if (latestSession) {
        await tx.mediaUploadSession.update({
          where: { id: latestSession.id },
          data: {
            status: 'COMPLETED',
            etag: verifiedMetadata.etag ?? null,
          },
        })
      }

      await tx.mediaProcessingEvent.create({
        data: {
          organizationId,
          assetId,
          eventType: 'PROCESSING_COMPLETED',
          details: {
            verifiedChecksum: verifiedMetadata.checksumSha256,
            verifiedSizeBytes: verifiedBytes.toString(),
            etag: verifiedMetadata.etag,
            versionId: verifiedMetadata.versionId,
            verifiedAt: new Date().toISOString(),
          },
          actorId,
        },
      })

      return updated
    })
  }

  /**
   * Quarantines a media asset immediately.
   */
  async quarantineAsset(
    ctx: TenantContext,
    assetId: string,
    reason: string,
    expectedVersion: number,
  ) {
    const { organizationId, staffProfileId, userId } = ctx
    const actorId = staffProfileId || userId || 'staff'

    const existing = await withTenantContext(organizationId, (db) => db.mediaAsset.findFirst({
      where: { id: assetId, organizationId, deletedAt: null },
    }))

    if (!existing) throw new MediaAssetNotFoundError()
    if (existing.version !== expectedVersion) throw new ConcurrencyConflictError()

    // Quarantine storage object
    await this.storagePort.quarantineObject({
      storageKey: existing.storageKey,
      reason,
    }).catch(() => null)

    return withTenantContext(organizationId, async (tx) => {
      const updated = await tx.mediaAsset.update({
        where: { id: assetId },
        data: {
          status: 'QUARANTINED',
          failureReason: reason,
          version: { increment: 1 },
        },
      })

      await tx.mediaProcessingEvent.create({
        data: {
          organizationId,
          assetId,
          eventType: 'QUARANTINED',
          details: { reason },
          actorId,
        },
      })

      return updated
    })
  }

  /**
   * Archives a media asset.
   */
  async archiveAsset(ctx: TenantContext, assetId: string, expectedVersion: number) {
    const { organizationId, staffProfileId, userId } = ctx
    const actorId = staffProfileId || userId || 'staff'

    const existing = await withTenantContext(organizationId, (db) => db.mediaAsset.findFirst({
      where: { id: assetId, organizationId, deletedAt: null },
    }))

    if (!existing) throw new MediaAssetNotFoundError()
    if (existing.version !== expectedVersion) throw new ConcurrencyConflictError()

    return withTenantContext(organizationId, async (tx) => {
      const updated = await tx.mediaAsset.update({
        where: { id: assetId },
        data: {
          status: 'ARCHIVED',
          archivedAt: new Date(),
          version: { increment: 1 },
        },
      })

      await tx.mediaProcessingEvent.create({
        data: {
          organizationId,
          assetId,
          eventType: 'ARCHIVED',
          details: { archivedAt: new Date().toISOString() },
          actorId,
        },
      })

      return updated
    })
  }

  /**
   * Lists media assets for staff.
   */
  async listAssets(ctx: TenantContext, filter?: ListMediaAssetsFilter) {
    const { organizationId } = ctx
    const where: Record<string, unknown> = {
      organizationId,
      deletedAt: null,
    }

    if (filter?.status) where.status = filter.status
    if (filter?.mediaType) where.mediaType = filter.mediaType
    if (filter?.search) {
      where.OR = [
        { title: { contains: filter.search, mode: 'insensitive' } },
        { description: { contains: filter.search, mode: 'insensitive' } },
      ]
    }

    return withTenantContext(organizationId, (db) => db.mediaAsset.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        uploadSessions: {
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
        _count: {
          select: { collectionItems: true, postAttachments: true },
        },
      },
    }))
  }

  /**
   * Retrieves single asset detail with processing events and attachments.
   */
  async getAsset(ctx: TenantContext, assetId: string) {
    const { organizationId } = ctx
    const asset = await withTenantContext(organizationId, (db) => db.mediaAsset.findFirst({
      where: { id: assetId, organizationId, deletedAt: null },
      include: {
        uploadSessions: { orderBy: { createdAt: 'desc' } },
        collectionItems: { include: { collection: true } },
        postAttachments: { include: { post: true } },
        processingEvents: { orderBy: { occurredAt: 'desc' } },
      },
    }))

    if (!asset) throw new MediaAssetNotFoundError()
    return asset
  }

  /**
   * Attaches READY media assets to a Community Post.
   */
  async attachMediaToPost(
    ctx: TenantContext,
    postId: string,
    dto: AttachPostMediaDTO,
  ) {
    const { organizationId } = ctx

    // Verify Post belongs to same tenant
    const post = await withTenantContext(organizationId, (db) => db.communityPost.findFirst({
      where: { id: postId, organizationId },
    }))
    if (!post) {
      throw new CrossTenantReferenceError('Community Post not found')
    }

    // Verify all assets exist, belong to same tenant, and are READY
    const assets = await withTenantContext(organizationId, (db) => db.mediaAsset.findMany({
      where: {
        id: { in: dto.assetIds },
        organizationId,
        deletedAt: null,
      },
    }))

    if (assets.length !== dto.assetIds.length) {
      throw new CrossTenantReferenceError('One or more media assets not found')
    }

    for (const a of assets) {
      if (a.status !== 'READY') {
        throw new AssetNotReadyError(
          `Asset "${a.title}" (${a.id}) is in status ${a.status}. Only READY assets can be attached.`,
        )
      }
    }

    return withTenantContext(organizationId, async (tx) => {
      await tx.communityPostMediaAttachment.deleteMany({
        where: { postId, organizationId },
      })

      for (let i = 0; i < dto.assetIds.length; i++) {
        const assetId = dto.assetIds[i]
        if (!assetId) continue
        await tx.communityPostMediaAttachment.create({
          data: {
            organizationId,
            postId,
            assetId,
            sortOrder: i,
          },
        })
      }

      return tx.communityPost.findUnique({
        where: { id: postId },
        include: {
          attachments: {
            include: { asset: true },
            orderBy: { sortOrder: 'asc' },
          },
        },
      })
    })
  }
}
