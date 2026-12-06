import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions, requirePermission } from '@stuvin/auth'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { createMediaCollectionService } from '@/lib/service-factory'
import { UpdateCollectionSchema, serializeBigInt } from '@stuvin/media'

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

export async function GET(
  _req: NextRequest,
  props: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await props.params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_media_library_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    await requirePermission(ctx.userId, webCtx.organizationId, 'media.read')

    const service = createMediaCollectionService()
    const collection = await service.getCollection(ctx, id)

    return Response.json({ data: serializeBigInt(collection) }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function PATCH(
  req: NextRequest,
  props: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await props.params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_media_library_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    await requirePermission(ctx.userId, webCtx.organizationId, 'media.manage')

    const body = await req.json()
    const dto = UpdateCollectionSchema.parse(body)

    const service = createMediaCollectionService()
    const collection = await service.updateCollection(ctx, id, dto)

    return Response.json({ data: serializeBigInt(collection) }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
