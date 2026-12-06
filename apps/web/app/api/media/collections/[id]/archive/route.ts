import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions, requirePermission } from '@stuvin/auth'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { createMediaCollectionService } from '@/lib/service-factory'
import { serializeBigInt } from '@stuvin/media'
import { z } from 'zod'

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

const ArchiveSchema = z.object({
  expectedVersion: z.number().int().positive(),
})

export async function POST(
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
    const dto = ArchiveSchema.parse(body)

    const service = createMediaCollectionService()
    const collection = await service.archiveCollection(ctx, id, dto.expectedVersion)

    return Response.json({ data: serializeBigInt(collection) }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
