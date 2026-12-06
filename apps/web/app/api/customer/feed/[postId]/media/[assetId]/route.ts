import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { canReadMediaAsset, mediaAssetAudienceInclude, createMediaStorageAdapter, StorageConfigurationError } from '@stuvin/media'
import { communityError, communityResponse, CustomerCommunityError, withCustomerCommunityPost } from '@/lib/customer-community'

export const dynamic = 'force-dynamic'
export async function GET(request: NextRequest, props: { params: Promise<{ postId: string; assetId: string }> }) {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return communityResponse({ error: 'Unauthorized' }, 401)
    const { postId, assetId } = await props.params
    const asset = await withCustomerCommunityPost(session.user.id, postId, request, false, async (tx, scope, organizationId) => {
      const attached = await tx.communityPostMediaAttachment.findFirst({ where: { organizationId, postId, assetId }, include: { asset: { include: mediaAssetAudienceInclude } } })
      if (!attached || !canReadMediaAsset(attached.asset, scope.tiers) || attached.asset.mediaType !== 'IMAGE' || !['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'].includes(attached.asset.mimeType)) throw new CustomerCommunityError('Resource not found', 404)
      return { storageKey: attached.asset.storageKey, mimeType: attached.asset.mimeType, provider: attached.asset.storageProvider }
    })
    const storage = createMediaStorageAdapter()
    if (storage.providerName !== asset.provider || storage.providerName === 'LOCAL_MOCK') throw new CustomerCommunityError('Media storage is not configured', 503)
    const buffer = await storage.getStreamBuffer(asset.storageKey)
    if (!buffer) throw new CustomerCommunityError('Resource not found', 404)
    return new Response(new Uint8Array(buffer), { headers: { 'Content-Type': asset.mimeType, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } })
  } catch (error) {
    if (error instanceof StorageConfigurationError) return communityResponse({ error: 'Media storage is not configured' }, 503)
    return communityError(error)
  }
}
