import { headers } from 'next/headers'
import { type NextRequest } from 'next/server'
import { z } from 'zod'
import { auth, getUserPermissions, requirePermission } from '@stuvin/auth'
import { CANONICAL_EARLIEST_BUFFER_MS } from '@stuvin/attendance'
import { withTenantContext } from '@stuvin/db'
import { handleApiError } from '@/lib/api-response'
import { createAttendanceService } from '@/lib/service-factory'
import { requireTenant } from '@/lib/tenant'

const attendanceInput = z.object({
  customerProfileId: z.string().min(1),
  status: z.enum(['PENDING', 'PRESENT', 'ABSENT', 'LATE', 'EXCUSED']),
  note: z.string().max(500).optional(),
})

async function getAssignedSession(organizationId: string, userId: string, sessionId: string) {
  return withTenantContext(organizationId, async (tx) => {
    const profiles = await tx.instructorProfile.findMany({
      where: {
        organizationId,
        deletedAt: null,
        status: 'ACTIVE',
        OR: [
          { userId },
          { staffProfile: { is: { userId } } },
        ],
      },
      select: { id: true },
    })
    const session = await tx.classSession.findFirst({
      where: { id: sessionId, organizationId, deletedAt: null },
      select: {
        id: true,
        classScheduleId: true,
        startsAt: true,
        endsAt: true,
        status: true,
        overrideInstructorProfileId: true,
      },
    })
    if (!session || profiles.length === 0) return null
    const schedule = await tx.classSchedule.findFirst({
      where: { id: session.classScheduleId, organizationId, deletedAt: null },
      select: { id: true, name: true, classType: true, instructorProfileId: true },
    })
    if (!schedule) return null
    const effectiveInstructorId = session.overrideInstructorProfileId ?? schedule.instructorProfileId
    if (!effectiveInstructorId || !profiles.some((profile) => profile.id === effectiveInstructorId)) return null
    return { session, schedule }
  })
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
): Promise<Response> {
  try {
    const tenant = await requireTenant()
    const login = await auth.api.getSession({ headers: await headers() })
    if (!login?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    await requirePermission(login.user.id, tenant.organizationId, 'attendance.read')
    const { sessionId } = await params
    const assigned = await getAssignedSession(tenant.organizationId, login.user.id, sessionId)
    if (!assigned) return Response.json({ error: 'Buổi học không tồn tại' }, { status: 404 })

    const students = await withTenantContext(tenant.organizationId, async (tx) => {
      const enrollments = await tx.enrollment.findMany({
        where: {
          organizationId: tenant.organizationId,
          classScheduleId: assigned.schedule.id,
          deletedAt: null,
          status: { in: ['BOOKED', 'ACTIVE', 'ATTENDED', 'NO_SHOW'] },
          OR: [{ classSessionId: sessionId }, { classSessionId: null }],
        },
        select: {
          id: true,
          classSessionId: true,
          customerProfileId: true,
          customerProfile: { select: { fullName: true, phone: true, deletedAt: true } },
        },
        orderBy: { createdAt: 'desc' },
      })
      const uniqueEnrollments = new Map<string, (typeof enrollments)[number]>()
      for (const enrollment of enrollments) {
        if (enrollment.customerProfile.deletedAt) continue
        const existing = uniqueEnrollments.get(enrollment.customerProfileId)
        if (!existing || enrollment.classSessionId === sessionId) {
          uniqueEnrollments.set(enrollment.customerProfileId, enrollment)
        }
      }
      const customerIds = [...uniqueEnrollments.keys()]
      const records = customerIds.length
        ? await tx.attendanceRecord.findMany({
            where: {
              organizationId: tenant.organizationId,
              classSessionId: sessionId,
              customerProfileId: { in: customerIds },
              deletedAt: null,
            },
            select: { customerProfileId: true, status: true, note: true, lockedAt: true },
          })
        : []
      const recordMap = new Map(records.map((record) => [record.customerProfileId, record]))
      return [...uniqueEnrollments.values()].map((enrollment) => {
        const record = recordMap.get(enrollment.customerProfileId)
        return {
          enrollmentId: enrollment.id,
          customerProfileId: enrollment.customerProfileId,
          name: enrollment.customerProfile.fullName,
          phone: enrollment.customerProfile.phone,
          status: record?.status ?? 'PENDING',
          note: record?.note ?? null,
          locked: Boolean(record?.lockedAt),
        }
      }).sort((a, b) => a.name.localeCompare(b.name, 'vi'))
    })

    return Response.json({
      session: {
        id: assigned.session.id,
        className: assigned.schedule.name,
        classType: assigned.schedule.classType,
        startsAt: assigned.session.startsAt,
        endsAt: assigned.session.endsAt,
        status: assigned.session.status,
      },
      timezone: tenant.timezone,
      canMark: assigned.session.status !== 'CANCELLED'
        && assigned.session.status !== 'COMPLETED'
        && Date.now() >= assigned.session.startsAt.getTime() - CANONICAL_EARLIEST_BUFFER_MS,
      students,
    })
  } catch (error) {
    return handleApiError(error)
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ sessionId: string }> },
): Promise<Response> {
  try {
    const tenant = await requireTenant()
    const login = await auth.api.getSession({ headers: await headers() })
    if (!login?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    await requirePermission(login.user.id, tenant.organizationId, 'attendance.write')
    const { sessionId } = await params
    const input = attendanceInput.parse(await request.json())
    const assigned = await getAssignedSession(tenant.organizationId, login.user.id, sessionId)
    if (!assigned) return Response.json({ error: 'Buổi học không tồn tại' }, { status: 404 })
    if (assigned.session.status === 'CANCELLED' || assigned.session.status === 'COMPLETED') {
      return Response.json({ error: 'Buổi học đã kết thúc hoặc bị hủy' }, { status: 409 })
    }
    if (Date.now() < assigned.session.startsAt.getTime() - CANONICAL_EARLIEST_BUFFER_MS) {
      return Response.json({ error: 'Chưa đến thời gian điểm danh của buổi học' }, { status: 409 })
    }

    const enrollment = await withTenantContext(tenant.organizationId, async (tx) => tx.enrollment.findFirst({
      where: {
        organizationId: tenant.organizationId,
        classScheduleId: assigned.schedule.id,
        customerProfileId: input.customerProfileId,
        deletedAt: null,
        status: { in: ['BOOKED', 'ACTIVE', 'ATTENDED', 'NO_SHOW'] },
        OR: [{ classSessionId: sessionId }, { classSessionId: null }],
      },
      select: { id: true },
    }))
    if (!enrollment) return Response.json({ error: 'Học viên không thuộc ca học này' }, { status: 404 })

    const permissions = await getUserPermissions(login.user.id, tenant.organizationId)
    const ctx = {
      organizationId: tenant.organizationId,
      userId: login.user.id,
      role: (login.user as { role?: string }).role ?? 'MEMBER',
      permissions,
    }
    const service = createAttendanceService(ctx.userId, ctx.organizationId)
    try {
      const result = await service.transitionAttendance(ctx, {
        classSessionId: sessionId,
        classScheduleId: assigned.schedule.id,
        enrollmentId: enrollment.id,
        customerProfileId: input.customerProfileId,
        status: input.status,
        markedBy: ctx.userId,
        checkInMethod: 'MANUAL',
        ...(input.note !== undefined ? { note: input.note } : {}),
      })
      return Response.json({ success: true, record: result.attendanceRecord })
    } catch (error) {
      if (error instanceof Error && /^(RECORD_LOCKED|SESSION_CANCELLED|SESSION_COMPLETED|CUSTOMER_INACTIVE_OR_DELETED):/.test(error.message)) {
        return Response.json({ error: 'Không thể cập nhật điểm danh vì ca học hoặc hồ sơ đã bị khóa' }, { status: 409 })
      }
      throw error
    }
  } catch (error) {
    return handleApiError(error)
  }
}
