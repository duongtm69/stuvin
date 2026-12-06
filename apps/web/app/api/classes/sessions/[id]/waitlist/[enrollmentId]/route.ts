/**
 * DELETE /api/classes/sessions/[id]/waitlist/[enrollmentId]
 * 
 * Xóa học viên khỏi danh sách chờ của lớp học và tái lập chỉ số hàng chờ (FIFO).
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

export async function DELETE(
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

    let reason: string | undefined
    try {
      const json = await req.json()
      if (json && typeof json.reason === 'string') {
        reason = json.reason
      }
    } catch {
      // Body is optional on DELETE
    }

    const service = createClassService(ctx.userId, ctx.organizationId)
    const result = await service.removeWaitlistStudent(ctx, {
      enrollmentId,
      reason,
    })

    return Response.json({
      success: true,
      data: result,
      message: 'Đã xóa học viên khỏi danh sách chờ thành công',
    })
  } catch (err) {
    return handleApiError(err)
  }
}
