import { type NextRequest } from 'next/server'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { buildMediaPortalContext } from '@/lib/media-portal-context'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { createMediaPlaybackService } from '@/lib/service-factory'
import { serializeBigInt } from '@stuvin/media'

export async function GET(
  _req: NextRequest,
  props: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await props.params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_media_library_enabled')
    const ctx = await buildMediaPortalContext(webCtx.organizationId)

    const service = createMediaPlaybackService()
    const collection = await service.getPortalCollection(ctx, id)

    return Response.json({ data: serializeBigInt(collection) }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
