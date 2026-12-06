/**
 * POST /api/classes/sessions/[id]/waitlist/promote
 * 
 * Thăng hạng học viên từ hàng chờ (Waitlist) vào danh sách chính (ACTIVE).
 * Kiểm tra sức chứa transactionally.
 */

import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, getUserPermissions, auth } from '@stuvin/auth'
import { createClassService } from '@/lib/service-factory'
import { withTenantContext } from '@stuvin/db'

const paramsSchema = z.object({
  id: z.string().min(1),
})

const bodySchema = z.object({
  enrollmentId: z.string().min(1),
  force: z.boolean().optional(),
  reason: z.string().optional(),
})

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const rawParams = await params
    const { id: sessionId } = paramsSchema.parse(rawParams)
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

    const enrollment = await withTenantContext(webCtx.organizationId, (tx) => tx.enrollment.findFirst({
      where: {
        id: body.enrollmentId,
        organizationId: webCtx.organizationId,
        classSessionId: sessionId,
        deletedAt: null,
      },
      select: { id: true },
    }))
    if (!enrollment) return Response.json({ error: 'Enrollment not found in this class session' }, { status: 404 })

    const service = createClassService(ctx.userId, ctx.organizationId)
    const result = await service.promoteWaitlistStudent(ctx, {
      enrollmentId: body.enrollmentId,
      force: body.force,
      reason: body.reason,
    })

    return Response.json({
      success: true,
      data: result,
      message: body.force
        ? 'Đã đặt chỗ cưỡng chế (Force Book) thành công qua giới hạn sức chứa'
        : 'Đã thăng hạng học viên vào lớp thành công',
    })
  } catch (err) {
    return handleApiError(err)
  }
}
