import type { Prisma } from '@stuvin/db'

export const mediaAssetAudienceInclude = {
  collectionItems: { include: { collection: { include: { audiences: true } } } },
  postAttachments: { include: { post: { include: { audiences: true } } } },
} as const satisfies Prisma.MediaAssetInclude

export type MediaAssetWithAudience = Prisma.MediaAssetGetPayload<{ include: typeof mediaAssetAudienceInclude }>

export function matchesMediaAudience(
  audiences: { audienceType: string; accessTierId: string | null }[],
  eligibleTiers: Set<string>,
): boolean {
  return audiences.some((audience) => audience.audienceType === 'ALL_ACTIVE_CUSTOMERS'
    || (audience.audienceType === 'ACCESS_TIER' && audience.accessTierId !== null && eligibleTiers.has(audience.accessTierId)))
}

/** Shared authorization for playback, portal metadata and lesson progress. */
export function canReadMediaAsset(asset: MediaAssetWithAudience, eligibleTiers: Set<string>): boolean {
  if (asset.status !== 'READY' || asset.deletedAt || asset.archivedAt) return false
  if (asset.accessTierId && !eligibleTiers.has(asset.accessTierId)) return false
  return asset.collectionItems.every(({ collection }) =>
    collection.status === 'PUBLISHED' && !collection.deletedAt && !collection.archivedAt
    && (collection.audiences.length === 0 || matchesMediaAudience(collection.audiences, eligibleTiers)),
  ) && asset.postAttachments.every(({ post }) =>
    post.status === 'PUBLISHED' && !post.archivedAt && matchesMediaAudience(post.audiences, eligibleTiers),
  )
}
