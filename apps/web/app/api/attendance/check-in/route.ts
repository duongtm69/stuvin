/**
 * apps/web/app/api/attendance/check-in/route.ts
 *
 * STUVIN P1.5 / D07-S02 — Unified Canonical Attendance & Check-in API
 * Used by Staff Kiosk, Staff Roster, and Teacher Attendance portal.
 *
 * Enforces:
 *   - AttendanceService.markAttendance as the single write authority
 *   - AttendanceRecord as primary truth, Enrollment status as transactional projection
 *   - GET endpoint for live front-desk kiosk search by student name or phoneNormalized
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth, getUserPermissions, requirePermission } from '@stuvin/auth'
import { withTenantContext, platformPrisma, type EnrollmentStatus, type Prisma } from '@stuvin/db'
import { getTenantContext } from '@/lib/tenant'
import { createAttendanceService, createReferralService } from '@/lib/service-factory'
import { handleApiError } from '@/lib/api-response'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const tenant = await getTenantContext()
    const url = new URL(req.url)
    const search = url.searchParams.get('search')?.trim().toLowerCase()
    const orgId = tenant?.organizationId ?? (session.user as { organizationId?: string }).organizationId

    if (!orgId) {
      return Response.json({ error: 'Missing tenant context' }, { status: 400 })
    }

    const permissions = await getUserPermissions(session.user.id, orgId)
    const ctx = {
      organizationId: orgId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions,
    }
    await requirePermission(ctx.userId, ctx.organizationId, 'attendance.read')

    const now = new Date()
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0)
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59)

    const activeStatuses: EnrollmentStatus[] = ['BOOKED', 'ACTIVE', 'ATTENDED']

    interface KioskEnrollmentItem {
      id: string
      status: EnrollmentStatus
      customerProfile: {
        fullName: string | null
        phoneNormalized: string | null
        phone: string | null
      } | null
      classSchedule: {
        name: string
      } | null
      classSession: {
        startsAt: Date
        endsAt: Date
      } | null
      entitlement: {
        offering: {
          name: string
        } | null
      } | null
      attendanceRecords: Array<{
        status: string
        checkInTime: Date | null
      }>
    }

    const whereClause: Prisma.EnrollmentWhereInput = {
      organizationId: orgId,
      deletedAt: null,
    }

    if (search) {
      whereClause.OR = [
        { customerProfile: { fullName: { contains: search, mode: 'insensitive' } } },
        { customerProfile: { phoneNormalized: { contains: search } } },
        { customerProfile: { phone: { contains: search } } },
      ]
    } else {
      whereClause.OR = [
        {
          classSession: {
            startsAt: { gte: startOfDay, lte: endOfDay },
            deletedAt: null,
          },
        },
        {
          classSessionId: null,
          status: { in: activeStatuses },
        },
      ]
    }

    const enrollments = (await withTenantContext(orgId, async (tx: Prisma.TransactionClient) => {
      return tx.enrollment.findMany({
        where: whereClause,
        include: {
          customerProfile: true,
          classSchedule: true,
          classSession: true,
          entitlement: {
            include: {
              offering: true,
            },
          },
          attendanceRecords: {
            where: { deletedAt: null },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
        orderBy: [
          { classSession: { startsAt: 'asc' } },
          { createdAt: 'desc' },
        ],
        take: 100,
      })
    })) as unknown as KioskEnrollmentItem[]

    const filtered = search
      ? enrollments.filter((e: KioskEnrollmentItem) => {
          const name = e.customerProfile?.fullName?.toLowerCase() ?? ''
          const phone = e.customerProfile?.phoneNormalized ?? e.customerProfile?.phone ?? ''
          const rawPhone = e.customerProfile?.phone ?? ''
          return name.includes(search) || phone.includes(search) || rawPhone.includes(search)
        })
      : enrollments

    return Response.json({
      success: true,
      data: filtered.map((e: KioskEnrollmentItem) => ({
        id: e.id,
        studentName: e.customerProfile?.fullName || 'Học viên',
        phone: e.customerProfile?.phoneNormalized || e.customerProfile?.phone || '',
        className: e.classSchedule?.name || 'Lớp học',
        sessionStartsAt: e.classSession?.startsAt ?? null,
        sessionEndsAt: e.classSession?.endsAt ?? null,
        status: e.status,
        attendanceStatus: e.attendanceRecords?.[0]?.status ?? 'PENDING',
        checkInTime: e.attendanceRecords?.[0]?.checkInTime ?? null,
        passName: e.entitlement?.offering?.name || (e.entitlement ? 'Gói thẻ tập' : 'Vé lẻ'),
      })),
    })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const tenant = await getTenantContext()
    const orgId = tenant?.organizationId ?? (session.user as { organizationId?: string }).organizationId

    if (!orgId) {
      return Response.json({ error: 'Missing tenant context' }, { status: 400 })
    }

    const body = await req.json()
    const { enrollmentId, status = 'ATTENDED', note } = body
    const checkInMethod = body.checkInMethod ?? 'KIOSK'

    if (!enrollmentId) {
      return Response.json({ error: 'Missing enrollmentId' }, { status: 400 })
    }

    // Require write permission first to reject unauthorized users (e.g. portal customer) with 403
    await requirePermission(session.user.id, orgId, 'attendance.write')

    const enrollment = await withTenantContext(orgId, async (tx) => {
      return tx.enrollment.findUnique({
        where: { id: enrollmentId },
        include: {
          classSchedule: true,
          customerProfile: true,
        },
      })
    })

    if (!enrollment) {
      // Cross-tenant check: if enrollment belongs to another tenant, reject with 403
      const crossEnr = await platformPrisma.enrollment.findUnique({
        where: { id: enrollmentId },
        select: { organizationId: true },
      })
      if (crossEnr && crossEnr.organizationId !== orgId) {
        return Response.json({ error: 'Tenant isolation violation' }, { status: 403 })
      }
      return Response.json({ error: 'Enrollment not found' }, { status: 404 })
    }

    if (tenant?.organizationId && enrollment.organizationId !== tenant.organizationId) {
      return Response.json({ error: 'Tenant isolation violation' }, { status: 403 })
    }

    const permissions = await getUserPermissions(session.user.id, enrollment.organizationId)
    const ctx = {
      organizationId: enrollment.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions,
    }

    // Canonical Attendance transition via AttendanceService
    const service = createAttendanceService(ctx.userId, ctx.organizationId)
    const result = await service.markAttendance(
      ctx,
      enrollmentId,
      status as 'ATTENDED' | 'NO_SHOW',
      ctx.userId,
      {
        checkInMethod,
        note,
      },
    )

    // Dispatch Attendance Notification & Settle Referral Reward
    if (status === 'ATTENDED') {
      const recipientCustomerProfileId = enrollment.customerProfileId
      if (recipientCustomerProfileId) {
        await withTenantContext(ctx.organizationId, async (tx) => {
          return tx.notification.create({
            data: {
              organizationId: ctx.organizationId,
              recipientCustomerProfileId,
              type: 'ATTENDANCE_CHECKED_IN',
              title: 'Điểm danh thành công!',
              body: `Bạn đã điểm danh thành công lớp ${enrollment.classSchedule?.name || 'học'}`,
              data: {
                enrollmentId,
                classScheduleId: enrollment.classScheduleId,
              },
              sourceEventId: enrollment.id,
              sourceEventType: 'attendance.checked_in',
              idempotencyKey: `notif:${ctx.organizationId}:${enrollment.id}:attended:${Date.now()}`,
            },
          })
        })

        // STUVIN Parity: Automatically settle referral reward if this customer was referred
        try {
          const referralService = createReferralService()
          await referralService.settleReferralOnAttendance({
            organizationId: ctx.organizationId,
            refereeCustomerId: recipientCustomerProfileId,
            enrollmentId,
            classSessionId: enrollment.classSessionId,
          })
        } catch (referralErr) {
          console.error('[Attendance Check-in] Failed to settle referral reward:', referralErr)
        }
      }
    }

    const updatedEnrollment = result.enrollment as { id?: string; status?: string } | null | undefined

    return Response.json({
      success: true,
      message: status === 'ATTENDED' ? 'Điểm danh thành công!' : 'Đã cập nhật trạng thái vắng mặt.',
      enrollment: {
        id: updatedEnrollment?.id ?? enrollment.id,
        status: updatedEnrollment?.status ?? status,
        studentName: enrollment.customerProfile?.fullName || 'Học viên',
        className: enrollment.classSchedule?.name || 'Lớp học',
      },
      attendanceRecord: result.attendanceRecord,
    })
  } catch (err) {
    return handleApiError(err)
  }
}
