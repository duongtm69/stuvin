import { type NextRequest } from 'next/server'
import { requireTenant } from '@/lib/tenant'
import { buildMediaPortalContext } from '@/lib/media-portal-context'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { createMediaPlaybackService } from '@/lib/service-factory'

export async function GET(
  _req: NextRequest,
  props: { params: Promise<{ token: string }> },
): Promise<Response> {
  try {
    const { token } = await props.params
    if (!token) return new Response('Not Found', { status: 404 })

    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_media_library_enabled')

    const ctx = await buildMediaPortalContext(webCtx.organizationId, { allowStaff: true })
    if (!ctx) {
      return new Response('Not Found', { status: 404 })
    }

    const service = createMediaPlaybackService()
    const result = await service.streamMedia(ctx, token)

    return new Response(new Uint8Array(result.buffer), {
      status: 200,
      headers: {
        'Content-Type': result.mimeType,
        'Content-Length': result.buffer.length.toString(),
        'Cache-Control': 'private, no-cache, no-store, must-revalidate',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    // Zero metadata leakage on any error (404)
    return new Response('Not Found', { status: 404 })
  }
}
