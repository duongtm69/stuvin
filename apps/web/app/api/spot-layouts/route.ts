import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { SpotLayoutService } from '@stuvin/location'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    
    await requirePermission(session.user.id, webCtx.organizationId, 'spot_layout.manage')
    
    const body = await req.json()
    const layout = await SpotLayoutService.createLayout(webCtx.organizationId, body.roomId, body)
    
    return Response.json({ data: layout }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
