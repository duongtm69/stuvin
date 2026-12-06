/**
 * apps/web/app/api/dashboard/route.ts
 *
 * Comprehensive Studio Dashboard API (STUVIN Parity).
 * Supports dynamic interval queries for Quick Overview & Sales Trend.
 * 100% real production database queries (Prisma) with zero mock data.
 */

import { NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions, ForbiddenError, normalizeStudioRole } from '@stuvin/auth'
import { prisma, withTenantContext } from '@stuvin/db'

export const dynamic = 'force-dynamic'

interface DayInfo {
  date: Date
  dateString: string
  dateLabel: string
  dayNameEn: string
  dayNameVi: string
}

interface IntervalRange {
  start: Date
  end: Date
  previousStart: Date
  previousEnd: Date
  days: DayInfo[]
}

function computeIntervalRange(interval: string, now: Date): IntervalRange {
  const pad = (n: number) => String(n).padStart(2, '0')
  const dayNamesEn = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const dayNamesVi = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']

  const makeDayInfo = (d: Date): DayInfo => ({
    date: new Date(d),
    dateString: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    dateLabel: `${pad(d.getMonth() + 1)}/${pad(d.getDate())}/${d.getFullYear()}`,
    dayNameEn: dayNamesEn[d.getDay()] || '',
    dayNameVi: dayNamesVi[d.getDay()] || '',
  })

  const startOfDay = (d: Date) => {
    const res = new Date(d)
    res.setHours(0, 0, 0, 0)
    return res
  }
  const endOfDay = (d: Date) => {
    const res = new Date(d)
    res.setHours(23, 59, 59, 999)
    return res
  }

  const todayStart = startOfDay(now)
  const todayEnd = endOfDay(now)

  switch (interval) {
    case 'today': {
      const yStart = new Date(todayStart)
      yStart.setDate(todayStart.getDate() - 1)
      const yEnd = endOfDay(yStart)
      return {
        start: todayStart,
        end: todayEnd,
        previousStart: yStart,
        previousEnd: yEnd,
        days: [makeDayInfo(now)],
      }
    }
    case 'yesterday': {
      const yStart = new Date(todayStart)
      yStart.setDate(todayStart.getDate() - 1)
      const yEnd = endOfDay(yStart)
      const prevStart = new Date(todayStart)
      prevStart.setDate(todayStart.getDate() - 2)
      const prevEnd = endOfDay(prevStart)
      return {
        start: yStart,
        end: yEnd,
        previousStart: prevStart,
        previousEnd: prevEnd,
        days: [makeDayInfo(yStart)],
      }
    }
    case 'this_week': {
      const dayOfWeek = (now.getDay() + 6) % 7 // Mon=0 .. Sun=6
      const mon = new Date(todayStart)
      mon.setDate(todayStart.getDate() - dayOfWeek)
      const sun = new Date(mon)
      sun.setDate(mon.getDate() + 6)
      const sunEnd = endOfDay(sun)

      const prevMon = new Date(mon)
      prevMon.setDate(mon.getDate() - 7)
      const prevSunEnd = endOfDay(new Date(prevMon.getTime() + 6 * 86400000))

      const days: DayInfo[] = []
      for (let i = 0; i < 7; i++) {
        const d = new Date(mon)
        d.setDate(mon.getDate() + i)
        days.push(makeDayInfo(d))
      }
      return {
        start: mon,
        end: sunEnd,
        previousStart: prevMon,
        previousEnd: prevSunEnd,
        days,
      }
    }
    case 'last_week': {
      const dayOfWeek = (now.getDay() + 6) % 7
      const thisMon = new Date(todayStart)
      thisMon.setDate(todayStart.getDate() - dayOfWeek)

      const lastMon = new Date(thisMon)
      lastMon.setDate(thisMon.getDate() - 7)
      const lastSun = new Date(lastMon)
      lastSun.setDate(lastMon.getDate() + 6)
      const lastSunEnd = endOfDay(lastSun)

      const prevMon = new Date(lastMon)
      prevMon.setDate(lastMon.getDate() - 7)
      const prevSunEnd = endOfDay(new Date(prevMon.getTime() + 6 * 86400000))

      const days: DayInfo[] = []
      for (let i = 0; i < 7; i++) {
        const d = new Date(lastMon)
        d.setDate(lastMon.getDate() + i)
        days.push(makeDayInfo(d))
      }
      return {
        start: lastMon,
        end: lastSunEnd,
        previousStart: prevMon,
        previousEnd: prevSunEnd,
        days,
      }
    }
    case 'this_month': {
      const mStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0)
      const mEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999)

      const prevMStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0)
      const prevMEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999)

      const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
      const days: DayInfo[] = []
      for (let i = 1; i <= daysInMonth; i++) {
        const d = new Date(now.getFullYear(), now.getMonth(), i)
        days.push(makeDayInfo(d))
      }
      return {
        start: mStart,
        end: mEnd,
        previousStart: prevMStart,
        previousEnd: prevMEnd,
        days,
      }
    }
    case 'last_month': {
      const lmStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0)
      const lmEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999)

      const prev2MStart = new Date(now.getFullYear(), now.getMonth() - 2, 1, 0, 0, 0, 0)
      const prev2MEnd = new Date(now.getFullYear(), now.getMonth() - 1, 0, 23, 59, 59, 999)

      const daysInMonth = lmEnd.getDate()
      const days: DayInfo[] = []
      for (let i = 1; i <= daysInMonth; i++) {
        const d = new Date(now.getFullYear(), now.getMonth() - 1, i)
        days.push(makeDayInfo(d))
      }
      return {
        start: lmStart,
        end: lmEnd,
        previousStart: prev2MStart,
        previousEnd: prev2MEnd,
        days,
      }
    }
    case 'last_30_days': {
      const dStart = new Date(todayStart)
      dStart.setDate(todayStart.getDate() - 29)
      const prevStart = new Date(todayStart)
      prevStart.setDate(todayStart.getDate() - 59)
      const prevEnd = new Date(todayStart)
      prevEnd.setDate(todayStart.getDate() - 30)
      const prevEndFinal = endOfDay(prevEnd)

      const days: DayInfo[] = []
      for (let i = 29; i >= 0; i--) {
        const d = new Date(now)
        d.setDate(now.getDate() - i)
        days.push(makeDayInfo(d))
      }
      return {
        start: dStart,
        end: todayEnd,
        previousStart: prevStart,
        previousEnd: prevEndFinal,
        days,
      }
    }
    case 'last_7_days':
    default: {
      const dStart = new Date(todayStart)
      dStart.setDate(todayStart.getDate() - 6)
      const prevStart = new Date(todayStart)
      prevStart.setDate(todayStart.getDate() - 13)
      const prevEnd = new Date(todayStart)
      prevEnd.setDate(todayStart.getDate() - 7)
      const prevEndFinal = endOfDay(prevEnd)

      const days: DayInfo[] = []
      for (let i = 6; i >= 0; i--) {
        const d = new Date(now)
        d.setDate(now.getDate() - i)
        days.push(makeDayInfo(d))
      }
      return {
        start: dStart,
        end: todayEnd,
        previousStart: prevStart,
        previousEnd: prevEndFinal,
        days,
      }
    }
  }
}

export async function GET(req: Request): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })

    const orgId = webCtx.organizationId
    const permissions = await getUserPermissions(session.user.id, orgId)
    const dashboard = await withTenantContext(
      orgId,
      async (tx) => {
        const membership = await tx.membership.findFirst({
          where: {
            userId: session.user.id,
            organizationId: orgId,
            deletedAt: null,
          },
          select: { role: true },
        })
        const userRole = normalizeStudioRole(membership?.role || 'INSTRUCTOR')

        const hasDashboardAccess =
          permissions.includes('*') ||
          permissions.includes('analytics.read') ||
          permissions.includes('org.settings.read') ||
          permissions.includes('class.read') ||
          permissions.includes('attendance.read') ||
          permissions.includes('team.read') ||
          permissions.includes('student.read') ||
          permissions.includes('customer.read')

        if (!hasDashboardAccess) {
          throw new ForbiddenError('class.read')
        }

        const canViewFinancials =
          permissions.includes('*') ||
          permissions.includes('org.admin') ||
          permissions.includes('finance.read') ||
          permissions.includes('payroll.view')

        const url = new URL(req.url)
        const searchParams = url.searchParams
        const overviewInterval = searchParams.get('overviewInterval') || 'this_week'
        const salesInterval = searchParams.get('salesInterval') || 'last_7_days'

        const currency = webCtx.currency || 'VND'
        const now = new Date()

        const overviewRange = computeIntervalRange(overviewInterval, now)
        const salesRange = computeIntervalRange(salesInterval, now)

        // Run parallel database queries
        const [
          org,
          overviewPaidInvoices,
          overviewEnrollments,
          overviewAppointments,
          overviewNewCustomerProfiles,
          overviewNewMemberships,
          overviewIntroExpirations,
          overviewCancelledEntitlements,
          overviewFailedPaymentsCount,
          overviewVoidInvoices,
          salesPaidInvoices,
          salesPrevPaidInvoices,
          upcomingSessions,
          upcomingApts,
          recentAuditLogs,
          staffTasks,
        ] = await Promise.all([
          // Org settings
          tx.organization.findUnique({
            where: { id: orgId },
            select: { id: true, name: true, settings: true, currency: true },
          }),

          // 1. Overview Paid Invoices
          tx.invoice.findMany({
            where: {
              organizationId: orgId,
              status: 'PAID',
              createdAt: { gte: overviewRange.start, lte: overviewRange.end },
            },
            select: { id: true, amount: true, sourceType: true },
          }),

          // 2. Overview Bookings / Enrollments
          tx.enrollment.findMany({
            where: {
              organizationId: orgId,
              status: 'ACTIVE',
              createdAt: { gte: overviewRange.start, lte: overviewRange.end },
              deletedAt: null,
            },
            select: { id: true, customerProfileId: true },
          }),

          // 3. Overview Appointments
          tx.appointment.findMany({
            where: {
              organizationId: orgId,
              startAt: { gte: overviewRange.start, lte: overviewRange.end },
              deletedAt: null,
            },
            select: { id: true, priceAmount: true },
          }),

          // 4. Overview New Customer Profiles
          tx.customerProfile.findMany({
            where: {
              organizationId: orgId,
              createdAt: { gte: overviewRange.start, lte: overviewRange.end },
              deletedAt: null,
            },
            select: { id: true },
          }),

          // 5. Overview New Memberships / Entitlements
          tx.entitlement.findMany({
            where: {
              organizationId: orgId,
              status: 'ACTIVE',
              createdAt: { gte: overviewRange.start, lte: overviewRange.end },
              deletedAt: null,
            },
            select: { id: true },
          }),

          // 6. Intro offer expirations
          tx.entitlement.count({
            where: {
              organizationId: orgId,
              tier: 'TRIAL',
              validUntil: { gte: overviewRange.start, lte: overviewRange.end },
              deletedAt: null,
            },
          }),

          // 7. Cancelled entitlements
          tx.entitlement.findMany({
            where: {
              organizationId: orgId,
              status: 'CANCELLED',
              updatedAt: { gte: overviewRange.start, lte: overviewRange.end },
              deletedAt: null,
            },
            include: {
              invoice: { select: { amount: true } },
            },
          }),

          // 8. Failed entitlement payments count
          tx.entitlement.count({
            where: {
              organizationId: orgId,
              failedPaymentCount: { gt: 0 },
              updatedAt: { gte: overviewRange.start, lte: overviewRange.end },
              deletedAt: null,
            },
          }),

          // 9. Void / failed invoices in overview
          tx.invoice.findMany({
            where: {
              organizationId: orgId,
              status: { in: ['CANCELLED', 'PENDING'] },
              createdAt: { gte: overviewRange.start, lte: overviewRange.end },
            },
            select: { id: true, amount: true },
          }),

          // 10. Sales Range Invoices
          tx.invoice.findMany({
            where: {
              organizationId: orgId,
              status: 'PAID',
              createdAt: { gte: salesRange.start, lte: salesRange.end },
            },
            select: { id: true, amount: true, createdAt: true },
          }),

          // 11. Sales Previous Period Invoices
          tx.invoice.findMany({
            where: {
              organizationId: orgId,
              status: 'PAID',
              createdAt: {
                gte: salesRange.previousStart,
                lte: salesRange.previousEnd,
              },
            },
            select: { id: true, amount: true },
          }),

          // 12. Upcoming Class Sessions
          tx.classSession.findMany({
            where: {
              organizationId: orgId,
              startsAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
              status: { in: ['SCHEDULED', 'ONGOING'] },
              deletedAt: null,
            },
            orderBy: { startsAt: 'asc' },
            take: 8,
          }),

          // 13. Upcoming Appointments
          tx.appointment.findMany({
            where: {
              organizationId: orgId,
              startAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
              status: { in: ['REQUESTED', 'CONFIRMED'] },
              deletedAt: null,
            },
            include: {
              customerProfile: {
                select: { id: true, fullName: true, email: true, phone: true },
              },
              offering: { select: { id: true, name: true, type: true } },
            },
            orderBy: { startAt: 'asc' },
            take: 8,
          }),

          // 14. Recent Activity Logs
          tx.auditLogBusiness.findMany({
            where: { organizationId: orgId },
            orderBy: { createdAt: 'desc' },
            take: 12,
          }),

          // 15. Staff Tasks (Pending only)
          tx.staffTask.findMany({
            where: {
              organizationId: orgId,
              deletedAt: null,
              status: { not: 'DONE' },
            },
            include: {
              assignee: {
                select: {
                  id: true,
                  fullName: true,
                },
              },
            },
            orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
          }),
        ])

        // Fetch Class Schedules, Rooms, Locations & Teachers
        const scheduleIds = Array.from(
          new Set(upcomingSessions.map((s: { classScheduleId: string }) => s.classScheduleId)),
        )
        const [schedules, teachers, allEnrollments] = await Promise.all([
          tx.classSchedule.findMany({
            where: { id: { in: scheduleIds }, deletedAt: null },
            include: {
              location: true,
              room: true,
            },
          }),
          tx.instructorProfile.findMany({
            where: { organizationId: orgId, deletedAt: null },
            include: { staffProfile: true },
          }),
          tx.enrollment.findMany({
            where: {
              organizationId: orgId,
              classScheduleId: { in: scheduleIds },
              status: 'ACTIVE',
              deletedAt: null,
            },
            select: { id: true, classScheduleId: true },
          }),
        ])

        const scheduleMap = new Map(schedules.map((sc) => [sc.id, sc]))
        const teacherMap = new Map(
          teachers.map((t: any) => [
            t.id,
            {
              id: t.id,
              fullName: t.staffProfile?.fullName ?? t.fullName ?? 'Huấn luyện viên',
              avatarUrl: t.staffProfile?.avatarUrl ?? t.avatarUrl ?? null,
            },
          ]),
        )

        // Count enrollments per schedule
        const enrollmentCountMap = new Map<string, number>()
        for (const enr of allEnrollments) {
          const count = enrollmentCountMap.get(enr.classScheduleId) || 0
          enrollmentCountMap.set(enr.classScheduleId, count + 1)
        }

        // First-time visitors: customers who enrolled during overview range and had no enrollment before overview range
        const enrolledCustomerIds = Array.from(
          new Set(overviewEnrollments.map((e) => e.customerProfileId).filter(Boolean)),
        ) as string[]
        let firstTimeVisitorsCount = 0
        if (enrolledCustomerIds.length > 0) {
          const priorEnrollments = await tx.enrollment.findMany({
            where: {
              organizationId: orgId,
              customerProfileId: { in: enrolledCustomerIds },
              createdAt: { lt: overviewRange.start },
              deletedAt: null,
            },
            select: { customerProfileId: true },
          })
          const priorCustomerIds = new Set(priorEnrollments.map((p) => p.customerProfileId))
          firstTimeVisitorsCount = enrolledCustomerIds.filter((id) => !priorCustomerIds.has(id)).length
        }

        // 3. Aggregate Quick Overview
        const overviewSalesSum = overviewPaidInvoices.reduce(
          (sum: number, inv: { amount: unknown }) => sum + Number(inv.amount),
          0,
        )
        const overviewBookingsCount = overviewEnrollments.length + overviewAppointments.length
        const overviewNewCustomersCount = overviewNewCustomerProfiles.length
        const overviewNewMembersCount = overviewNewMemberships.length

        const membershipSalesAmount = overviewPaidInvoices
          .filter((inv: { sourceType: string }) => inv.sourceType === 'PACKAGE' || inv.sourceType === 'ENROLLMENT')
          .reduce((sum: number, inv: { amount: unknown }) => sum + Number(inv.amount), 0)

        const recurringPaymentsSum = overviewPaidInvoices
          .filter((inv: { sourceType: string }) => inv.sourceType === 'PACKAGE')
          .reduce((sum: number, inv: { amount: unknown }) => sum + Number(inv.amount), 0)

        const failedPaymentsAmount = overviewVoidInvoices.reduce(
          (sum: number, inv: { amount: unknown }) => sum + Number(inv.amount),
          0,
        )

        const renewalCancelledAmount = (
          overviewCancelledEntitlements as Array<{
            invoice?: { amount: unknown } | null
          }>
        ).reduce((sum: number, ent) => sum + Number(ent.invoice?.amount || 0), 0)

        const quickOverview = {
          totalSales: overviewSalesSum,
          totalBookings: overviewBookingsCount,
          newCustomers: overviewNewCustomersCount,
          newMembers: overviewNewMembersCount,
          firstTimeVisitors: firstTimeVisitorsCount,
          introOfferExpirations: overviewIntroExpirations,
          newMembershipSales: {
            amount: membershipSalesAmount,
            count: overviewNewMembersCount,
          },
          renewalCancellations: {
            amount: renewalCancelledAmount,
            count: overviewCancelledEntitlements.length,
          },
          recurringPayments: {
            amount: recurringPaymentsSum,
            count: overviewPaidInvoices.filter((inv) => inv.sourceType === 'PACKAGE').length,
          },
          failedMembershipPayments: {
            amount: failedPaymentsAmount,
            count: overviewFailedPaymentsCount + overviewVoidInvoices.length,
          },
          currency,
        }

        // 4. Aggregate Sales Trend (Timezone-safe day grouping)
        const salesDaysData = salesRange.days.map((d) => {
          const dStart = new Date(d.date)
          dStart.setHours(0, 0, 0, 0)
          const dEnd = new Date(d.date)
          dEnd.setHours(23, 59, 59, 999)

          const dayInvoices = salesPaidInvoices.filter((inv: { createdAt: Date }) => {
            const t = new Date(inv.createdAt).getTime()
            return t >= dStart.getTime() && t <= dEnd.getTime()
          })
          const dayAmount = dayInvoices.reduce((sum: number, inv: { amount: unknown }) => sum + Number(inv.amount), 0)
          return {
            date: d.dateString,
            dateLabel: d.dateLabel,
            dayName: d.dayNameEn,
            dayNameVi: d.dayNameVi,
            amount: dayAmount,
            bookingsCount: dayInvoices.length,
          }
        })

        const currentSalesTotal = salesPaidInvoices.reduce(
          (sum: number, inv: { amount: unknown }) => sum + Number(inv.amount),
          0,
        )
        const previousSalesTotal = salesPrevPaidInvoices.reduce(
          (sum: number, inv: { amount: unknown }) => sum + Number(inv.amount),
          0,
        )

        let percentageChange = 0
        if (previousSalesTotal > 0) {
          percentageChange = Math.round(((currentSalesTotal - previousSalesTotal) / previousSalesTotal) * 100)
        } else if (currentSalesTotal > 0) {
          percentageChange = 100
        }

        // 5. Format Upcoming Classes
        const formattedUpcomingClasses = upcomingSessions.map((sess: (typeof upcomingSessions)[number]) => {
          const sch = scheduleMap.get(sess.classScheduleId)
          const tId = sess.overrideInstructorProfileId || sch?.instructorProfileId
          const teacher = tId ? teacherMap.get(tId) : null
          const maxCap = sch?.maxCapacity ?? 15
          const enrolledCount = enrollmentCountMap.get(sess.classScheduleId) || 0
          const spotsLeft = Math.max(0, maxCap - enrolledCount)

          return {
            id: sess.id,
            classScheduleId: sess.classScheduleId,
            className: sch?.name || 'Lớp học',
            instructorProfileId: tId || null,
            teacherId: tId || null,
            instructorName: teacher?.fullName || 'Huấn luyện viên',
            teacherName: teacher?.fullName || 'Huấn luyện viên',
            teacherAvatar: teacher?.avatarUrl || null,
            startsAt: sess.startsAt.toISOString(),
            endsAt: sess.endsAt.toISOString(),
            roomName: sch?.room?.name || 'Phòng Lotus',
            locationId: sch?.locationId || null,
            locationName: sch?.location?.name || 'Studio chính',
            enrolledCount,
            maxCapacity: maxCap,
            spotsLeft,
            status: sess.status,
          }
        })

        // 6. Format Upcoming Appointments
        const formattedUpcomingAppointments = upcomingApts.map((apt: (typeof upcomingApts)[number]) => {
          const aptInstructorId = apt.instructorProfileId
          const teacher = aptInstructorId ? teacherMap.get(aptInstructorId) : null
          const targetCustomerId = apt.customerProfileId || (apt as any).studentId || (apt as any).customerId || null
          return {
            id: apt.id,
            serviceName: apt.offering?.name || 'Kèm riêng 1-1',
            studentId: targetCustomerId,
            studentName: apt.customerProfile?.fullName || 'Học viên',
            studentPhone: apt.customerProfile?.phone || null,
            instructorProfileId: aptInstructorId || null,
            teacherId: aptInstructorId || null,
            instructorName: teacher?.fullName || 'Huấn luyện viên',
            teacherName: teacher?.fullName || 'Huấn luyện viên',
            startAt: apt.startAt.toISOString(),
            endAt: apt.endAt.toISOString(),
            durationMinutes: apt.durationMinutes,
            priceAmount: Number(apt.priceAmount),
            currency: apt.currency || currency,
            status: apt.status,
            notes: apt.notes,
          }
        })

        // 7. Format Recent Activity Feed
        const formattedRecentActivity = recentAuditLogs.map((log: (typeof recentAuditLogs)[number]) => {
          const meta = (typeof log.metadata === 'object' && log.metadata !== null ? log.metadata : {}) as Record<
            string,
            unknown
          >
          const after = (typeof log.after === 'object' && log.after !== null ? log.after : {}) as Record<
            string,
            unknown
          >

          let actorName = String(meta.studentName || meta.customerName || meta.teacherName || meta.staffName || 'Admin')
          let actorHref: string | null = null
          let actionText = 'updated'
          let actionTextVi = 'đã cập nhật'
          let targetName = ''
          let targetHref: string | null = null

          if (meta.studentId) actorHref = `/customers/${meta.studentId}`
          else if (meta.customerId) actorHref = `/customers/${meta.customerId}`
          else if (meta.teacherId || meta.instructorProfileId) actorHref = '/team'

          if (log.action === 'enrolled') {
            actorName = String(meta.studentName || 'Học viên')
            if (meta.studentId) actorHref = `/customers/${meta.studentId}`
            else if (log.actorId && log.actorId.startsWith('stu_')) actorHref = `/customers/${log.actorId}`
            actionText = 'enrolled in class'
            actionTextVi = 'đã đăng ký lớp học'
            targetName = String(meta.className || 'Lớp học')
            targetHref = '/classes'
          } else if (log.action === 'paid') {
            actorName = String(meta.customerName || meta.studentName || 'Khách hàng')
            if (meta.customerId || meta.studentId) actorHref = `/customers/${meta.customerId || meta.studentId}`
            else actorHref = '/finance'
            actionText = 'paid invoice for'
            actionTextVi = 'đã thanh toán'
            targetName = String(meta.description || `${Number(meta.amount || 0).toLocaleString('vi-VN')} VND`)
            targetHref = '/finance'
          } else if (log.action === 'checked_in') {
            actorName = String(meta.teacherName || 'Huấn luyện viên')
            if (meta.teacherId) actorHref = `/teachers/${meta.teacherId}`
            else if (log.actorId && log.actorId.startsWith('tch_')) actorHref = `/teachers/${log.actorId}`
            else actorHref = '/team'
            actionText = 'completed attendance check-in for'
            actionTextVi = 'đã hoàn thành điểm danh'
            targetName = String(meta.className || 'Lớp học')
            targetHref = '/classes'
          } else if (log.action === 'appointment_booked') {
            actorName = String(meta.studentName || 'Học viên')
            if (meta.studentId) actorHref = `/customers/${meta.studentId}`
            else if (log.actorId) actorHref = `/customers/${log.actorId}`
            actionText = 'booked an appointment to'
            actionTextVi = 'đã đặt lịch hẹn'
            targetName = String(meta.serviceName || 'Lịch hẹn 1-1')
            targetHref = '/appointments'
          } else if (log.action === 'ticket_purchased') {
            actorName = String(meta.studentName || meta.customerName || 'Học viên')
            if (meta.studentId || meta.customerId) actorHref = `/customers/${meta.studentId || meta.customerId}`
            actionText = 'purchased a ticket to'
            actionTextVi = 'đã mua vé'
            targetName = String(meta.ticketName || meta.className || 'Gói tập')
            targetHref = '/classes'
          } else if (log.action === 'customer_created') {
            actorName = String(meta.customerName || 'Khách hàng mới')
            actorHref = log.entityId ? `/customers/${log.entityId}` : '/customers'
            actionText = 'profile was created'
            actionTextVi = 'hồ sơ mới được tạo'
            targetName = String(meta.email || '')
            targetHref = actorHref
          } else if (
            log.action === 'task_completed' ||
            (log.entity === 'StaffTask' && (meta.newStatus === 'DONE' || after.status === 'DONE'))
          ) {
            actorName = String(meta.staffName || 'Admin')
            actorHref = '/team'
            actionText = 'completed task'
            actionTextVi = 'đã hoàn thành công việc'
            targetName = String(after.title || meta.taskTitle || 'Công việc')
            targetHref = '/tasks'
          } else if (
            log.entity === 'StaffTask' &&
            (log.action === 'task_status_changed' || log.action === 'task_created')
          ) {
            actorName = String(meta.staffName || 'Admin')
            actorHref = '/team'
            actionText = log.action === 'task_created' ? 'created task' : 'updated task'
            actionTextVi = log.action === 'task_created' ? 'đã tạo công việc' : 'đã cập nhật công việc'
            targetName = String(after.title || meta.taskTitle || 'Công việc')
            targetHref = '/tasks'
          } else {
            // Fallback for any other audit log
            if (log.entity === 'Invoice') {
              actorName = 'Khách hàng'
              actorHref = '/finance'
              actionText = 'invoice updated'
              actionTextVi = 'hóa đơn được cập nhật'
              targetName = String(meta.description || 'Hóa đơn')
              targetHref = '/finance'
            } else if (log.entity === 'Enrollment') {
              actorName = 'Học viên'
              actorHref = '/customers'
              actionText = 'class booking'
              actionTextVi = 'đăng ký lớp học'
              targetName = String(meta.className || 'Lớp học')
              targetHref = '/classes'
            } else if (log.entity === 'Appointment') {
              actorName = 'Học viên'
              actorHref = '/customers'
              actionText = 'private appointment'
              actionTextVi = 'lịch hẹn kèm riêng'
              targetName = String(meta.serviceName || 'Lịch hẹn')
              targetHref = '/appointments'
            } else {
              actorName = 'Hệ thống'
              actorHref = '/dashboard'
              actionText = log.action.replace(/_/g, ' ')
              actionTextVi = 'đã cập nhật'
              targetName = log.entity
              targetHref = '/dashboard'
            }
          }

          return {
            id: log.id,
            actorName,
            actorHref,
            actionText,
            actionTextVi,
            targetName,
            targetHref,
            title: `${actorName} ${actionTextVi} ${targetName}`.trim(),
            titleEn: `${actorName} ${actionText} ${targetName}`.trim(),
            description: targetName,
            descriptionEn: targetName,
            timestamp: log.createdAt.toISOString(),
            entity: log.entity,
            action: log.action,
          }
        })

        const orgSettings = (
          typeof org?.settings === 'object' && org?.settings !== null ? org?.settings : {}
        ) as Record<string, unknown>
        const onboarding = (
          typeof orgSettings.onboarding === 'object' && orgSettings.onboarding !== null ? orgSettings.onboarding : {}
        ) as Record<string, unknown>

        // Resolve task linked classes and customers
        const taskClassIds = Array.from(new Set(staffTasks.map((t: any) => t.classId).filter(Boolean))) as string[]
        const taskStudentIds = Array.from(
          new Set(staffTasks.map((t: any) => t.customerProfileId).filter(Boolean)),
        ) as string[]

        const [taskClasses, taskCustomerProfiles] = await Promise.all([
          taskClassIds.length > 0
            ? tx.classSchedule.findMany({
                where: {
                  id: { in: taskClassIds },
                  organizationId: orgId,
                  deletedAt: null,
                },
                select: { id: true, name: true },
              })
            : [],
          taskStudentIds.length > 0
            ? tx.customerProfile.findMany({
                where: {
                  id: { in: taskStudentIds },
                  organizationId: orgId,
                  deletedAt: null,
                },
                select: { id: true, fullName: true },
              })
            : [],
        ])

        const taskClassMap = new Map(taskClasses.map((c) => [c.id, c.name]))
        const taskCustomerMap = new Map<string, string>()
        for (const cp of taskCustomerProfiles) {
          if (cp.id && cp.fullName) taskCustomerMap.set(cp.id, cp.fullName)
        }

        return {
          canViewFinancials,
          userRole,
          quickOverview: canViewFinancials ? quickOverview : null,
          overviewInterval,
          salesInterval,
          sales7Days: canViewFinancials
            ? {
                totalAmount: currentSalesTotal,
                percentageChange,
                currency,
                days: salesDaysData,
              }
            : null,
          upcomingClasses: formattedUpcomingClasses,
          upcomingAppointments: formattedUpcomingAppointments,
          recentActivity: formattedRecentActivity,
          tasks: staffTasks.map((t: any) => ({
            id: t.id,
            title: t.title,
            description: t.description,
            status: t.status,
            dueDate: t.dueDate ? t.dueDate.toISOString() : null,
            createdAt: t.createdAt.toISOString(),
            assigneeName: t.assignee?.fullName || null,
            assigneeId: t.assigneeId || null,
            classId: t.classId || null,
            className: t.classId ? taskClassMap.get(t.classId) || null : null,
            studentId: t.customerProfileId || null,
            customerName: t.customerProfileId ? taskCustomerMap.get(t.customerProfileId) || null : null,
            sendReminder: Boolean(t.sendReminder),
          })),
          onboarding,
          organizationName: org?.name || 'Pilot Studio Vietnam',
        }
      },
      prisma,
    )

    return NextResponse.json(dashboard)
  } catch (err) {
    return handleApiError(err)
  }
}
