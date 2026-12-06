import { type NextRequest } from 'next/server'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { buildMediaPortalContext } from '@/lib/media-portal-context'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { createMediaPlaybackService } from '@/lib/service-factory'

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
    const result = await service.getPlaybackUrl(ctx, id)

    return Response.json({ data: result }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(
  _req: NextRequest,
  props: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await props.params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_media_library_enabled')
    const ctx = await buildMediaPortalContext(webCtx.organizationId)

    const service = createMediaPlaybackService()
    const result = await service.getPlaybackUrl(ctx, id)

    return Response.json({ data: result }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
