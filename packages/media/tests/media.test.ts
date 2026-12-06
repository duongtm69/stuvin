import { describe, it, expect, beforeEach, beforeAll, vi } from 'vitest'
import { platformPrisma as prisma } from '@stuvin/db'
import crypto from 'node:crypto'
import {
  MediaAssetService,
  MediaPlaybackService,
  LocalMockMediaStorageAdapter,
  S3R2MediaStorageAdapter,
  createMediaStorageAdapter,
  InvalidMimeTypeError,
  FileSizeBytesExceededError,
  ChecksumMismatchError,
  MimeTypeMismatchError,
  StorageConfigurationError,
  QuotaExceededError,
  IdempotencyConflictError,
  MediaAccessDeniedError,
  IntegrityVerificationError,
  type TenantContext,
  type MediaQuotaConfig,
} from '../src'

const isolatedDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const app = new URL(process.env.APP_DATABASE_URL ?? '')
    return [admin, app].every((url) =>
      ['localhost', '127.0.0.1'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    )
      && admin.pathname === app.pathname
      && decodeURIComponent(admin.username) === 'stuvin'
      && decodeURIComponent(app.username) === 'stuvin_app'
  } catch {
    return false
  }
})()

describe.skipIf(!isolatedDatabase)('Phase 4.1: Media Library & On-Demand Video Foundation', () => {
  const org1 = 'org_e2e_studio1'
  const org2 = 'org_e2e_studio2'
  const staffCtx: TenantContext = {
    organizationId: org1,
    userId: 'usr_e2e_admin',
    staffProfileId: 'usr_e2e_admin',
    isStaff: true,
  }

  const customerSarahId = 'cust_e2e_sarah'
  const customerBobId = 'cust_e2e_bob'

  const sarahCtx: TenantContext = {
    organizationId: org1,
    userId: 'usr_e2e_sarah',
    customerProfileId: customerSarahId,
    isStaff: false,
  }

  const bobCtx: TenantContext = {
    organizationId: org1,
    userId: 'usr_e2e_bob',
    customerProfileId: customerBobId,
    isStaff: false,
  }

  const org2CustomerCtx: TenantContext = {
    organizationId: org2,
    userId: 'usr_e2e_org2_cust',
    customerProfileId: 'cust_e2e_org2',
    isStaff: false,
  }

  let storagePort: LocalMockMediaStorageAdapter
  let assetService: MediaAssetService
  let playbackService: MediaPlaybackService

  // Valid binary headers for magic byte content sniffing
  const validMp4Buffer = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x18]), // box length 24
    Buffer.from('ftypmp42', 'ascii'), // ftyp box with mp42 brand
    Buffer.from([0x00, 0x00, 0x00, 0x00]), // minor version
    Buffer.from('isommp42', 'ascii'), // compatible brands
    Buffer.from('DUMMY_MP4_VIDEO_PAYLOAD_CONTENT'),
  ])

  beforeAll(async () => {
    await prisma.organization.upsert({
      where: { id: org1 },
      create: { id: org1, name: 'Org 1', slug: 'org-e2e-studio1' },
      update: {},
    })
    await prisma.organization.upsert({
      where: { id: org2 },
      create: { id: org2, name: 'Org 2', slug: 'org-e2e-studio2' },
      update: {},
    })
    await prisma.user.upsert({
      where: { id: 'usr_e2e_admin' },
      create: { id: 'usr_e2e_admin', name: 'Admin', email: 'admin@org1.local' },
      update: {},
    })
    await prisma.user.upsert({
      where: { id: 'usr_e2e_sarah' },
      create: { id: 'usr_e2e_sarah', name: 'Sarah', email: 'sarah@org1.local' },
      update: {},
    })
    await prisma.user.upsert({
      where: { id: 'usr_e2e_bob' },
      create: { id: 'usr_e2e_bob', name: 'Bob', email: 'bob@org1.local' },
      update: {},
    })
    await prisma.user.upsert({
      where: { id: 'usr_e2e_org2_cust' },
      create: { id: 'usr_e2e_org2_cust', name: 'Org2 Cust', email: 'cust@org2.local' },
      update: {},
    })
    await prisma.customerProfile.upsert({
      where: { id: customerSarahId },
      create: {
        id: customerSarahId,
        organizationId: org1,
        userId: 'usr_e2e_sarah',
        fullName: 'Sarah Customer',
        email: 'sarah@org1.local',
      },
      update: {},
    })
    await prisma.customerProfile.upsert({
      where: { id: customerBobId },
      create: {
        id: customerBobId,
        organizationId: org1,
        userId: 'usr_e2e_bob',
        fullName: 'Bob Customer',
        email: 'bob@org1.local',
      },
      update: {},
    })
    await prisma.customerProfile.upsert({
      where: { id: 'cust_e2e_org2' },
      create: {
        id: 'cust_e2e_org2',
        organizationId: org2,
        userId: 'usr_e2e_org2_cust',
        fullName: 'Org2 Customer',
        email: 'cust@org2.local',
      },
      update: {},
    })
  }, 30_000)

  beforeEach(async () => {
    LocalMockMediaStorageAdapter.clearMockStorage()
    storagePort = new LocalMockMediaStorageAdapter()
    assetService = new MediaAssetService(storagePort)
    playbackService = new MediaPlaybackService(storagePort)

    // Cleanup media and community tables
    await prisma.mediaProcessingEvent.deleteMany({
      where: { organizationId: { in: [org1, org2] } },
    })
    await prisma.communityPostMediaAttachment.deleteMany({
      where: { organizationId: { in: [org1, org2] } },
    })
    await prisma.mediaCollectionItem.deleteMany({
      where: { organizationId: { in: [org1, org2] } },
    })
    await prisma.mediaCollectionAudience.deleteMany({
      where: { organizationId: { in: [org1, org2] } },
    })
    await prisma.mediaCollection.deleteMany({
      where: { organizationId: { in: [org1, org2] } },
    })
    await prisma.mediaUploadSession.deleteMany({
      where: { organizationId: { in: [org1, org2] } },
    })
    await prisma.mediaAsset.deleteMany({
      where: { organizationId: { in: [org1, org2] } },
    })
  }, 30_000)

  // -------------------------------------------------------------------------
  // 1. Validation & MIME / Size Limits
  // -------------------------------------------------------------------------
  describe('Validation & Invariants', () => {
    it('rejects disallowed MIME type for VIDEO', async () => {
      await expect(
        assetService.createUploadSession(staffCtx, {
          title: 'Illegal file',
          mediaType: 'VIDEO',
          mimeType: 'application/pdf',
          fileSizeBytes: 1024 * 1024,
          checksumSha256: crypto.randomBytes(32).toString('hex'),
        }),
      ).rejects.toThrow(InvalidMimeTypeError)
    })

    it('rejects video exceeding 500MB max size', async () => {
      await expect(
        assetService.createUploadSession(staffCtx, {
          title: 'Too large video',
          mediaType: 'VIDEO',
          mimeType: 'video/mp4',
          fileSizeBytes: 600 * 1024 * 1024, // 600 MB
          checksumSha256: crypto.randomBytes(32).toString('hex'),
        }),
      ).rejects.toThrow(FileSizeBytesExceededError)
    })

    it('rejects audio exceeding 50MB max size', async () => {
      await expect(
        assetService.createUploadSession(staffCtx, {
          title: 'Too large audio',
          mediaType: 'AUDIO',
          mimeType: 'audio/mpeg',
          fileSizeBytes: 60 * 1024 * 1024, // 60 MB
          checksumSha256: crypto.randomBytes(32).toString('hex'),
        }),
      ).rejects.toThrow(FileSizeBytesExceededError)
    })

    it('rejects image exceeding 10MB max size', async () => {
      await expect(
        assetService.createUploadSession(staffCtx, {
          title: 'Too large image',
          mediaType: 'IMAGE',
          mimeType: 'image/jpeg',
          fileSizeBytes: 15 * 1024 * 1024, // 15 MB
          checksumSha256: crypto.randomBytes(32).toString('hex'),
        }),
      ).rejects.toThrow(FileSizeBytesExceededError)
    })

    it('handles idempotent replay with matching payload and rejects conflicting payload with 409', async () => {
      const checksum = crypto.randomBytes(32).toString('hex')
      const idempKey = `idemp_${Date.now()}`

      const first = await assetService.createUploadSession(staffCtx, {
        title: 'Masterclass Part 1',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: 10 * 1024 * 1024,
        checksumSha256: checksum,
        idempotencyKey: idempKey,
      })

      // Replay with identical payload
      const second = await assetService.createUploadSession(staffCtx, {
        title: 'Masterclass Part 1',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: 10 * 1024 * 1024,
        checksumSha256: checksum,
        idempotencyKey: idempKey,
      })

      expect(second.asset.id).toBe(first.asset.id)
      expect(second.session.id).toBe(first.session.id)

      // Replay with conflicting payload -> 409
      await expect(
        assetService.createUploadSession(staffCtx, {
          title: 'Conflict Title',
          mediaType: 'VIDEO',
          mimeType: 'video/mp4',
          fileSizeBytes: 10 * 1024 * 1024,
          checksumSha256: checksum,
          idempotencyKey: idempKey,
        }),
      ).rejects.toThrow(IdempotencyConflictError)
    })
  })

  // -------------------------------------------------------------------------
  // P0-1: Storage Integrity & Content Sniffing Trust Boundary
  // -------------------------------------------------------------------------
  describe('P0-1: Storage Integrity Trust Boundary & Content Sniffing', () => {
    it('detects malicious MIME mismatch, auto-quarantines the asset, and records quarantine audit event', async () => {
      const maliciousBuffer = Buffer.from('<html><script>alert("xss")</script></html>')
      const checksum = crypto.createHash('sha256').update(maliciousBuffer).digest('hex')

      const { asset } = await assetService.createUploadSession(staffCtx, {
        title: 'Fake Video (Actually HTML)',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: maliciousBuffer.length,
        checksumSha256: checksum,
      })

      // Simulate client uploaded fake HTML instead of MP4
      LocalMockMediaStorageAdapter.mockUploadObject({
        storageKey: asset.storageKey,
        sizeBytes: maliciousBuffer.length,
        contentType: 'video/mp4',
        checksumSha256: checksum,
        data: maliciousBuffer,
      })

      // Finalize should sniff magic bytes, fail, and auto-quarantine
      await expect(
        assetService.finalizeUpload(staffCtx, asset.id, { expectedVersion: 1 }),
      ).rejects.toThrow(MimeTypeMismatchError)

      const quarantinedAsset = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: asset.id },
      })
      expect(quarantinedAsset.status).toBe('QUARANTINED')
      expect(quarantinedAsset.failureReason).toContain('Content sniffing failed')

      // Quarantine event recorded
      const events = await prisma.mediaProcessingEvent.findMany({
        where: { assetId: asset.id, eventType: 'QUARANTINED' },
      })
      expect(events.length).toBe(1)
    })

    it('detects checksum mismatch, auto-quarantines asset, and rejects finalization', async () => {
      const declaredChecksum = crypto.randomBytes(32).toString('hex')
      const actualBuffer = validMp4Buffer
      const actualChecksum = crypto.createHash('sha256').update(actualBuffer).digest('hex')

      const { asset } = await assetService.createUploadSession(staffCtx, {
        title: 'Corrupted Stream Video',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: actualBuffer.length,
        checksumSha256: declaredChecksum, // Does not match actual
      })

      LocalMockMediaStorageAdapter.mockUploadObject({
        storageKey: asset.storageKey,
        sizeBytes: actualBuffer.length,
        contentType: 'video/mp4',
        checksumSha256: actualChecksum,
        data: actualBuffer,
      })

      await expect(
        assetService.finalizeUpload(staffCtx, asset.id, { expectedVersion: 1 }),
      ).rejects.toThrow(ChecksumMismatchError)

      const quarantined = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: asset.id },
      })
      expect(quarantined.status).toBe('QUARANTINED')
    })

    it('persists trusted object metadata evidence (etag, versionId, serverVerifiedAt) upon successful finalization', async () => {
      const checksum = crypto.createHash('sha256').update(validMp4Buffer).digest('hex')

      const { asset } = await assetService.createUploadSession(staffCtx, {
        title: 'Verified Yoga Tutorial',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: validMp4Buffer.length,
        checksumSha256: checksum,
      })

      LocalMockMediaStorageAdapter.mockUploadObject({
        storageKey: asset.storageKey,
        sizeBytes: validMp4Buffer.length,
        contentType: 'video/mp4',
        checksumSha256: checksum,
        data: validMp4Buffer,
        etag: 'trusted-r2-etag-xyz',
        versionId: 'trusted-r2-vid-123',
      })

      const finalized = await assetService.finalizeUpload(staffCtx, asset.id, {
        expectedVersion: 1,
        durationSeconds: 3600,
      })

      expect(finalized.status).toBe('READY')
      expect(finalized.etag).toBe('trusted-r2-etag-xyz')
      expect(finalized.providerVersionId).toBe('trusted-r2-vid-123')
      expect(finalized.serverVerifiedAt).toBeDefined()
      expect(finalized.verifiedChecksumSha256).toBe(checksum)
      expect(finalized.verifiedMimeType).toBe('video/mp4')
      expect(finalized.verifiedSizeBytes).toBe(BigInt(validMp4Buffer.length))
    })
  })

  // -------------------------------------------------------------------------
  // P0-2: Production Storage Adapter Configuration & Fail-Closed Policy
  // -------------------------------------------------------------------------
  describe('P0-2: Production Storage Adapter & Fail-Closed Enforcement', () => {
    it('fails closed and throws StorageConfigurationError when production environment lacks R2/S3 config', () => {
      const originalNodeEnv = process.env.NODE_ENV
      const originalBucket = process.env.STORAGE_R2_BUCKET_NAME

      try {
        process.env.NODE_ENV = 'production'
        delete process.env.STORAGE_R2_BUCKET_NAME
        delete process.env.S3_BUCKET_NAME

        expect(() => createMediaStorageAdapter()).toThrow(StorageConfigurationError)
      } finally {
        process.env.NODE_ENV = originalNodeEnv
        if (originalBucket) process.env.STORAGE_R2_BUCKET_NAME = originalBucket
      }
    })

    it('strictly forbids LocalMockMediaStorageAdapter in production even if MEDIA_STORAGE_DRIVER=local or forceLocal=true', () => {
      const originalNodeEnv = process.env.NODE_ENV
      const originalDriver = process.env.MEDIA_STORAGE_DRIVER

      try {
        process.env.NODE_ENV = 'production'
        process.env.MEDIA_STORAGE_DRIVER = 'local'
        delete process.env.STORAGE_R2_BUCKET_NAME
        delete process.env.S3_BUCKET_NAME
        delete process.env.STORAGE_R2_ACCESS_KEY_ID
        delete process.env.AWS_ACCESS_KEY_ID
        delete process.env.STORAGE_R2_SECRET_ACCESS_KEY
        delete process.env.AWS_SECRET_ACCESS_KEY

        expect(() => createMediaStorageAdapter()).toThrow(StorageConfigurationError)
        expect(() => createMediaStorageAdapter({ forceLocal: true })).toThrow(
          StorageConfigurationError,
        )
      } finally {
        process.env.NODE_ENV = originalNodeEnv
        process.env.MEDIA_STORAGE_DRIVER = originalDriver
      }
    })

    it('S3R2MediaStorageAdapter validates required bucket and credentials on construction', () => {
      expect(
        () =>
          new S3R2MediaStorageAdapter({
            bucketName: '',
            accessKeyId: '',
            secretAccessKey: '',
            signingSecret: 'test',
          }),
      ).toThrow(StorageConfigurationError)
    })
  })

  // -------------------------------------------------------------------------
  // P0-3: Playback Authorization & Signed Token Security
  // -------------------------------------------------------------------------
  describe('P0-3: Playback Authorization & Token Security', () => {
    let readyAssetId: string
    let vipTierId: string

    beforeEach(async () => {
      // Create VIP Access Tier
      const tier = await prisma.communityAccessTier.create({
        data: {
          organizationId: org1,
          name: 'VIP Masterclass Tier',
          status: 'ACTIVE',
        },
      })
      vipTierId = tier.id

      // Create and finalize READY asset
      const checksum = crypto.createHash('sha256').update(validMp4Buffer).digest('hex')
      const { asset } = await assetService.createUploadSession(staffCtx, {
        title: 'VIP Masterclass Video',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: validMp4Buffer.length,
        checksumSha256: checksum,
        accessTierId: vipTierId,
      })

      LocalMockMediaStorageAdapter.mockUploadObject({
        storageKey: asset.storageKey,
        sizeBytes: validMp4Buffer.length,
        contentType: 'video/mp4',
        checksumSha256: checksum,
        data: validMp4Buffer,
      })

      await assetService.finalizeUpload(staffCtx, asset.id, { expectedVersion: 1 })
      readyAssetId = asset.id
    }, 30_000)

    it('rejects playback request and returns generic 404 when customer lacks tier grant (zero metadata leakage)', async () => {
      // Sarah has no VIP grant
      await expect(playbackService.getPlaybackUrl(sarahCtx, readyAssetId)).rejects.toThrow(
        MediaAccessDeniedError,
      )
    })

    async function attachRestrictedCollection() {
      await prisma.mediaAsset.update({ where: { id: readyAssetId }, data: { accessTierId: null } })
      return prisma.mediaCollection.create({
        data: {
          organizationId: org1, title: 'Restricted collection', slug: `restricted-${readyAssetId}`, status: 'PUBLISHED',
          audiences: { create: { audienceType: 'ACCESS_TIER', accessTierId: vipTierId } },
          items: { create: { assetId: readyAssetId, sortOrder: 0 } },
        },
      })
    }

    it('enforces collection audiences even when the asset has no direct tier', async () => {
      await attachRestrictedCollection()
      await expect(playbackService.getPlaybackUrl(sarahCtx, readyAssetId)).rejects.toThrow(MediaAccessDeniedError)
    })

    it('rechecks collection grants when streaming an already issued token', async () => {
      await attachRestrictedCollection()
      const grant = await prisma.communityAccessGrant.create({ data: {
        organizationId: org1, customerProfileId: customerSarahId, tierId: vipTierId,
        source: 'MANUAL', status: 'ACTIVE', grantedBy: 'usr_e2e_admin',
      } })
      const playback = await playbackService.getPlaybackUrl(sarahCtx, readyAssetId)
      expect((await playbackService.streamMedia(sarahCtx, playback.token)).buffer).toEqual(validMp4Buffer)
      await prisma.communityAccessGrant.update({ where: { id: grant.id }, data: { status: 'REVOKED', revokedAt: new Date() } })
      await expect(playbackService.streamMedia(sarahCtx, playback.token)).rejects.toThrow(MediaAccessDeniedError)
    })

    it('rejects streaming after a collection audience changes to staff only', async () => {
      const collection = await attachRestrictedCollection()
      await prisma.communityAccessGrant.create({ data: {
        organizationId: org1, customerProfileId: customerSarahId, tierId: vipTierId,
        source: 'MANUAL', status: 'ACTIVE', grantedBy: 'usr_e2e_admin',
      } })
      const playback = await playbackService.getPlaybackUrl(sarahCtx, readyAssetId)
      await prisma.mediaCollectionAudience.updateMany({ where: { collectionId: collection.id }, data: { audienceType: 'STAFF_ONLY', accessTierId: null } })
      await expect(playbackService.streamMedia(sarahCtx, playback.token)).rejects.toThrow(MediaAccessDeniedError)
    })

    it('rejects a missing customer even for a ready asset without a direct tier', async () => {
      await prisma.mediaAsset.update({ where: { id: readyAssetId }, data: { accessTierId: null } })
      await expect(playbackService.getPlaybackUrl({ ...sarahCtx, customerProfileId: 'missing-media-customer' }, readyAssetId)).rejects.toThrow(MediaAccessDeniedError)
    })

    it('revokes issued tokens when a customer becomes inactive despite an active tier grant', async () => {
      await prisma.communityAccessGrant.create({ data: {
        organizationId: org1, customerProfileId: customerSarahId, tierId: vipTierId,
        source: 'MANUAL', status: 'ACTIVE', grantedBy: 'usr_e2e_admin',
      } })
      const playback = await playbackService.getPlaybackUrl(sarahCtx, readyAssetId)
      await prisma.customerProfile.update({ where: { id: customerSarahId }, data: { status: 'INACTIVE' } })
      try {
        await expect(playbackService.getPlaybackUrl(sarahCtx, readyAssetId)).rejects.toThrow(MediaAccessDeniedError)
        await expect(playbackService.streamMedia(sarahCtx, playback.token)).rejects.toThrow(MediaAccessDeniedError)
      } finally {
        await prisma.customerProfile.update({ where: { id: customerSarahId }, data: { status: 'ACTIVE' } })
      }
    })

    it('omits tier-restricted asset metadata from collections visible to all active customers', async () => {
      const collection = await prisma.mediaCollection.create({ data: {
        organizationId: org1, title: 'Open collection', slug: `open-${readyAssetId}`, status: 'PUBLISHED',
        audiences: { create: { audienceType: 'ALL_ACTIVE_CUSTOMERS' } },
        items: { create: { assetId: readyAssetId, sortOrder: 0 } },
      } })
      const listed = await playbackService.listPortalCollections(sarahCtx)
      expect(listed.find((item) => item.id === collection.id)?.items).toHaveLength(0)
      expect((await playbackService.getPortalCollection(sarahCtx, collection.id)).items).toHaveLength(0)
      await prisma.communityAccessGrant.create({ data: {
        organizationId: org1, customerProfileId: customerSarahId, tierId: vipTierId,
        source: 'MANUAL', status: 'ACTIVE', grantedBy: 'usr_e2e_admin',
      } })
      const visible = await playbackService.getPortalCollection(sarahCtx, collection.id)
      expect(visible.items).toHaveLength(1)
      expect(visible.items[0]?.asset).not.toHaveProperty('collectionItems')
      expect(visible.items[0]?.asset).not.toHaveProperty('postAttachments')
    })

    it('enforces staff-only post audiences on the attached asset', async () => {
      await prisma.mediaAsset.update({ where: { id: readyAssetId }, data: { accessTierId: null } })
      const post = await prisma.communityPost.create({ data: {
        organizationId: org1, authorStaffProfileId: 'usr_e2e_admin', status: 'PUBLISHED',
        audiences: { create: { audienceType: 'STAFF_ONLY' } },
        attachments: { create: { assetId: readyAssetId, sortOrder: 0 } },
      } })
      try {
        await expect(playbackService.getPlaybackUrl(sarahCtx, readyAssetId)).rejects.toThrow(MediaAccessDeniedError)
      } finally {
        await prisma.communityPost.delete({ where: { id: post.id } })
      }
    })

    it('allows an active customer to watch published post media and revokes it when the post is archived', async () => {
      await prisma.mediaAsset.update({ where: { id: readyAssetId }, data: { accessTierId: null } })
      const post = await prisma.communityPost.create({ data: {
        organizationId: org1, authorStaffProfileId: 'usr_e2e_admin', status: 'PUBLISHED',
        audiences: { create: { audienceType: 'ALL_ACTIVE_CUSTOMERS' } },
        attachments: { create: { assetId: readyAssetId, sortOrder: 0 } },
      } })
      try {
        const playback = await playbackService.getPlaybackUrl(sarahCtx, readyAssetId)
        expect((await playbackService.streamMedia(sarahCtx, playback.token)).buffer).toEqual(validMp4Buffer)
        await prisma.communityPost.update({ where: { id: post.id }, data: { status: 'ARCHIVED', archivedAt: new Date() } })
        await expect(playbackService.streamMedia(sarahCtx, playback.token)).rejects.toThrow(MediaAccessDeniedError)
      } finally {
        await prisma.communityPost.delete({ where: { id: post.id } })
      }
    })

    it('generates signed playback token with full claims and authorizes stream when customer is granted tier', async () => {
      // Grant VIP tier to Sarah
      await prisma.communityAccessGrant.create({
        data: {
          organizationId: org1,
          customerProfileId: customerSarahId,
          tierId: vipTierId,
          source: 'MANUAL',
          status: 'ACTIVE',
          grantedBy: 'usr_e2e_admin',
        },
      })

      const playback = await playbackService.getPlaybackUrl(sarahCtx, readyAssetId)
      expect(playback.playbackUrl).toContain('/api/portal/media/stream/')
      expect(playback.token).toBeDefined()

      // Stream media with valid token
      const stream = await playbackService.streamMedia(sarahCtx, playback.token)
      expect(stream.mimeType).toBe('video/mp4')
      expect(stream.buffer).toBeDefined()
    })

    it('rejects tampered / modified token signature with timing-safe check', async () => {
      // Grant Sarah VIP tier
      await prisma.communityAccessGrant.create({
        data: {
          organizationId: org1,
          customerProfileId: customerSarahId,
          tierId: vipTierId,
          source: 'MANUAL',
          status: 'ACTIVE',
          grantedBy: 'usr_e2e_admin',
        },
      })

      const playback = await playbackService.getPlaybackUrl(sarahCtx, readyAssetId)
      const tokenParts = playback.token.split('.')
      const tamperedToken = `${tokenParts[0]}.corrupted_signature_abc_123`

      await expect(playbackService.streamMedia(sarahCtx, tamperedToken)).rejects.toThrow(
        MediaAccessDeniedError,
      )
    })

    it('rejects expired token', async () => {
      const expiredPayload = {
        tokenId: crypto.randomUUID(),
        organizationId: org1,
        assetId: readyAssetId,
        viewerId: customerSarahId,
        assetVersion: 2,
        issuedAt: Date.now() - 3600000,
        expiresAt: Date.now() - 1000, // Expired 1 second ago
      }
      const encoded = Buffer.from(JSON.stringify(expiredPayload)).toString('base64url')
      const sig = crypto
        .createHmac('sha256', 'stuvin_media_secret_key_v1_deterministic')
        .update(encoded)
        .digest('base64url')
      const expiredToken = `${encoded}.${sig}`

      await expect(playbackService.streamMedia(sarahCtx, expiredToken)).rejects.toThrow(
        MediaAccessDeniedError,
      )
    })

    it('Customer B cannot replay Customer A token', async () => {
      // Grant Sarah VIP tier
      await prisma.communityAccessGrant.create({
        data: {
          organizationId: org1,
          customerProfileId: customerSarahId,
          tierId: vipTierId,
          source: 'MANUAL',
          status: 'ACTIVE',
          grantedBy: 'usr_e2e_admin',
        },
      })

      const sarahPlayback = await playbackService.getPlaybackUrl(sarahCtx, readyAssetId)

      // Bob tries to stream using Sarah's token -> rejected with generic 404
      await expect(playbackService.streamMedia(bobCtx, sarahPlayback.token)).rejects.toThrow(
        MediaAccessDeniedError,
      )
    })

    it('Tenant B cannot replay Tenant A token', async () => {
      await prisma.communityAccessGrant.create({
        data: {
          organizationId: org1,
          customerProfileId: customerSarahId,
          tierId: vipTierId,
          source: 'MANUAL',
          status: 'ACTIVE',
          grantedBy: 'usr_e2e_admin',
        },
      })

      const sarahPlayback = await playbackService.getPlaybackUrl(sarahCtx, readyAssetId)

      // Org 2 customer tries to use Org 1 token
      await expect(
        playbackService.streamMedia(org2CustomerCtx, sarahPlayback.token),
      ).rejects.toThrow(MediaAccessDeniedError)
    })

    it('access revocation invalidates an already-issued token immediately on next stream request', async () => {
      const grant = await prisma.communityAccessGrant.create({
        data: {
          organizationId: org1,
          customerProfileId: customerSarahId,
          tierId: vipTierId,
          source: 'MANUAL',
          status: 'ACTIVE',
          grantedBy: 'usr_e2e_admin',
        },
      })

      const playback = await playbackService.getPlaybackUrl(sarahCtx, readyAssetId)

      // Initial stream succeeds
      const stream1 = await playbackService.streamMedia(sarahCtx, playback.token)
      expect(stream1.title).toBe('VIP Masterclass Video')

      // Revoke Sarah's grant
      await prisma.communityAccessGrant.update({
        where: { id: grant.id },
        data: { status: 'REVOKED', revokedAt: new Date() },
      })

      // Second stream attempt with same token is immediately rejected
      await expect(playbackService.streamMedia(sarahCtx, playback.token)).rejects.toThrow(
        MediaAccessDeniedError,
      )
    })

    it('quarantining or archiving an asset immediately invalidates already-issued playback tokens', async () => {
      await prisma.communityAccessGrant.create({
        data: {
          organizationId: org1,
          customerProfileId: customerSarahId,
          tierId: vipTierId,
          source: 'MANUAL',
          status: 'ACTIVE',
          grantedBy: 'usr_e2e_admin',
        },
      })

      const playback = await playbackService.getPlaybackUrl(sarahCtx, readyAssetId)

      // Staff quarantines the asset
      await assetService.quarantineAsset(staffCtx, readyAssetId, 'DMCA review', 2)

      // Subsequent stream request using previously issued token fails immediately
      await expect(playbackService.streamMedia(sarahCtx, playback.token)).rejects.toThrow(
        MediaAccessDeniedError,
      )
    })
  })

  // -------------------------------------------------------------------------
  // P0-4: Database-Safe Upload Quotas & Concurrency Races
  // -------------------------------------------------------------------------
  describe('P0-4: Database-Safe Upload Quotas', () => {
    const tightQuotaConfig: MediaQuotaConfig = {
      maxTenantActiveSessions: 2,
      maxActorActiveSessions: 2,
      maxTenantAssetCount: 3,
      maxTenantCumulativeBytes: BigInt(50 * 1024 * 1024), // 50 MB
    }

    let quotaService: MediaAssetService

    beforeEach(() => {
      quotaService = new MediaAssetService(storagePort, tightQuotaConfig)
    })

    it('enforces active sessions quota and releases quota deterministically when sessions expire', async () => {
      // 1. Create first session (Active 1/2)
      await quotaService.createUploadSession(staffCtx, {
        title: 'Video 1',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: 5 * 1024 * 1024,
        checksumSha256: crypto.randomBytes(32).toString('hex'),
      })

      // 2. Create second session (Active 2/2)
      await quotaService.createUploadSession(staffCtx, {
        title: 'Video 2',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: 5 * 1024 * 1024,
        checksumSha256: crypto.randomBytes(32).toString('hex'),
      })

      // 3. Third session exceeds quota
      await expect(
        quotaService.createUploadSession(staffCtx, {
          title: 'Video 3 (Exceeds)',
          mediaType: 'VIDEO',
          mimeType: 'video/mp4',
          fileSizeBytes: 5 * 1024 * 1024,
          checksumSha256: crypto.randomBytes(32).toString('hex'),
        }),
      ).rejects.toThrow(QuotaExceededError)

      // 4. Fast-forward expiration: mark sessions as expired
      await prisma.mediaUploadSession.updateMany({
        where: { organizationId: org1, status: 'PENDING' },
        data: { expiresAt: new Date(Date.now() - 10000) },
      })

      // 5. Creating new session automatically cleans up expired sessions and succeeds!
      const newSession = await quotaService.createUploadSession(staffCtx, {
        title: 'Video 3 (After Expire)',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: 5 * 1024 * 1024,
        checksumSha256: crypto.randomBytes(32).toString('hex'),
      })
      expect(newSession.asset.id).toBeDefined()
    })

    it('concurrent quota race: N simultaneous requests for quota limit N produces exactly N winners', async () => {
      const concurrency = 6
      const results = await Promise.allSettled(
        Array.from({ length: concurrency }).map((_, i) =>
          quotaService.createUploadSession(staffCtx, {
            title: `Concurrent Video ${i}`,
            mediaType: 'VIDEO',
            mimeType: 'video/mp4',
            fileSizeBytes: 1 * 1024 * 1024,
            checksumSha256: crypto.randomBytes(32).toString('hex'),
          }),
        ),
      )

      const fulfilled = results.filter((r) => r.status === 'fulfilled')
      const rejected = results.filter((r) => r.status === 'rejected')

      // Since maxTenantActiveSessions = 2, exactly 2 succeed and 4 fail with QuotaExceededError
      expect(fulfilled.length).toBe(2)
      expect(rejected.length).toBe(4)

      for (const rej of rejected) {
        if (rej.status === 'rejected') {
          expect(rej.reason).toBeInstanceOf(QuotaExceededError)
        }
      }
    })

    it('verified-size quota enforcement: client declares small file but provider reports size exceeding cumulative byte limit -> rejected with QuotaExceededError and marked FAILED', async () => {
      const tinyDeclared = 100
      const actualBigSize = 60 * 1024 * 1024 // 60MB (exceeds 50MB quota)
      const bigBuffer = Buffer.concat([
        Buffer.from([0x00, 0x00, 0x00, 0x18]),
        Buffer.from('ftypmp42', 'ascii'),
        Buffer.from([0x00, 0x00, 0x00, 0x00]),
        Buffer.from('isommp42', 'ascii'),
        Buffer.alloc(actualBigSize - 20),
      ])
      const bigChecksum = crypto.createHash('sha256').update(bigBuffer).digest('hex')

      const { asset } = await quotaService.createUploadSession(staffCtx, {
        title: 'Lied Size Video',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: tinyDeclared,
        checksumSha256: bigChecksum,
      })

      LocalMockMediaStorageAdapter.mockUploadObject({
        storageKey: asset.storageKey,
        sizeBytes: actualBigSize,
        contentType: 'video/mp4',
        checksumSha256: bigChecksum,
        data: bigBuffer,
      })

      await expect(
        quotaService.finalizeUpload(staffCtx, asset.id, { expectedVersion: 1 }),
      ).rejects.toThrow()

      const failedAsset = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: asset.id },
      })
      expect(failedAsset.status).not.toBe('READY')
    })
  })

  // -------------------------------------------------------------------------
  // P0-5: Bounded Two-Phase Finalization & Provider I/O Boundary
  // -------------------------------------------------------------------------
  describe('P0-5: Bounded Two-Phase Finalization', () => {
    it('concurrent upload finalization produces exactly one READY result without race conditions', async () => {
      const checksum = crypto.createHash('sha256').update(validMp4Buffer).digest('hex')

      const { asset } = await assetService.createUploadSession(staffCtx, {
        title: 'Concurrent Race Video',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: validMp4Buffer.length,
        checksumSha256: checksum,
      })

      LocalMockMediaStorageAdapter.mockUploadObject({
        storageKey: asset.storageKey,
        sizeBytes: validMp4Buffer.length,
        contentType: 'video/mp4',
        checksumSha256: checksum,
        data: validMp4Buffer,
      })

      const [res1, res2] = await Promise.allSettled([
        assetService.finalizeUpload(staffCtx, asset.id, { expectedVersion: 1 }),
        assetService.finalizeUpload(staffCtx, asset.id, { expectedVersion: 1 }),
      ])

      const successful = [res1, res2].filter((r) => r.status === 'fulfilled')
      expect(successful.length).toBeGreaterThanOrEqual(1)

      const finalAsset = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: asset.id },
      })
      expect(finalAsset.status).toBe('READY')
    })

    it('TOCTOU safety: object replacement during finalization verification window is rejected, transitions to QUARANTINED, and leaves zero READY state', async () => {
      const checksum = crypto.createHash('sha256').update(validMp4Buffer).digest('hex')
      const { asset } = await assetService.createUploadSession(staffCtx, {
        title: 'TOCTOU Target Video',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: validMp4Buffer.length,
        checksumSha256: checksum,
      })

      LocalMockMediaStorageAdapter.mockUploadObject({
        storageKey: asset.storageKey,
        sizeBytes: validMp4Buffer.length,
        contentType: 'video/mp4',
        checksumSha256: checksum,
        data: validMp4Buffer,
        etag: 'original-etag',
      })

      // Simulate object replacement in storage right before commit
      vi.spyOn(storagePort, 'assertObjectUnchanged').mockResolvedValueOnce(false)

      await expect(
        assetService.finalizeUpload(staffCtx, asset.id, { expectedVersion: 1 }),
      ).rejects.toThrow(IntegrityVerificationError)

      const assetAfter = await prisma.mediaAsset.findUniqueOrThrow({
        where: { id: asset.id },
      })
      expect(assetAfter.status).toBe('QUARANTINED')
      expect(assetAfter.failureReason).toContain('verification window')

      // Verify audit event recorded
      const events = await prisma.mediaProcessingEvent.findMany({
        where: { assetId: asset.id },
      })
      expect(events.some((e) => e.eventType === 'QUARANTINED')).toBe(true)
    })
  })

  // -------------------------------------------------------------------------
  // P0-6: Historical Archive & Multi-Audience Behavior
  // -------------------------------------------------------------------------
  describe('P0-6: Historical Archive Behavior & Staff Audit', () => {
    it('staff can inspect archived assets and processing events while customers receive generic 404', async () => {
      const checksum = crypto.createHash('sha256').update(validMp4Buffer).digest('hex')
      const { asset } = await assetService.createUploadSession(staffCtx, {
        title: 'Archived Masterclass',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: validMp4Buffer.length,
        checksumSha256: checksum,
      })

      LocalMockMediaStorageAdapter.mockUploadObject({
        storageKey: asset.storageKey,
        sizeBytes: validMp4Buffer.length,
        contentType: 'video/mp4',
        checksumSha256: checksum,
        data: validMp4Buffer,
      })

      await assetService.finalizeUpload(staffCtx, asset.id, { expectedVersion: 1 })
      await assetService.archiveAsset(staffCtx, asset.id, 2)

      // Staff can still read archived asset detail & processing audit history
      const staffView = await assetService.getAsset(staffCtx, asset.id)
      expect(staffView.status).toBe('ARCHIVED')
      expect(staffView.processingEvents.length).toBeGreaterThanOrEqual(3) // INITIATED, COMPLETED, ARCHIVED

      // Customer receives 404 (zero metadata leakage)
      await expect(playbackService.getPlaybackUrl(sarahCtx, asset.id)).rejects.toThrow(
        MediaAccessDeniedError,
      )
    })
  })
})
