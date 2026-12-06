import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, getUserPermissions, auth } from '@stuvin/auth'
import { createAttendanceService } from '@/lib/service-factory'

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    
    const userPermissions = await getUserPermissions(session.user.id, webCtx.organizationId)
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions: userPermissions,
    }
    
    await requirePermission(ctx.userId, ctx.organizationId, 'attendance.lock')

    
    const { sessionId } = await params
    const service = createAttendanceService(ctx.userId, ctx.organizationId)
    
    const result = await service.lockSessionAttendance(ctx, {
      classSessionId: sessionId,
      lockedBy: ctx.userId,
    })
    
    return Response.json(result, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
