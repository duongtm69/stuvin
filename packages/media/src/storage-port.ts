import crypto from 'node:crypto'
import {
  S3Client,
  GetObjectCommand,
  HeadObjectCommand,
  CopyObjectCommand,
  DeleteObjectCommand,
  PutObjectCommand,
} from '@aws-sdk/client-s3'
import { getSignedUrl } from '@aws-sdk/s3-request-presigner'
import {
  type SignedUploadUrlResult,
  type SignedPlaybackUrlResult,
  type PlaybackTokenPayload,
  type VerifiedObjectMetadata,
  StorageConfigurationError,
  ChecksumMismatchError,
  FileSizeBytesExceededError,
  IntegrityVerificationError,
} from './types'
import { assertContentIntegrity } from './policies'

export interface MediaStoragePort {
  readonly providerName: 'LOCAL_MOCK' | 'R2' | 'S3'

  generateSignedUploadUrl(params: {
    storageKey: string
    mimeType: string
    maxSizeBytes: number
    expiresInSeconds?: number | undefined
    checksumSha256?: string | undefined
  }): Promise<SignedUploadUrlResult>

  generateSignedPlaybackToken(params: {
    tokenId: string
    storageKey: string
    assetId: string
    organizationId: string
    viewerId: string // customerProfileId
    assetVersion: number
    accessTierId?: string | null | undefined
    expiresInSeconds?: number | undefined
  }): Promise<SignedPlaybackUrlResult>

  verifyPlaybackToken(token: string): {
    valid: boolean
    payload?: PlaybackTokenPayload | undefined
    error?: string | undefined
  }

  verifyObject(params: {
    storageKey: string
    expectedChecksumSha256: string
    expectedMimeType: string
    expectedSizeBytes: number
  }): Promise<VerifiedObjectMetadata>

  quarantineObject(params: {
    storageKey: string
    reason: string
  }): Promise<{ quarantinedKey: string }>

  deleteObject(storageKey: string): Promise<void>

  getStreamBuffer(storageKey: string): Promise<Buffer | null>

  assertObjectUnchanged(params: {
    storageKey: string
    expectedEtag?: string | undefined
    expectedVersionId?: string | undefined
    expectedChecksumSha256?: string | undefined
  }): Promise<boolean>
}

// -------------------------------------------------------------------------
// Local Mock Storage Adapter (Development & Testing Only)
// -------------------------------------------------------------------------

export class LocalMockMediaStorageAdapter implements MediaStoragePort {
  readonly providerName = 'LOCAL_MOCK' as const

  private static objects = new Map<
    string,
    {
      sizeBytes: number
      contentType: string
      checksumSha256: string
      data?: Buffer | undefined
      lastModified: Date
      etag: string
      versionId: string
      quarantined?: boolean | undefined
      quarantineReason?: string | undefined
    }
  >()

  private signingSecret: string

  constructor(signingSecret = 'stuvin_media_secret_key_v1_deterministic') {
    this.signingSecret = signingSecret
  }

  /**
   * Helper for tests to simulate a completed upload.
   */
  static mockUploadObject(params: {
    storageKey: string
    sizeBytes: number
    contentType: string
    checksumSha256: string
    data?: Buffer | undefined
    etag?: string | undefined
    versionId?: string | undefined
  }) {
    const entry: {
      sizeBytes: number
      contentType: string
      checksumSha256: string
      data?: Buffer | undefined
      lastModified: Date
      etag: string
      versionId: string
      quarantined?: boolean | undefined
      quarantineReason?: string | undefined
    } = {
      sizeBytes: params.sizeBytes,
      contentType: params.contentType,
      checksumSha256: params.checksumSha256,
      lastModified: new Date(),
      etag: params.etag ?? `mock-etag-${crypto.randomBytes(8).toString('hex')}`,
      versionId: params.versionId ?? `mock-vid-${Date.now()}`,
    }
    if (params.data !== undefined) {
      entry.data = params.data
    }
    LocalMockMediaStorageAdapter.objects.set(params.storageKey, entry)
  }

  static clearMockStorage() {
    LocalMockMediaStorageAdapter.objects.clear()
  }

  static getMockObject(storageKey: string) {
    return LocalMockMediaStorageAdapter.objects.get(storageKey)
  }

  async generateSignedUploadUrl(params: {
    storageKey: string
    mimeType: string
    maxSizeBytes: number
    expiresInSeconds?: number | undefined
    checksumSha256?: string | undefined
  }): Promise<SignedUploadUrlResult> {
    const expiresInSeconds = params.expiresInSeconds ?? 3600
    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000)

    const signature = crypto
      .createHmac('sha256', this.signingSecret)
      .update(`${params.storageKey}:${params.mimeType}:${expiresAt.getTime()}`)
      .digest('hex')

    const uploadUrl = `/api/media/mock-upload?key=${encodeURIComponent(
      params.storageKey,
    )}&sig=${signature}&exp=${expiresAt.getTime()}`

    return {
      uploadUrl,
      storageKey: params.storageKey,
      expiresAt,
      expectedChecksumSha256: params.checksumSha256 ?? undefined,
    }
  }

  async generateSignedPlaybackToken(params: {
    tokenId: string
    storageKey: string
    assetId: string
    organizationId: string
    viewerId: string
    assetVersion: number
    accessTierId?: string | null | undefined
    expiresInSeconds?: number | undefined
  }): Promise<SignedPlaybackUrlResult> {
    const expiresInSeconds = params.expiresInSeconds ?? 900 // 15 minutes default
    const now = Date.now()
    const expiresAt = new Date(now + expiresInSeconds * 1000)

    const payload: PlaybackTokenPayload = {
      tokenId: params.tokenId,
      organizationId: params.organizationId,
      assetId: params.assetId,
      viewerId: params.viewerId,
      assetVersion: params.assetVersion,
      issuedAt: now,
      expiresAt: expiresAt.getTime(),
      accessTierId: params.accessTierId ?? null,
    }

    const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url')
    const signature = crypto
      .createHmac('sha256', this.signingSecret)
      .update(encodedPayload)
      .digest('base64url')

    const token = `${encodedPayload}.${signature}`
    const playbackUrl = `/api/portal/media/stream/${token}`

    return {
      playbackUrl,
      token,
      expiresAt,
    }
  }

  verifyPlaybackToken(token: string): {
    valid: boolean
    payload?: PlaybackTokenPayload | undefined
    error?: string | undefined
  } {
    try {
      const parts = token.split('.')
      if (parts.length !== 2) {
        return { valid: false, error: 'Malformed token structure' }
      }

      const encodedPayload = parts[0]
      const receivedSig = parts[1]
      if (!encodedPayload || !receivedSig) {
        return { valid: false, error: 'Empty token parts' }
      }

      const expectedSig = crypto
        .createHmac('sha256', this.signingSecret)
        .update(encodedPayload)
        .digest('base64url')

      const receivedBuf = Buffer.from(receivedSig, 'utf8')
      const expectedBuf = Buffer.from(expectedSig, 'utf8')

      if (
        receivedBuf.length !== expectedBuf.length ||
        !crypto.timingSafeEqual(receivedBuf, expectedBuf)
      ) {
        return { valid: false, error: 'Invalid token signature' }
      }

      const raw = JSON.parse(
        Buffer.from(encodedPayload, 'base64url').toString('utf8'),
      ) as Partial<PlaybackTokenPayload>

      if (
        !raw.tokenId ||
        !raw.organizationId ||
        !raw.assetId ||
        !raw.viewerId ||
        typeof raw.assetVersion !== 'number' ||
        typeof raw.issuedAt !== 'number' ||
        typeof raw.expiresAt !== 'number'
      ) {
        return { valid: false, error: 'Missing required token claims' }
      }

      if (Date.now() > raw.expiresAt) {
        return { valid: false, error: 'Token expired' }
      }

      return {
        valid: true,
        payload: raw as PlaybackTokenPayload,
      }
    } catch {
      return { valid: false, error: 'Failed to parse token' }
    }
  }

  async verifyObject(params: {
    storageKey: string
    expectedChecksumSha256: string
    expectedMimeType: string
    expectedSizeBytes: number
  }): Promise<VerifiedObjectMetadata> {
    const obj = LocalMockMediaStorageAdapter.objects.get(params.storageKey)
    if (!obj || obj.quarantined) {
      throw new IntegrityVerificationError(
        `Storage object "${params.storageKey}" was not found or has been quarantined.`,
      )
    }

    if (obj.sizeBytes !== params.expectedSizeBytes) {
      throw new FileSizeBytesExceededError(
        `Server-observed size (${obj.sizeBytes} bytes) does not match expected size (${params.expectedSizeBytes} bytes).`,
      )
    }

    // Verify SHA-256 Checksum
    let observedChecksum = obj.checksumSha256
    if (obj.data) {
      observedChecksum = crypto.createHash('sha256').update(obj.data).digest('hex')
      // Perform Magic Byte Sniffing
      assertContentIntegrity(params.expectedMimeType, obj.data)
    }

    if (observedChecksum.toLowerCase() !== params.expectedChecksumSha256.toLowerCase()) {
      throw new ChecksumMismatchError(
        `Server-observed checksum (${observedChecksum}) does not match expected checksum (${params.expectedChecksumSha256}).`,
      )
    }

    return {
      storageKey: params.storageKey,
      sizeBytes: obj.sizeBytes,
      mimeType: params.expectedMimeType,
      checksumSha256: observedChecksum,
      etag: obj.etag,
      versionId: obj.versionId,
      lastModified: obj.lastModified,
      buffer: obj.data ?? undefined,
    }
  }

  async quarantineObject(params: {
    storageKey: string
    reason: string
  }): Promise<{ quarantinedKey: string }> {
    const obj = LocalMockMediaStorageAdapter.objects.get(params.storageKey)
    const quarantinedKey = `quarantine/${params.storageKey}`
    if (obj) {
      obj.quarantined = true
      obj.quarantineReason = params.reason
      LocalMockMediaStorageAdapter.objects.delete(params.storageKey)
      LocalMockMediaStorageAdapter.objects.set(quarantinedKey, obj)
    }
    return { quarantinedKey }
  }

  async deleteObject(storageKey: string): Promise<void> {
    LocalMockMediaStorageAdapter.objects.delete(storageKey)
  }

  async getStreamBuffer(storageKey: string): Promise<Buffer | null> {
    const obj = LocalMockMediaStorageAdapter.objects.get(storageKey)
    if (!obj || obj.quarantined) return null
    return obj.data ?? Buffer.from('MOCK_STREAM_BINARY_CONTENT')
  }

  async assertObjectUnchanged(params: {
    storageKey: string
    expectedEtag?: string | undefined
    expectedVersionId?: string | undefined
    expectedChecksumSha256?: string | undefined
  }): Promise<boolean> {
    const obj = LocalMockMediaStorageAdapter.objects.get(params.storageKey)
    if (!obj || obj.quarantined) return false
    if (params.expectedEtag && obj.etag !== params.expectedEtag) return false
    if (params.expectedVersionId && obj.versionId !== params.expectedVersionId) return false
    if (
      params.expectedChecksumSha256 &&
      obj.checksumSha256.toLowerCase() !== params.expectedChecksumSha256.toLowerCase()
    ) {
      return false
    }
    return true
  }
}

// -------------------------------------------------------------------------
// Production S3 / Cloudflare R2 Media Storage Adapter
// -------------------------------------------------------------------------

export interface S3R2Config {
  bucketName: string
  accountId?: string | undefined
  accessKeyId: string
  secretAccessKey: string
  endpoint?: string | undefined
  region?: string | undefined
  signingSecret: string
}

export class S3R2MediaStorageAdapter implements MediaStoragePort {
  readonly providerName = 'R2' as const
  private s3Client: S3Client
  private bucketName: string
  private signingSecret: string

  constructor(config: S3R2Config) {
    if (!config.bucketName || !config.accessKeyId || !config.secretAccessKey) {
      throw new StorageConfigurationError(
        'S3/R2 storage adapter requires bucketName, accessKeyId, and secretAccessKey.',
      )
    }

    const endpoint =
      config.endpoint ||
      (config.accountId
        ? `https://${config.accountId}.r2.cloudflarestorage.com`
        : undefined)

    this.bucketName = config.bucketName
    this.signingSecret = config.signingSecret || 'stuvin_production_media_secret'

    if (endpoint) {
      this.s3Client = new S3Client({
        region: config.region || 'auto',
        endpoint,
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
        forcePathStyle: true,
      })
    } else {
      this.s3Client = new S3Client({
        region: config.region || 'auto',
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
      })
    }
  }

  async generateSignedUploadUrl(params: {
    storageKey: string
    mimeType: string
    maxSizeBytes: number
    expiresInSeconds?: number | undefined
    checksumSha256?: string | undefined
  }): Promise<SignedUploadUrlResult> {
    const expiresInSeconds = params.expiresInSeconds ?? 3600
    const expiresAt = new Date(Date.now() + expiresInSeconds * 1000)

    const command = new PutObjectCommand({
      Bucket: this.bucketName,
      Key: params.storageKey,
      ContentType: params.mimeType,
      ContentLength: params.maxSizeBytes,
    })

    const uploadUrl = await getSignedUrl(this.s3Client, command, {
      expiresIn: expiresInSeconds,
    })

    return {
      uploadUrl,
      storageKey: params.storageKey,
      expiresAt,
      expectedChecksumSha256: params.checksumSha256 ?? undefined,
    }
  }

  async generateSignedPlaybackToken(params: {
    tokenId: string
    storageKey: string
    assetId: string
    organizationId: string
    viewerId: string
    assetVersion: number
    accessTierId?: string | null | undefined
    expiresInSeconds?: number | undefined
  }): Promise<SignedPlaybackUrlResult> {
    const expiresInSeconds = params.expiresInSeconds ?? 900 // 15 mins default
    const now = Date.now()
    const expiresAt = new Date(now + expiresInSeconds * 1000)

    const payload: PlaybackTokenPayload = {
      tokenId: params.tokenId,
      organizationId: params.organizationId,
      assetId: params.assetId,
      viewerId: params.viewerId,
      assetVersion: params.assetVersion,
      issuedAt: now,
      expiresAt: expiresAt.getTime(),
      accessTierId: params.accessTierId ?? null,
    }

    const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url')
    const signature = crypto
      .createHmac('sha256', this.signingSecret)
      .update(encodedPayload)
      .digest('base64url')

    const token = `${encodedPayload}.${signature}`
    const playbackUrl = `/api/portal/media/stream/${token}`

    return {
      playbackUrl,
      token,
      expiresAt,
    }
  }

  verifyPlaybackToken(token: string): {
    valid: boolean
    payload?: PlaybackTokenPayload | undefined
    error?: string | undefined
  } {
    try {
      const parts = token.split('.')
      if (parts.length !== 2) return { valid: false, error: 'Malformed token structure' }

      const [encodedPayload, receivedSig] = parts
      if (!encodedPayload || !receivedSig) return { valid: false, error: 'Empty token parts' }

      const expectedSig = crypto
        .createHmac('sha256', this.signingSecret)
        .update(encodedPayload)
        .digest('base64url')

      const receivedBuf = Buffer.from(receivedSig, 'utf8')
      const expectedBuf = Buffer.from(expectedSig, 'utf8')

      if (
        receivedBuf.length !== expectedBuf.length ||
        !crypto.timingSafeEqual(receivedBuf, expectedBuf)
      ) {
        return { valid: false, error: 'Invalid token signature' }
      }

      const raw = JSON.parse(
        Buffer.from(encodedPayload, 'base64url').toString('utf8'),
      ) as Partial<PlaybackTokenPayload>

      if (
        !raw.tokenId ||
        !raw.organizationId ||
        !raw.assetId ||
        !raw.viewerId ||
        typeof raw.assetVersion !== 'number' ||
        typeof raw.issuedAt !== 'number' ||
        typeof raw.expiresAt !== 'number'
      ) {
        return { valid: false, error: 'Missing required token claims' }
      }

      if (Date.now() > raw.expiresAt) {
        return { valid: false, error: 'Token expired' }
      }

      return {
        valid: true,
        payload: raw as PlaybackTokenPayload,
      }
    } catch {
      return { valid: false, error: 'Failed to parse token' }
    }
  }

  async verifyObject(params: {
    storageKey: string
    expectedChecksumSha256: string
    expectedMimeType: string
    expectedSizeBytes: number
  }): Promise<VerifiedObjectMetadata> {
    try {
      // 1. Get HEAD metadata
      const head = await this.s3Client.send(
        new HeadObjectCommand({
          Bucket: this.bucketName,
          Key: params.storageKey,
        }),
      )

      const sizeBytes = Number(head.ContentLength ?? 0)
      if (sizeBytes !== params.expectedSizeBytes) {
        throw new FileSizeBytesExceededError(
          `Server-observed size (${sizeBytes} bytes) does not match expected size (${params.expectedSizeBytes} bytes).`,
        )
      }

      // 2. Fetch object bytes to compute SHA-256 and perform magic byte sniffing
      const getRes = await this.s3Client.send(
        new GetObjectCommand({
          Bucket: this.bucketName,
          Key: params.storageKey,
        }),
      )

      if (!getRes.Body) {
        throw new IntegrityVerificationError('Failed to read object stream from storage.')
      }

      const byteChunks: Uint8Array[] = []
      // @ts-expect-error async iterator over body stream
      for await (const chunk of getRes.Body) {
        byteChunks.push(chunk)
      }
      const fullBuffer = Buffer.concat(byteChunks)

      // Verify SHA-256
      const observedChecksum = crypto.createHash('sha256').update(fullBuffer).digest('hex')
      if (observedChecksum.toLowerCase() !== params.expectedChecksumSha256.toLowerCase()) {
        throw new ChecksumMismatchError(
          `Server-observed SHA-256 (${observedChecksum}) does not match expected checksum (${params.expectedChecksumSha256}).`,
        )
      }

      // Content Sniffing
      assertContentIntegrity(params.expectedMimeType, fullBuffer)

      return {
        storageKey: params.storageKey,
        sizeBytes,
        mimeType: params.expectedMimeType,
        checksumSha256: observedChecksum,
        etag: head.ETag ? head.ETag.replace(/"/g, '') : undefined,
        versionId: head.VersionId ?? undefined,
        lastModified: head.LastModified ?? undefined,
        buffer: fullBuffer,
      }
    } catch (err) {
      if (
        err instanceof ChecksumMismatchError ||
        err instanceof FileSizeBytesExceededError ||
        err instanceof IntegrityVerificationError
      ) {
        throw err
      }
      throw new IntegrityVerificationError(
        `Failed to verify object from storage: ${err instanceof Error ? err.message : 'Unknown error'}`,
      )
    }
  }

  async quarantineObject(params: {
    storageKey: string
    reason: string
  }): Promise<{ quarantinedKey: string }> {
    const quarantinedKey = `quarantine/${params.storageKey}`
    await this.s3Client.send(
      new CopyObjectCommand({
        Bucket: this.bucketName,
        CopySource: `${this.bucketName}/${params.storageKey}`,
        Key: quarantinedKey,
        Metadata: {
          'quarantine-reason': params.reason,
          'quarantined-at': new Date().toISOString(),
        },
        MetadataDirective: 'REPLACE',
      }),
    )

    await this.s3Client.send(
      new DeleteObjectCommand({
        Bucket: this.bucketName,
        Key: params.storageKey,
      }),
    )

    return { quarantinedKey }
  }

  async deleteObject(storageKey: string): Promise<void> {
    await this.s3Client.send(
      new DeleteObjectCommand({
        Bucket: this.bucketName,
        Key: storageKey,
      }),
    )
  }

  async getStreamBuffer(storageKey: string): Promise<Buffer | null> {
    try {
      const getRes = await this.s3Client.send(
        new GetObjectCommand({
          Bucket: this.bucketName,
          Key: storageKey,
        }),
      )
      const byteChunks: Uint8Array[] = []
      for await (const chunk of getRes.Body as AsyncIterable<Uint8Array>) {
        byteChunks.push(chunk)
      }
      return Buffer.concat(byteChunks)
    } catch {
      return null
    }
  }

  async assertObjectUnchanged(params: {
    storageKey: string
    expectedEtag?: string | undefined
    expectedVersionId?: string | undefined
    expectedChecksumSha256?: string | undefined
  }): Promise<boolean> {
    try {
      const head = await this.s3Client.send(
        new HeadObjectCommand({
          Bucket: this.bucketName,
          Key: params.storageKey,
        }),
      )
      if (params.expectedEtag && head.ETag?.replace(/"/g, '') !== params.expectedEtag) {
        return false
      }
      if (params.expectedVersionId && head.VersionId !== params.expectedVersionId) {
        return false
      }
      return true
    } catch {
      return false
    }
  }
}

// -------------------------------------------------------------------------
// Storage Adapter Factory with Strict Production Fail-Closed Policy
// -------------------------------------------------------------------------

export function createMediaStorageAdapter(options?: {
  forceLocal?: boolean | undefined
}): MediaStoragePort {
  const isE2E = process.env.E2E_TEST === 'true' || process.env.NEXT_PUBLIC_E2E === 'true'
  const isProduction = process.env.NODE_ENV === 'production' && !isE2E
  const isTest = process.env.NODE_ENV === 'test' || isE2E

  if (isProduction) {
    // When NODE_ENV=production (and not in E2E testing), LocalMock is strictly forbidden, even if MEDIA_STORAGE_DRIVER=local
    const r2Bucket = process.env.STORAGE_R2_BUCKET_NAME || process.env.S3_BUCKET_NAME
    const r2AccessKey = process.env.STORAGE_R2_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID
    const r2SecretKey =
      process.env.STORAGE_R2_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY
    const r2AccountId = process.env.STORAGE_R2_ACCOUNT_ID
    const r2Endpoint = process.env.STORAGE_R2_ENDPOINT || process.env.S3_ENDPOINT
    const r2Region = process.env.STORAGE_R2_REGION || process.env.AWS_REGION || 'auto'
    const signingSecret = process.env.MEDIA_SIGNING_SECRET

    if (!r2Bucket || !r2AccessKey || !r2SecretKey) {
      throw new StorageConfigurationError(
        'Production media storage requires STORAGE_R2_* or S3_* configuration. LocalMockMediaStorageAdapter is strictly forbidden in production.',
      )
    }

    if (!signingSecret) {
      throw new StorageConfigurationError(
        'Production media storage requires MEDIA_SIGNING_SECRET to be configured. Insecure fallback credentials are strictly forbidden.',
      )
    }

    return new S3R2MediaStorageAdapter({
      bucketName: r2Bucket,
      accessKeyId: r2AccessKey,
      secretAccessKey: r2SecretKey,
      accountId: r2AccountId ?? undefined,
      endpoint: r2Endpoint ?? undefined,
      region: r2Region ?? undefined,
      signingSecret,
    })
  }

  // Development & Testing environments:
  const signingSecret =
    process.env.MEDIA_SIGNING_SECRET || 'stuvin_media_secret_key_v1_deterministic'

  // If in test or forceLocal or explicitly set to local driver
  if (isTest || options?.forceLocal || process.env.MEDIA_STORAGE_DRIVER === 'local') {
    if (isProduction) {
      throw new StorageConfigurationError(
        'LocalMockMediaStorageAdapter is strictly forbidden in production environments.',
      )
    }
    return new LocalMockMediaStorageAdapter(signingSecret)
  }

  const r2Bucket = process.env.STORAGE_R2_BUCKET_NAME || process.env.S3_BUCKET_NAME
  const r2AccessKey = process.env.STORAGE_R2_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID
  const r2SecretKey =
    process.env.STORAGE_R2_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY

  if (r2Bucket && r2AccessKey && r2SecretKey) {
    return new S3R2MediaStorageAdapter({
      bucketName: r2Bucket,
      accessKeyId: r2AccessKey,
      secretAccessKey: r2SecretKey,
      accountId: process.env.STORAGE_R2_ACCOUNT_ID ?? undefined,
      endpoint: process.env.STORAGE_R2_ENDPOINT || process.env.S3_ENDPOINT || undefined,
      region: process.env.STORAGE_R2_REGION || process.env.AWS_REGION || 'auto',
      signingSecret,
    })
  }

  return new LocalMockMediaStorageAdapter(signingSecret)
}

export interface CloudflareR2UploadOptions {
  buffer: Buffer
  storageKey: string
  contentType: string
}

export interface CloudflareR2UploadResult {
  url: string
  key: string
  provider: 'cloudflare-r2' | 'local'
}

export async function uploadToCloudflareR2(
  options: CloudflareR2UploadOptions,
): Promise<CloudflareR2UploadResult> {
  const r2Bucket =
    process.env.R2_BUCKET_NAME ||
    process.env.STORAGE_R2_BUCKET_NAME ||
    process.env.S3_BUCKET_NAME ||
    'stuvin-uploads'

  const r2AccessKey =
    process.env.R2_ACCESS_KEY_ID ||
    process.env.STORAGE_R2_ACCESS_KEY_ID ||
    process.env.AWS_ACCESS_KEY_ID

  const r2SecretKey =
    process.env.R2_SECRET_ACCESS_KEY ||
    process.env.STORAGE_R2_SECRET_ACCESS_KEY ||
    process.env.AWS_SECRET_ACCESS_KEY

  const r2AccountId =
    process.env.R2_ACCOUNT_ID ||
    process.env.STORAGE_R2_ACCOUNT_ID

  const r2PublicUrl =
    process.env.R2_PUBLIC_URL ||
    process.env.STORAGE_R2_PUBLIC_URL

  const r2Endpoint =
    process.env.R2_ENDPOINT ||
    process.env.STORAGE_R2_ENDPOINT ||
    (r2AccountId ? `https://${r2AccountId}.r2.cloudflarestorage.com` : undefined)

  // 1. If Cloudflare R2 credentials are configured, upload to R2
  if (r2Endpoint && r2AccessKey && r2SecretKey) {
    const s3Client = new S3Client({
      region: process.env.R2_REGION || process.env.STORAGE_R2_REGION || 'auto',
      endpoint: r2Endpoint,
      credentials: {
        accessKeyId: r2AccessKey,
        secretAccessKey: r2SecretKey,
      },
      forcePathStyle: true,
    })

    await s3Client.send(
      new PutObjectCommand({
        Bucket: r2Bucket,
        Key: options.storageKey,
        Body: options.buffer,
        ContentType: options.contentType,
        CacheControl: 'public, max-age=31536000',
      }),
    )

    const publicUrl = r2PublicUrl
      ? `${r2PublicUrl.replace(/\/$/, '')}/${options.storageKey}`
      : `https://${r2Bucket}.${r2AccountId}.r2.cloudflarestorage.com/${options.storageKey}`

    return {
      url: publicUrl,
      key: options.storageKey,
      provider: 'cloudflare-r2',
    }
  }

  // 2. Production safety check
  if (process.env.NODE_ENV === 'production') {
    throw new StorageConfigurationError(
      'Cloudflare R2 storage credentials (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY) must be configured in production.',
    )
  }

  // 3. Development local filesystem fallback
  const fs = await import('node:fs/promises')
  const path = await import('node:path')
  const uploadsDir = path.join(process.cwd(), 'public', 'uploads', path.dirname(options.storageKey))
  await fs.mkdir(uploadsDir, { recursive: true })
  const filePath = path.join(process.cwd(), 'public', 'uploads', options.storageKey)
  await fs.writeFile(filePath, options.buffer)

  return {
    url: `/uploads/${options.storageKey}`,
    key: options.storageKey,
    provider: 'local',
  }
}

export interface CloudflareR2DeleteOptions {
  storageKey: string
}

export interface CloudflareR2DeleteResult {
  success: boolean
  key: string
  provider: 'cloudflare-r2' | 'local' | 'noop'
}

/**
 * Extracts storage key from an R2 public URL, cloudflarestorage endpoint,
 * local upload URL, or direct relative path.
 * Returns null if the URL does not belong to the storage provider or cannot be parsed.
 */
export function extractStorageKeyFromUrl(urlOrPath: string | null | undefined): string | null {
  if (!urlOrPath || typeof urlOrPath !== 'string') return null
  const trimmed = urlOrPath.trim()
  if (!trimmed) return null

  // 1. Direct storage key starting with logos/ or assets/
  if (trimmed.startsWith('logos/') || trimmed.startsWith('assets/')) {
    return trimmed
  }

  // 2. Local uploads fallback (/uploads/logos/...)
  if (trimmed.startsWith('/uploads/')) {
    return trimmed.replace(/^\/uploads\//, '')
  }

  try {
    const parsed = new URL(trimmed)
    const r2PublicUrl = process.env.R2_PUBLIC_URL || process.env.STORAGE_R2_PUBLIC_URL
    const r2AccountId = process.env.R2_ACCOUNT_ID || process.env.STORAGE_R2_ACCOUNT_ID
    const r2Bucket = process.env.R2_BUCKET_NAME || process.env.STORAGE_R2_BUCKET_NAME

    const isR2Host =
      (r2PublicUrl && trimmed.startsWith(r2PublicUrl)) ||
      (r2AccountId && parsed.hostname.includes(r2AccountId)) ||
      (r2Bucket && parsed.hostname.includes(r2Bucket)) ||
      parsed.hostname.endsWith('.r2.dev') ||
      parsed.hostname.endsWith('.r2.cloudflarestorage.com')

    let pathname = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''))
    if (pathname.startsWith('uploads/')) {
      pathname = pathname.replace(/^uploads\//, '')
    }

    if (isR2Host || pathname.startsWith('logos/') || pathname.startsWith('assets/')) {
      return pathname || null
    }

    return null
  } catch {
    const cleaned = trimmed.replace(/^\/+/, '')
    if (cleaned.startsWith('uploads/')) {
      return cleaned.replace(/^uploads\//, '')
    }
    if (cleaned.startsWith('logos/') || cleaned.startsWith('assets/')) {
      return cleaned
    }
    return null
  }
}

export async function deleteFromCloudflareR2(
  options: CloudflareR2DeleteOptions,
): Promise<CloudflareR2DeleteResult> {
  const r2Bucket =
    process.env.R2_BUCKET_NAME ||
    process.env.STORAGE_R2_BUCKET_NAME ||
    process.env.S3_BUCKET_NAME ||
    'stuvin-uploads'

  const r2AccessKey =
    process.env.R2_ACCESS_KEY_ID ||
    process.env.STORAGE_R2_ACCESS_KEY_ID ||
    process.env.AWS_ACCESS_KEY_ID

  const r2SecretKey =
    process.env.R2_SECRET_ACCESS_KEY ||
    process.env.STORAGE_R2_SECRET_ACCESS_KEY ||
    process.env.AWS_SECRET_ACCESS_KEY

  const r2AccountId =
    process.env.R2_ACCOUNT_ID ||
    process.env.STORAGE_R2_ACCOUNT_ID

  const r2Endpoint =
    process.env.R2_ENDPOINT ||
    process.env.STORAGE_R2_ENDPOINT ||
    (r2AccountId ? `https://${r2AccountId}.r2.cloudflarestorage.com` : undefined)

  // 1. If Cloudflare R2 credentials are configured, delete from R2
  if (r2Endpoint && r2AccessKey && r2SecretKey) {
    const s3Client = new S3Client({
      region: process.env.R2_REGION || process.env.STORAGE_R2_REGION || 'auto',
      endpoint: r2Endpoint,
      credentials: {
        accessKeyId: r2AccessKey,
        secretAccessKey: r2SecretKey,
      },
      forcePathStyle: true,
    })

    await s3Client.send(
      new DeleteObjectCommand({
        Bucket: r2Bucket,
        Key: options.storageKey,
      }),
    )

    return {
      success: true,
      key: options.storageKey,
      provider: 'cloudflare-r2',
    }
  }

  // 2. Production safety check
  if (process.env.NODE_ENV === 'production') {
    throw new StorageConfigurationError(
      'Cloudflare R2 storage credentials (R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY) must be configured in production.',
    )
  }

  // 3. Development local filesystem fallback
  try {
    const fs = await import('node:fs/promises')
    const path = await import('node:path')
    const filePath = path.join(process.cwd(), 'public', 'uploads', options.storageKey)
    await fs.unlink(filePath).catch(() => {})
    return {
      success: true,
      key: options.storageKey,
      provider: 'local',
    }
  } catch {
    return {
      success: true,
      key: options.storageKey,
      provider: 'noop',
    }
  }
}
