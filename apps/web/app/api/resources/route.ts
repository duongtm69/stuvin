import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, stripUndefined } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createResourceService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'
import type { ResourceStatus, ResourceType } from '@stuvin/location'

const createResourceSchema = z.object({
  locationId: z.string().min(1),
  roomId: z.string().optional(),
  name: z.string().min(1).max(100),
  code: z.string().max(50).optional(),
  type: z.enum(['EQUIPMENT', 'ROOM_FACILITY', 'INSTRUMENT', 'OTHER']).optional(),
  status: z.enum(['ACTIVE', 'MAINTENANCE', 'ARCHIVED']).optional(),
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

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_appointments_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    const { searchParams } = new URL(req.url)
    const locationId = searchParams.get('locationId') ?? undefined
    const roomId = searchParams.get('roomId') ?? undefined
    const rawStatus = searchParams.get('status')
    const rawType = searchParams.get('type')
    const status = (rawStatus && ['ACTIVE', 'MAINTENANCE', 'ARCHIVED'].includes(rawStatus) ? rawStatus : undefined) as ResourceStatus | undefined
    const type = (rawType && ['EQUIPMENT', 'ROOM_FACILITY', 'INSTRUMENT', 'OTHER'].includes(rawType) ? rawType : undefined) as ResourceType | undefined

    const service = createResourceService(webCtx.organizationId)
    const resources = await service.listResources(ctx, {
      locationId,
      roomId,
      status,
      type,
    })

    return Response.json({ data: resources }, { status: 200 })
  } catch (error: unknown) {
    return handleApiError(error)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_appointments_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    const body = await req.json()
    const parsed = createResourceSchema.parse(body)

    const service = createResourceService(webCtx.organizationId)
    const resource = await service.createResource(ctx, stripUndefined(parsed))

    return Response.json({ data: resource }, { status: 201 })
  } catch (error: unknown) {
    return handleApiError(error)
  }
}
