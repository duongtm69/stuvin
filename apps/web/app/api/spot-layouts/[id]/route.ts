import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { SpotLayoutService } from '@stuvin/location'

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    
    await requirePermission(session.user.id, webCtx.organizationId, 'spot_layout.manage')
    
    const body = await req.json()
    const expectedVersion = body.expectedVersion
    if (typeof expectedVersion !== 'number') {
      return Response.json({ error: 'expectedVersion is required and must be a number' }, { status: 400 })
    }

    const layout = await SpotLayoutService.updateLayout(webCtx.organizationId, id, expectedVersion, body)
    
    return Response.json({ data: layout })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    
    await requirePermission(session.user.id, webCtx.organizationId, 'location.read')
    
    const layout = await SpotLayoutService.getLayoutById(webCtx.organizationId, id)
    
    return Response.json({ data: layout })
  } catch (err) {
    return handleApiError(err)
  }
}
