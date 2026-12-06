import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, auth, getUserPermissions } from '@stuvin/auth'
import { createPayrollService } from '@/lib/service-factory'
import { addAllowanceSchema } from '@stuvin/payroll'

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ periodId: string }> }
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
    
    await requirePermission(ctx.userId, ctx.organizationId, 'payroll.process')
    
    const body = await req.json()
    const { periodId } = await params
    
    const parsed = addAllowanceSchema.parse({ ...body, periodId })
    const input = Object.fromEntries(
      Object.entries(parsed).filter(([, v]) => v !== undefined)
    ) as typeof parsed
    
    const service = createPayrollService(ctx.organizationId)
    const result = await service.addAllowance(ctx, input)
    
    return Response.json(result, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
