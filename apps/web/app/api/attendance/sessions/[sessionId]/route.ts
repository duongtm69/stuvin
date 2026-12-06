import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, stripUndefined } from '@/lib/api-response'
import { requirePermission, getUserPermissions, auth } from '@stuvin/auth'
import type { RecordAttendanceInput } from '@stuvin/attendance'
import { createAttendanceService } from '@/lib/service-factory'
import { withTenantContext } from '@stuvin/db'
import { z } from 'zod'

const recordAttendanceSchema = z.object({
  studentId: z.string(),
  status: z.enum(['PRESENT', 'ABSENT', 'LATE', 'EXCUSED']),
  note: z.string().optional(),
})

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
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
    
    await requirePermission(ctx.userId, ctx.organizationId, 'attendance.read')
    
    const { sessionId } = await params
    const service = createAttendanceService(ctx.userId, ctx.organizationId)

    const sessionData = await withTenantContext(ctx.organizationId, async (tx) => {
      // 1. Fetch ClassSession
      const dbSession = await tx.classSession.findFirst({
        where: {
          id: sessionId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      })

      if (!dbSession) return null

      // 2. Fetch parent ClassSchedule
      const classSchedule = await tx.classSchedule.findFirst({
        where: {
          id: dbSession.classScheduleId,
          organizationId: ctx.organizationId,
          deletedAt: null,
        },
      })

      // 3. Fetch active enrollments
      const activeEnrollments = await tx.enrollment.findMany({
        where: {
          classScheduleId: dbSession.classScheduleId,
          organizationId: ctx.organizationId,
          status: 'ACTIVE',
          deletedAt: null,
        },
      })

      // Fetch customer details for active enrollments
      const participantIds = activeEnrollments.map((e) => e.customerProfileId).filter(Boolean)
      const customers = await tx.customerProfile.findMany({
        where: {
          id: { in: participantIds },
          organizationId: ctx.organizationId,
        },
        select: { id: true, fullName: true, phone: true },
      })
      const customerMap = new Map(customers.map((c) => [c.id, c]))

      const enrolledStudents = activeEnrollments.map((e) => {
        const pid = e.customerProfileId
        const c = customerMap.get(pid)
        return {
          studentId: pid,
          customerProfileId: pid,
          fullName: c?.fullName ?? 'Học viên',
          phone: c?.phone ?? null,
        }
      })

      // 4. Resolve effective instructor/teacher name
      let teacherName = 'Chưa phân công'
      const effInstructorId = dbSession.overrideInstructorProfileId ?? classSchedule?.instructorProfileId ?? ((dbSession as Record<string, unknown>).overrideTeacherId as string | undefined) ?? ((classSchedule as Record<string, unknown> | null)?.teacherId as string | undefined)
      if (effInstructorId) {
        const i = await tx.instructorProfile.findFirst({
          where: { id: effInstructorId, organizationId: ctx.organizationId },
          include: { staffProfile: { select: { fullName: true } } },
        })
        if (i?.staffProfile?.fullName) teacherName = i.staffProfile.fullName
      }

      // 5. Resolve effective room name
      let roomName: string | null = null
      const effRoomId = dbSession.overrideRoomId ?? classSchedule?.roomId
      if (effRoomId) {
        const r = await tx.room.findFirst({
          where: { id: effRoomId },
          select: { name: true },
        })
        if (r?.name) roomName = r.name
      }

      return { dbSession, classSchedule, enrolledStudents, teacherName, roomName }
    })

    if (!sessionData || !sessionData.dbSession) {
      return Response.json({ error: 'Buổi học không tồn tại' }, { status: 404 })
    }

    const { dbSession, classSchedule, enrolledStudents, teacherName, roomName } = sessionData
    const records = await service.getSessionAttendance(ctx, sessionId)

    return Response.json({
      data: {
        session: {
          id: dbSession.id,
          classScheduleId: dbSession.classScheduleId,
          className: classSchedule?.name ?? 'Lớp học',
          startsAt: dbSession.startsAt,
          endsAt: dbSession.endsAt,
          status: dbSession.status,
          teacherName,
          roomName,
        },
        enrolledStudents,
        records,
      },
    })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(
  _req: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> }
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
    
    await requirePermission(ctx.userId, ctx.organizationId, 'attendance.write')
    
    const body = await _req.json()
    const parsed = recordAttendanceSchema.parse(body)
    const { sessionId } = await params
    
    const service = createAttendanceService(ctx.userId, ctx.organizationId)
    
    // Resolve classScheduleId for the session under tenant RLS
    const dbSession = await withTenantContext(ctx.organizationId, async (tx) => {
      return tx.classSession.findFirst({
        where: { id: sessionId, organizationId: ctx.organizationId, deletedAt: null },
        select: { classScheduleId: true },
      })
    })

    if (!dbSession) {
      return Response.json({ error: 'Buổi học không tồn tại' }, { status: 404 })
    }

    const recordInput = {
      classSessionId: sessionId,
      classScheduleId: dbSession.classScheduleId,
      ...parsed,
    }

    const result = await service.recordAttendance(ctx, stripUndefined(recordInput) as RecordAttendanceInput)

    if (!result.success) {
      let status = 400
      let message = 'Không thể ghi điểm danh'
      switch (result.reason) {
        case 'SESSION_NOT_FOUND':
          status = 404
          message = 'Buổi học không tồn tại'
          break
        case 'SESSION_CANCELLED':
          status = 400
          message = 'Buổi học đã bị hủy. Không thể thực hiện điểm danh.'
          break
        case 'SESSION_COMPLETED':
          status = 400
          message = 'Buổi học đã kết thúc.'
          break
        case 'RECORD_LOCKED':
          status = 403
          message = 'Điểm danh đã được khóa do đã xử lý tài chính.'
          break
        case 'NOT_ENROLLED':
          status = 400
          message = 'Học viên không có trong danh sách đăng ký của lớp học này.'
          break
        case 'ENROLLMENT_CANCELLED':
          status = 400
          message = 'Đăng ký của học viên đã bị hủy.'
          break
      }
      return Response.json({ error: message, reason: result.reason }, { status })
    }

    return Response.json(result, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
