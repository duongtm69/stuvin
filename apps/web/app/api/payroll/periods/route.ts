import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, auth, getUserPermissions } from '@stuvin/auth'
import { calculatePeriodSchema } from '@stuvin/payroll'
import { createPayrollService } from '@/lib/service-factory'

export async function GET(_req: NextRequest) {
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
    
    const service = createPayrollService(ctx.organizationId)
    const periods = await service.listPeriods(ctx, 20)
    
    return Response.json({ data: periods })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest) {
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
    const parsed = calculatePeriodSchema.parse(body)
    const input = {
      ...parsed,
      processedBy: parsed.processedBy || session.user.name || session.user.email || session.user.id,
    }
    
    const service = createPayrollService(ctx.organizationId)
    const result = await service.calculatePeriod(ctx, input)
    
    return Response.json(result, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
