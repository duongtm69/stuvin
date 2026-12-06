import { withTenantContext } from '@stuvin/db'
import crypto from 'node:crypto'
import {
  type TenantContext,
  MediaAssetNotFoundError,
  MediaAccessDeniedError,
} from './types'
import { type MediaStoragePort } from './storage-port'
import { CommunityAccessEvaluatorService } from '@stuvin/community'

import { canReadMediaAsset, matchesMediaAudience, mediaAssetAudienceInclude, type MediaAssetWithAudience } from './media-access-policy'

export class MediaPlaybackService {
  private readonly evaluator: CommunityAccessEvaluatorService

  constructor(private readonly storagePort: MediaStoragePort) {
    this.evaluator = new CommunityAccessEvaluatorService()
  }

  private async getCustomerTierSet(ctx: TenantContext): Promise<Set<string>> {
    const customerProfileId = ctx.customerProfileId
    if (!customerProfileId) throw new MediaAccessDeniedError()
    return withTenantContext(ctx.organizationId, async (tx) => {
      const customer = await tx.customerProfile.findFirst({
        where: { id: customerProfileId, organizationId: ctx.organizationId, status: 'ACTIVE', deletedAt: null },
        select: { id: true },
      })
      if (!customer) throw new MediaAccessDeniedError()
      const { matchedTierIds } = await this.evaluator.evaluateCustomerTiers(ctx, customerProfileId, tx)
      return new Set(matchedTierIds)
    })
  }

  private assetMetadata(asset: MediaAssetWithAudience) {
    const { collectionItems, postAttachments, ...metadata } = asset
    void collectionItems
    void postAttachments
    return metadata
  }

  /**
   * Generates a short-lived signed playback token and URL with full claims.
   * Dynamically re-evaluates CommunityAccessTier eligibility on every request.
   */
  async getPlaybackUrl(ctx: TenantContext, assetId: string) {
    const { organizationId, customerProfileId, isStaff } = ctx
    const viewerId = customerProfileId || ctx.staffProfileId || ctx.userId || 'staff_viewer'

    const asset = await withTenantContext(organizationId, (db) => db.mediaAsset.findFirst({
      where: { id: assetId, organizationId, deletedAt: null },
      include: mediaAssetAudienceInclude,
    }))

    if (!asset) {
      throw new MediaAssetNotFoundError()
    }

    // Staff bypasses member tier check
    if (isStaff) {
      const tokenId = crypto.randomUUID()
      const signed = await this.storagePort.generateSignedPlaybackToken({
        tokenId,
        storageKey: asset.storageKey,
        assetId: asset.id,
        organizationId,
        viewerId,
        assetVersion: asset.version,
        accessTierId: asset.accessTierId,
        expiresInSeconds: 900,
      })
      return {
        playbackUrl: signed.playbackUrl,
        token: signed.token,
        expiresAt: signed.expiresAt,
        asset: {
          id: asset.id,
          title: asset.title,
          description: asset.description,
          mediaType: asset.mediaType,
          mimeType: asset.mimeType,
          durationSeconds: asset.durationSeconds,
          status: asset.status,
        },
      }
    }

    // Customer Portal checks: Asset must be READY and not archived
    if (asset.status !== 'READY' || asset.archivedAt !== null) {
      throw new MediaAccessDeniedError()
    }

    if (!customerProfileId) {
      throw new MediaAccessDeniedError()
    }

    const eligibleTierSet = await this.getCustomerTierSet(ctx)
    if (!canReadMediaAsset(asset, eligibleTierSet)) {
      throw new MediaAccessDeniedError()
    }

    // Generate signed playback token with full claims (15 minutes)
    const tokenId = crypto.randomUUID()
    const signed = await this.storagePort.generateSignedPlaybackToken({
      tokenId,
      storageKey: asset.storageKey,
      assetId: asset.id,
      organizationId,
      viewerId: customerProfileId,
      assetVersion: asset.version,
      accessTierId: asset.accessTierId,
      expiresInSeconds: 900,
    })

    return {
      playbackUrl: signed.playbackUrl,
      token: signed.token,
      expiresAt: signed.expiresAt,
      asset: {
        id: asset.id,
        title: asset.title,
        description: asset.description,
        mediaType: asset.mediaType,
        mimeType: asset.mimeType,
        durationSeconds: asset.durationSeconds,
        status: asset.status,
      },
    }
  }

  /**
   * Validates a playback token and authorizes streaming access.
   * Performs live re-evaluation of tenant, viewer identity, asset status, version, and tier eligibility.
   * Rejects immediately on expired token, tampered token, cross-tenant replay, cross-customer replay, or access revocation.
   */
  async streamMedia(ctx: TenantContext, token: string) {
    const { organizationId, customerProfileId, isStaff } = ctx

    // 1. Verify token signature and claims
    const tokenResult = this.storagePort.verifyPlaybackToken(token)
    if (!tokenResult.valid || !tokenResult.payload) {
      throw new MediaAccessDeniedError()
    }

    const payload = tokenResult.payload

    // 2. Tenant isolation check
    if (payload.organizationId !== organizationId) {
      throw new MediaAccessDeniedError()
    }

    // 3. Viewer identity match (Customer B cannot replay Customer A token)
    if (!isStaff) {
      if (!customerProfileId || payload.viewerId !== customerProfileId) {
        throw new MediaAccessDeniedError()
      }
    }

    // 4. Fetch asset and assert READY + matching version
    const asset = await withTenantContext(organizationId, (db) => db.mediaAsset.findFirst({
      where: {
        id: payload.assetId,
        organizationId,
        deletedAt: null,
      },
      include: mediaAssetAudienceInclude,
    }))

    if (!asset) {
      throw new MediaAccessDeniedError()
    }

    // If quarantined or archived, token is immediately invalidated
    if (asset.status !== 'READY' || asset.archivedAt !== null) {
      throw new MediaAccessDeniedError()
    }

    // Version match: if asset was mutated/re-uploaded, old token is invalid
    if (asset.version !== payload.assetVersion) {
      throw new MediaAccessDeniedError()
    }

    // 5. Live re-check customer eligibility if not staff
    if (!isStaff) {
      const eligibleTierSet = await this.getCustomerTierSet(ctx)
      if (!canReadMediaAsset(asset, eligibleTierSet)) {
        throw new MediaAccessDeniedError()
      }
    }

    // 6. Retrieve media stream buffer from storage
    const buffer = await this.storagePort.getStreamBuffer(asset.storageKey)
    if (!buffer) {
      throw new MediaAccessDeniedError()
    }

    return {
      buffer,
      mimeType: asset.mimeType,
      title: asset.title,
      assetId: asset.id,
    }
  }

  /**
   * Retrieves accessible published collections for customer portal.
   */
  async listPortalCollections(ctx: TenantContext) {
    const { organizationId, customerProfileId } = ctx
    if (!customerProfileId) return []

    const eligibleTierSet = await this.getCustomerTierSet(ctx)

    const collections = await withTenantContext(organizationId, (db) => db.mediaCollection.findMany({
      where: {
        organizationId,
        status: 'PUBLISHED',
        deletedAt: null,
        archivedAt: null,
      },
      include: {
        audiences: true,
        items: {
          where: { asset: { status: 'READY', deletedAt: null, archivedAt: null } },
          include: { asset: { include: mediaAssetAudienceInclude } },
          orderBy: { sortOrder: 'asc' },
        },
      },
      orderBy: { publishedAt: 'desc' },
    }))

    return collections.filter((col) => col.audiences.length === 0 || matchesMediaAudience(col.audiences, eligibleTierSet))
      .map((col) => ({
        ...col,
        items: col.items.filter((item) => canReadMediaAsset(item.asset, eligibleTierSet))
          .map((item) => ({ ...item, asset: this.assetMetadata(item.asset) })),
      }))
  }

  /**
   * Retrieves detailed portal collection and verified accessible items.
   */
  async getPortalCollection(ctx: TenantContext, collectionId: string) {
    const { organizationId, customerProfileId } = ctx
    if (!customerProfileId) throw new MediaAccessDeniedError()

    const collection = await withTenantContext(organizationId, (db) => db.mediaCollection.findFirst({
      where: {
        id: collectionId,
        organizationId,
        status: 'PUBLISHED',
        deletedAt: null,
        archivedAt: null,
      },
      include: {
        audiences: true,
        items: {
          where: { asset: { status: 'READY', deletedAt: null, archivedAt: null } },
          include: { asset: { include: mediaAssetAudienceInclude } },
          orderBy: { sortOrder: 'asc' },
        },
      },
    }))

    if (!collection) {
      throw new MediaAccessDeniedError()
    }

    const eligibleTierSet = await this.getCustomerTierSet(ctx)

    const isAllowed =
      collection.audiences.length === 0 ||
      matchesMediaAudience(collection.audiences, eligibleTierSet)

    if (!isAllowed) {
      throw new MediaAccessDeniedError()
    }

    return {
      ...collection,
      items: collection.items.filter((item) => canReadMediaAsset(item.asset, eligibleTierSet))
        .map((item) => ({ ...item, asset: this.assetMetadata(item.asset) })),
    }
  }
}
