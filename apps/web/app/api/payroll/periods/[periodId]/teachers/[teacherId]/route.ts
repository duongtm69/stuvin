import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, auth, getUserPermissions } from '@stuvin/auth'
import { createPayrollService } from '@/lib/service-factory'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ periodId: string; teacherId: string }> }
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
    
    await requirePermission(ctx.userId, ctx.organizationId, 'payroll.view')
    
    const { periodId, teacherId } = await params
    const service = createPayrollService(ctx.organizationId)
    
    const result = await service.getTeacherRecord(ctx, teacherId, periodId)
    if (!result) return Response.json({ error: 'Not found' }, { status: 404 })
    
    return Response.json(result)
  } catch (err) {
    return handleApiError(err)
  }
}
