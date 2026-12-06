import { withTenantContext } from '@stuvin/db'
import {
  type TenantContext,
  type CreateCollectionDTO,
  type UpdateCollectionDTO,
  type SetCollectionItemsDTO,
  type ListCollectionsFilter,
  MediaCollectionNotFoundError,
  AssetNotReadyError,
  ConcurrencyConflictError,
  CrossTenantReferenceError,
} from './types'

export class MediaCollectionService {
  /**
   * Creates an on-demand video/audio collection.
   */
  async createCollection(ctx: TenantContext, dto: CreateCollectionDTO) {
    const { organizationId } = ctx

    const thumbnailAssetId = dto.thumbnailAssetId
    if (thumbnailAssetId) {
      const thumb = await withTenantContext(organizationId, (db) => db.mediaAsset.findFirst({
        where: {
          id: thumbnailAssetId,
          organizationId,
          deletedAt: null,
        },
      }))
      if (!thumb || thumb.status !== 'READY') {
        throw new CrossTenantReferenceError('Thumbnail asset not found or not ready')
      }
    }

    const audiences = dto.audiences ?? [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }]

    // Verify audience access tiers
    for (const aud of audiences) {
      const accessTierId = aud.accessTierId
      if (aud.audienceType === 'ACCESS_TIER' && accessTierId) {
        const tier = await withTenantContext(organizationId, (db) => db.communityAccessTier.findFirst({
          where: { id: accessTierId, organizationId, deletedAt: null },
        }))
        if (!tier) {
          throw new CrossTenantReferenceError('Access tier not found')
        }
      }
    }

    return withTenantContext(organizationId, async (tx) => {
      const collection = await tx.mediaCollection.create({
        data: {
          organizationId,
          title: dto.title.trim(),
          description: dto.description?.trim() || null,
          slug: dto.slug.trim().toLowerCase(),
          thumbnailAssetId: dto.thumbnailAssetId || null,
          status: 'DRAFT',
          version: 1,
        },
      })

      for (const aud of audiences) {
        await tx.mediaCollectionAudience.create({
          data: {
            organizationId,
            collectionId: collection.id,
            audienceType: aud.audienceType,
            accessTierId: aud.audienceType === 'ACCESS_TIER' ? (aud.accessTierId ?? null) : null,
          },
        })
      }

      return tx.mediaCollection.findUniqueOrThrow({
        where: { id: collection.id },
        include: {
          audiences: true,
          items: {
            include: { asset: true },
            orderBy: { sortOrder: 'asc' },
          },
        },
      })
    })
  }

  /**
   * Updates collection metadata with OCC.
   */
  async updateCollection(
    ctx: TenantContext,
    collectionId: string,
    dto: UpdateCollectionDTO,
  ) {
    const { organizationId } = ctx

    const existing = await withTenantContext(organizationId, (db) => db.mediaCollection.findFirst({
      where: { id: collectionId, organizationId, deletedAt: null },
    }))

    if (!existing) {
      throw new MediaCollectionNotFoundError()
    }

    if (existing.version !== dto.expectedVersion) {
      throw new ConcurrencyConflictError()
    }

    return withTenantContext(organizationId, async (tx) => {
      await tx.mediaCollection.update({
        where: { id: collectionId },
        data: {
          title: dto.title?.trim() || existing.title,
          description:
            dto.description !== undefined
              ? dto.description?.trim() || null
              : existing.description,
          slug: dto.slug?.trim().toLowerCase() || existing.slug,
          thumbnailAssetId:
            dto.thumbnailAssetId !== undefined
              ? dto.thumbnailAssetId || null
              : existing.thumbnailAssetId,
          version: { increment: 1 },
        },
      })

      if (dto.audiences) {
        await tx.mediaCollectionAudience.deleteMany({
          where: { collectionId, organizationId },
        })
        for (const aud of dto.audiences) {
          await tx.mediaCollectionAudience.create({
            data: {
              organizationId,
              collectionId,
              audienceType: aud.audienceType,
              accessTierId: aud.audienceType === 'ACCESS_TIER' ? (aud.accessTierId ?? null) : null,
            },
          })
        }
      }

      return tx.mediaCollection.findUniqueOrThrow({
        where: { id: collectionId },
        include: {
          audiences: true,
          items: {
            include: { asset: true },
            orderBy: { sortOrder: 'asc' },
          },
        },
      })
    })
  }

  /**
   * Sets ordered items in collection. Strictly validates that only READY same-tenant assets can be added.
   */
  async setCollectionItems(
    ctx: TenantContext,
    collectionId: string,
    dto: SetCollectionItemsDTO,
  ) {
    const { organizationId } = ctx

    const collection = await withTenantContext(organizationId, (db) => db.mediaCollection.findFirst({
      where: { id: collectionId, organizationId, deletedAt: null },
    }))

    if (!collection) {
      throw new MediaCollectionNotFoundError()
    }

    if (collection.version !== dto.expectedVersion) {
      throw new ConcurrencyConflictError()
    }

    const assetIds = dto.items.map((i) => i.assetId)
    if (assetIds.length > 0) {
      const assets = await withTenantContext(organizationId, (db) => db.mediaAsset.findMany({
        where: {
          id: { in: assetIds },
          organizationId,
          deletedAt: null,
        },
      }))

      if (assets.length !== assetIds.length) {
        throw new CrossTenantReferenceError('One or more media assets not found')
      }

      for (const a of assets) {
        if (a.status !== 'READY') {
          throw new AssetNotReadyError(
            `Asset "${a.title}" (${a.id}) is in status ${a.status}. Only READY assets can be added to collections.`,
          )
        }
      }
    }

    return withTenantContext(organizationId, async (tx) => {
      await tx.mediaCollectionItem.deleteMany({
        where: { collectionId, organizationId },
      })

      for (const item of dto.items) {
        await tx.mediaCollectionItem.create({
          data: {
            organizationId,
            collectionId,
            assetId: item.assetId,
            sortOrder: item.sortOrder,
          },
        })
      }

      await tx.mediaCollection.update({
        where: { id: collectionId },
        data: { version: { increment: 1 } },
      })

      return tx.mediaCollection.findUniqueOrThrow({
        where: { id: collectionId },
        include: {
          audiences: true,
          items: {
            include: { asset: true },
            orderBy: { sortOrder: 'asc' },
          },
        },
      })
    })
  }

  /**
   * Publishes a collection with OCC.
   */
  async publishCollection(
    ctx: TenantContext,
    collectionId: string,
    expectedVersion: number,
  ) {
    const { organizationId } = ctx
    const now = new Date()

    return withTenantContext(organizationId, async (tx) => {
      const updateResult = await tx.mediaCollection.updateMany({
        where: {
          id: collectionId,
          organizationId,
          version: expectedVersion,
          deletedAt: null,
        },
        data: {
          status: 'PUBLISHED',
          publishedAt: now,
          version: { increment: 1 },
        },
      })

      if (updateResult.count === 0) {
        const existing = await tx.mediaCollection.findFirst({
          where: { id: collectionId, organizationId },
        })
        if (!existing) throw new MediaCollectionNotFoundError()
        throw new ConcurrencyConflictError()
      }

      return tx.mediaCollection.findUniqueOrThrow({
        where: { id: collectionId },
        include: {
          audiences: true,
          items: {
            include: { asset: true },
            orderBy: { sortOrder: 'asc' },
          },
        },
      })
    })
  }

  /**
   * Archives a collection with OCC.
   */
  async archiveCollection(
    ctx: TenantContext,
    collectionId: string,
    expectedVersion: number,
  ) {
    const { organizationId } = ctx
    const now = new Date()

    return withTenantContext(organizationId, async (tx) => {
      const updateResult = await tx.mediaCollection.updateMany({
        where: {
          id: collectionId,
          organizationId,
          version: expectedVersion,
          deletedAt: null,
        },
        data: {
          status: 'ARCHIVED',
          archivedAt: now,
          version: { increment: 1 },
        },
      })

      if (updateResult.count === 0) {
        const existing = await tx.mediaCollection.findFirst({
          where: { id: collectionId, organizationId },
        })
        if (!existing) throw new MediaCollectionNotFoundError()
        throw new ConcurrencyConflictError()
      }

      return tx.mediaCollection.findUniqueOrThrow({
        where: { id: collectionId },
        include: {
          audiences: true,
          items: {
            include: { asset: true },
            orderBy: { sortOrder: 'asc' },
          },
        },
      })
    })
  }

  /**
   * Retrieves single collection.
   */
  async getCollection(ctx: TenantContext, collectionId: string) {
    const { organizationId } = ctx
    const collection = await withTenantContext(organizationId, (db) => db.mediaCollection.findFirst({
      where: { id: collectionId, organizationId, deletedAt: null },
      include: {
        audiences: true,
        items: {
          include: { asset: true },
          orderBy: { sortOrder: 'asc' },
        },
      },
    }))

    if (!collection) {
      throw new MediaCollectionNotFoundError()
    }

    return collection
  }

  /**
   * Lists collections with filter.
   */
  async listCollections(ctx: TenantContext, filter?: ListCollectionsFilter) {
    const { organizationId } = ctx
    return withTenantContext(organizationId, (db) => db.mediaCollection.findMany({
      where: {
        organizationId,
        deletedAt: null,
        ...(filter?.status ? { status: filter.status } : {}),
        ...(filter?.search
          ? {
              OR: [
                { title: { contains: filter.search, mode: 'insensitive' } },
                { description: { contains: filter.search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        audiences: true,
        _count: { select: { items: true } },
      },
      orderBy: { createdAt: 'desc' },
    }))
  }
}
