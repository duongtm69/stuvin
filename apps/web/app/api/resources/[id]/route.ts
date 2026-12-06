import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, stripUndefined } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createResourceService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'

const updateResourceSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  roomId: z.string().nullable().optional(),
  code: z.string().max(50).nullable().optional(),
  type: z.enum(['EQUIPMENT', 'ROOM_FACILITY', 'INSTRUMENT', 'OTHER']).optional(),
  status: z.enum(['ACTIVE', 'MAINTENANCE', 'ARCHIVED']).optional(),
  expectedVersion: z.number().int().min(1),
})

async function buildCtx(organizationId: string) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const permissions = await getUserPermissions(session.user.id, organizationId)
  return {
    organizationId,
    userId: session.user.id,
    role: (session.user as { role?: string }).role ?? 'MEMBER',
    permissions,
  }
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_appointments_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    const { id } = await params
    const service = createResourceService(webCtx.organizationId)
    const resource = await service.getResourceById(ctx, id)

    return Response.json({ data: resource }, { status: 200 })
  } catch (error: unknown) {
    return handleApiError(error)
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_appointments_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    const { id } = await params
    const body = await req.json()
    const parsed = updateResourceSchema.parse(body)

    const service = createResourceService(webCtx.organizationId)
    const resource = await service.updateResource(ctx, id, stripUndefined(parsed))

    return Response.json({ data: resource }, { status: 200 })
  } catch (error: unknown) {
    return handleApiError(error)
  }
}
