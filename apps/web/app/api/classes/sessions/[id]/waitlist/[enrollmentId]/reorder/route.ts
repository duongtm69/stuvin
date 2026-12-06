/**
 * POST /api/classes/sessions/[id]/waitlist/[enrollmentId]/reorder
 * 
 * Thay đổi thứ tự ưu tiên của học viên trong hàng chờ.
 * Ghi lại nhật ký kiểm toán (Audit Log) đầy đủ.
 */

import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, getUserPermissions, auth } from '@stuvin/auth'
import { createClassService } from '@/lib/service-factory'

const paramsSchema = z.object({
  id: z.string().min(1),
  enrollmentId: z.string().min(1),
})

const bodySchema = z.object({
  newPosition: z.number().int().min(1),
  reason: z.string().min(1, 'Vui lòng cung cấp lý do điều chỉnh thứ tự hàng chờ'),
})

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; enrollmentId: string }> },
): Promise<Response> {
  try {
    const rawParams = await params
    const { enrollmentId } = paramsSchema.parse(rawParams)
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const permissions = await getUserPermissions(session.user.id, webCtx.organizationId)
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions,
    }

    await requirePermission(ctx.userId, ctx.organizationId, 'classes.write')

    const json = await req.json()
    const body = bodySchema.parse(json)

    const service = createClassService(ctx.userId, ctx.organizationId)
    const result = await service.reorderWaitlist(ctx, {
      enrollmentId,
      newPosition: body.newPosition,
      reason: body.reason,
    })

    return Response.json({
      success: true,
      data: result,
      message: `Đã chuyển học viên sang vị trí #${result.newPosition} thành công`,
    })
  } catch (err) {
    return handleApiError(err)
  }
}
