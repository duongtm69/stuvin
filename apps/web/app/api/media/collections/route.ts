import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions, requirePermission } from '@stuvin/auth'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { createMediaCollectionService } from '@/lib/service-factory'
import { CreateCollectionSchema, ListCollectionsFilterSchema, serializeBigInt } from '@stuvin/media'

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
    const searchParam = req.nextUrl.searchParams.get('search')

    const filterObj: Record<string, string> = {}
    if (statusParam) filterObj.status = statusParam
    if (searchParam) filterObj.search = searchParam

    const filter = Object.keys(filterObj).length > 0 ? ListCollectionsFilterSchema.parse(filterObj) : undefined

    const service = createMediaCollectionService()
    const collections = await service.listCollections(ctx, filter)

    return Response.json({ data: serializeBigInt(collections) }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_media_library_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    await requirePermission(ctx.userId, webCtx.organizationId, 'media.manage')

    const body = await req.json()
    const dto = CreateCollectionSchema.parse(body)

    const service = createMediaCollectionService()
    const collection = await service.createCollection(ctx, dto)

    return Response.json({ data: serializeBigInt(collection) }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
