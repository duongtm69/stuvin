import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, auth } from '@stuvin/auth'
import { createClassService } from '@/lib/service-factory'

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions: [] as string[],
    }
    
    await requirePermission(ctx.userId, ctx.organizationId, 'class.write')
    
    const service = createClassService(ctx.userId, ctx.organizationId)
    await service.cancelEnrollment(ctx, id)
    
    return Response.json({ success: true }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
