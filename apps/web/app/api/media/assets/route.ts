import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions, requirePermission } from '@stuvin/auth'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { createMediaAssetService } from '@/lib/service-factory'
import { ListMediaAssetsFilterSchema, serializeBigInt } from '@stuvin/media'

async function buildCtx(organizationId: string) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const permissions = await getUserPermissions(session.user.id, organizationId)
  return {
    organizationId,
    userId: session.user.id,
    staffProfileId: session.user.id,
    isStaff: true,
    permissions,
  }
}

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_media_library_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    await requirePermission(ctx.userId, webCtx.organizationId, 'media.read')

    const statusParam = req.nextUrl.searchParams.get('status')
    const mediaTypeParam = req.nextUrl.searchParams.get('mediaType')
    const searchParam = req.nextUrl.searchParams.get('search')

    const filterObj: Record<string, string> = {}
    if (statusParam) filterObj.status = statusParam
    if (mediaTypeParam) filterObj.mediaType = mediaTypeParam
    if (searchParam) filterObj.search = searchParam

    const filter = Object.keys(filterObj).length > 0 ? ListMediaAssetsFilterSchema.parse(filterObj) : undefined

    const service = createMediaAssetService()
    const assets = await service.listAssets(ctx, filter)

    return Response.json(serializeBigInt({ data: assets }), { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
