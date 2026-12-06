/**
 * POST /api/classes/sessions/[id]/attendance
 * 
 * Endpoint điểm danh học viên từ Drawer ClassRosterSheet
 * Hỗ trợ các trạng thái: ATTENDED, NO_SHOW, BOOKED
 */
import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, getUserPermissions, auth } from '@stuvin/auth'
import { createAttendanceService } from '@/lib/service-factory'
import { withTenantContext } from '@stuvin/db'

const paramsSchema = z.object({
  id: z.string().min(1),
})

const attendanceBodySchema = z.object({
  enrollmentId: z.string().min(1),
  status: z.enum(['ATTENDED', 'NO_SHOW', 'BOOKED', 'ACTIVE']),
  note: z.string().optional(),
})

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const rawParams = await params
    const { id: _sessionId } = paramsSchema.parse(rawParams)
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

    await requirePermission(ctx.userId, ctx.organizationId, 'attendance.write')

    const json = await req.json()
    const body = attendanceBodySchema.parse(json)

    const service = createAttendanceService(ctx.userId, ctx.organizationId)

    if (body.status === 'BOOKED' || body.status === 'ACTIVE') {
      // Revert attendance by transitioning AttendanceRecord to PENDING (no hard delete)
      const enrollment = await withTenantContext(ctx.organizationId, async (tx) => {
        return tx.enrollment.findUnique({
          where: { id: body.enrollmentId, organizationId: ctx.organizationId },
        })
      })
      if (!enrollment) {
        return Response.json({ error: 'Enrollment not found' }, { status: 404 })
      }
      const sessionId = enrollment.classSessionId ?? _sessionId
      const result = await service.transitionAttendance(ctx, {
        classSessionId: sessionId,
        classScheduleId: enrollment.classScheduleId,
        customerProfileId: enrollment.customerProfileId,
        enrollmentId: enrollment.id,
        status: 'PENDING',
        markedBy: ctx.userId,
        note: body.note,
      })

      return Response.json({
        success: true,
        message: 'Đã hoàn tác trạng thái điểm danh',
        enrollment: result.enrollment,
        attendanceRecord: result.attendanceRecord,
      })
    }

    const result = await service.markAttendance(
      ctx,
      body.enrollmentId,
      body.status,
      ctx.userId,
      body.note ? { note: body.note } : {}
    )

    return Response.json({
      success: true,
      enrollment: result.enrollment,
      attendanceRecord: result.attendanceRecord,
    })
  } catch (err) {
    return handleApiError(err)
  }
}
