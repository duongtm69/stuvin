/**
 * PATCH /api/classes/[id]/roster/[enrollmentId]/attendance
 *
 * Điểm danh học viên từ danh sách lớp (Class Roster Check-in / No-Show)
 */

import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, getUserPermissions, auth } from '@stuvin/auth'
import { createAttendanceService } from '@/lib/service-factory'

const paramsSchema = z.object({
  id: z.string().min(1),
  enrollmentId: z.string().min(1),
})

const markAttendanceBodySchema = z.object({
  status: z.enum(['ATTENDED', 'NO_SHOW']),
  note: z.string().optional(),
})

export async function PATCH(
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

    await requirePermission(ctx.userId, ctx.organizationId, 'attendance.write')

    const json = await req.json()
    const body = markAttendanceBodySchema.parse(json)
    const options = body.note ? { note: body.note } : {}

    const service = createAttendanceService(ctx.userId, ctx.organizationId)
    const result = await service.markAttendance(
      ctx,
      enrollmentId,
      body.status,
      ctx.userId,
      options,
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
