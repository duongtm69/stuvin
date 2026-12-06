import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission, decrementUsage } from '@stuvin/auth'
import { LocationService } from '@stuvin/location'

const updateLocationSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  code: z.string().trim().min(1).max(50).optional(),
  address: z.string().trim().max(500).optional(),
  timezone: z.string().trim().min(1).max(100).optional(),
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
}).strict().refine((value) => Object.keys(value).length > 0)

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    
    await requirePermission(session.user.id, webCtx.organizationId, 'location.manage')
    
    const body = updateLocationSchema.parse(await req.json().catch(() => null))
    const location = await LocationService.updateLocation(webCtx.organizationId, id, body)
    
    return Response.json({ data: location })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    await requirePermission(session.user.id, webCtx.organizationId, 'location.manage')

    await LocationService.deleteLocation(webCtx.organizationId, id, session.user.id)
    await decrementUsage(webCtx.organizationId, 'locations')

    return Response.json({ success: true })
  } catch (err) {
    return handleApiError(err)
  }
}
