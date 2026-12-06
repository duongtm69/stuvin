/**
 * POST /api/classes/sessions/[id]/force-book
 * 
 * Đặt chỗ cưỡng chế (Force Book) qua giới hạn sức chứa bởi Nhân viên/Quản lý có thẩm quyền.
 * Yêu cầu bắt buộc lý do kiểm toán (Audit Reason).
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
})

const bodySchema = z.object({
  studentId: z.string().min(1),
  classScheduleId: z.string().min(1),
  entitlementId: z.string().optional(),
  notes: z.string().optional(),
  reason: z.string().min(1, 'Bắt buộc nhập lý do đặt chỗ cưỡng chế (Force Book)'),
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

    const service = createClassService(ctx.userId, ctx.organizationId)
    const result = await service.forceBookStudent(ctx, {
      classSessionId: sessionId,
      classScheduleId: body.classScheduleId,
      studentId: body.studentId,
      entitlementId: body.entitlementId,
      notes: body.notes,
      reason: body.reason,
    })

    return Response.json({
      success: true,
      data: result,
      message: 'Đã đặt chỗ cưỡng chế (Force Book) thành công',
    })
  } catch (err) {
    return handleApiError(err)
  }
}
