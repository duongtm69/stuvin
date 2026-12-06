/**
 * POST /api/payroll/sessions/[sessionId]/calculate
 *
 * Tính lương tự động cho một ca dạy (ClassSession)
 * Xử lý chính xác đơn giá Base Pay, Bonus Pay và phân biệt ca Dạy Thay (Substitute)
 */

import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, auth } from '@stuvin/auth'
import { createPayrollService } from '@/lib/service-factory'

const paramsSchema = z.object({
  sessionId: z.string().min(1, 'sessionId is required'),
})

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
): Promise<Response> {
  try {
    const rawParams = await params
    const { sessionId } = paramsSchema.parse(rawParams)
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      permissions: ['payroll.read', 'payroll.process'],
    }

    await requirePermission(ctx.userId, ctx.organizationId, 'payroll.process')

    const service = createPayrollService(webCtx.organizationId)
    const result = await service.calculateSessionPayroll(ctx, sessionId, ctx.userId)

    return Response.json({ success: true, data: result }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
