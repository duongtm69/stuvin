import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, auth, getUserPermissions } from '@stuvin/auth'
import { createPayrollService } from '@/lib/service-factory'
import { z } from 'zod'

const inputSchema = z.object({
  approvedBy: z.string().optional(),
})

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
    
    let body: unknown = {}
    try {
      body = await req.json() as unknown
    } catch {
      // body is optional — default to empty object
    }
    
    const parsed = inputSchema.parse(body)
    const { approvedBy } = parsed
    const { periodId } = await params
    
    const service = createPayrollService(ctx.organizationId)
    const result = await service.approvePeriod(
      ctx, 
      { periodId }, 
      approvedBy ?? ctx.userId
    )
    
    return Response.json(result, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
