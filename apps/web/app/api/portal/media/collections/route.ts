import { type NextRequest } from 'next/server'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { buildMediaPortalContext } from '@/lib/media-portal-context'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { createMediaPlaybackService } from '@/lib/service-factory'
import { serializeBigInt } from '@stuvin/media'

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_media_library_enabled')
    const ctx = await buildMediaPortalContext(webCtx.organizationId)

    const service = createMediaPlaybackService()
    const collections = await service.listPortalCollections(ctx)

    return Response.json({ data: serializeBigInt(collections) }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
