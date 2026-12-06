import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { readBusinessCashReport } from '@/lib/business-cash-report'

function csvCell(value: unknown): string {
  const raw = String(value ?? '')
  const formulaSafe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw
  return `"${formulaSafe.replace(/"/g, '""')}"`
}

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    const reportType = req.nextUrl.searchParams.get('type') || 'all'
    const format = req.nextUrl.searchParams.get('format')
    const days = Number(req.nextUrl.searchParams.get('days') ?? '30')
    if (!Number.isInteger(days) || days < 1 || days > 365 ||
      !['all', 'revenue', 'teachers', 'classes'].includes(reportType) ||
      (format !== null && format !== 'csv')) {
      return Response.json({ error: 'Tham số báo cáo không hợp lệ' }, { status: 400 })
    }

    const organizationId = webCtx.organizationId
    return await withTenantContext(organizationId, async tx => {
      await requirePermission(session.user.id, organizationId, 'analytics.read', tx)
      const now = new Date()
      const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000)
      const [cash, instructors, schedules, sessions] = await Promise.all([
        (async () => {
          const organization = await tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { currency: true } })
          return readBusinessCashReport(tx, { organizationId, currency: organization.currency, from: since, to: now })
        })(),
        tx.instructorProfile.findMany({
          where: { organizationId, deletedAt: null },
          include: { staffProfile: true },
        }),
        tx.classSchedule.findMany({
          where: { organizationId, deletedAt: null },
          select: { id: true, name: true, instructorProfileId: true, maxCapacity: true },
        }),
        tx.classSession.findMany({
          where: {
            organizationId, deletedAt: null,
            status: { not: 'CANCELLED' },
            startsAt: { gte: since, lt: now },
          },
          select: { id: true, classScheduleId: true, overrideInstructorProfileId: true },
        }),
      ])

      const { currency: reportCurrency, revenueBreakdown } = cash

      const sessionIds = sessions.map((item) => item.id)
      const [enrollments, attendance] = sessionIds.length ? await Promise.all([
        tx.enrollment.findMany({
          where: {
            organizationId, classSessionId: { in: sessionIds }, deletedAt: null,
            status: { in: ['BOOKED', 'ACTIVE', 'ATTENDED', 'NO_SHOW', 'COMPLETED'] },
          },
          select: { classSessionId: true, customerProfileId: true },
        }),
        tx.attendanceRecord.findMany({
          where: {
            organizationId, classSessionId: { in: sessionIds }, deletedAt: null,
            status: { in: ['PRESENT', 'LATE'] },
          },
          select: { classSessionId: true, customerProfileId: true },
        }),
      ]) : [[], []]
      const scheduleById = new Map(schedules.map((item) => [item.id, item]))
      const bookedBySession = new Map<string, Set<string>>()
      const attendedBySession = new Map<string, Set<string>>()
      for (const enrollment of enrollments) {
        if (!enrollment.classSessionId) continue
        const students = bookedBySession.get(enrollment.classSessionId) || new Set<string>()
        students.add(enrollment.customerProfileId)
        bookedBySession.set(enrollment.classSessionId, students)
      }
      for (const record of attendance) {
        const students = attendedBySession.get(record.classSessionId) || new Set<string>()
        students.add(record.customerProfileId)
        attendedBySession.set(record.classSessionId, students)
      }

      const classStats = new Map<string, { capacity: number | null; booked: number; attended: number }>()
      for (const item of sessions) {
        const schedule = scheduleById.get(item.classScheduleId)
        if (!schedule) continue
        const entry = classStats.get(schedule.id) || { capacity: 0, booked: 0, attended: 0 }
        entry.capacity = entry.capacity === null || schedule.maxCapacity === null || schedule.maxCapacity <= 0
          ? null : entry.capacity + schedule.maxCapacity
        entry.booked += bookedBySession.get(item.id)?.size || 0
        entry.attended += attendedBySession.get(item.id)?.size || 0
        classStats.set(schedule.id, entry)
      }
      const classAttendance = [...classStats.entries()].map(([id, stats]) => ({
        id,
        name: scheduleById.get(id)?.name || id,
        ...stats,
        fillRatePct: stats.capacity !== null && stats.capacity > 0 ? Math.round(stats.booked / stats.capacity * 1000) / 10 : null,
      }))

      const teacherPerformance = instructors.map((instructor) => {
        const taught = sessions.filter((item) =>
          (item.overrideInstructorProfileId || scheduleById.get(item.classScheduleId)?.instructorProfileId) === instructor.id)
        const taughtIds = new Set(taught.map((item) => item.id))
        const students = new Set(attendance.filter((record) => taughtIds.has(record.classSessionId))
          .map((record) => record.customerProfileId))
        return {
          id: instructor.id,
          name: instructor.staffProfile?.fullName || instructor.fullName || instructor.id,
          role: 'Giáo viên',
          sessionsTaught: taught.length,
          uniqueStudents: students.size,
          revenueGenerated: null,
          utilizationRate: null,
        }
      })

      if (format === 'csv') {
        let csvContent: string
        if (reportType === 'revenue') {
          if (cash.totalRevenue === null) return Response.json({
            error: 'Các bản ghi thu/hoàn cần đối soát trước khi xuất CSV.', code: 'CASH_REPORT_RECONCILIATION_REQUIRED',
            reviewCount: cash.cashReportReviewCount,
          }, { status: 409, headers: { 'Cache-Control': 'private, no-store' } })
          csvContent = `Category,Amount_${reportCurrency},Percentage,Transactions\n` +
            revenueBreakdown.map((r) => `${csvCell(r.category)},${r.amount},${r.percentage === null ? '' : r.percentage + '%'},${r.txCount}`).join('\n')
        } else if (reportType === 'teachers') {
          csvContent = `Teacher_Name,Role,Sessions_Taught,Unique_Students,Revenue_Generated_${reportCurrency},Utilization_Rate\n` +
            teacherPerformance.map((t) => `${csvCell(t.name)},${csvCell(t.role)},${t.sessionsTaught},${t.uniqueStudents},,`).join('\n')
        } else {
          csvContent = 'Class_Name,Capacity,Booked,Attended,Fill_Rate\n' +
            classAttendance.map((c) => `${csvCell(c.name)},${c.capacity ?? ''},${c.booked},${c.attended},${c.fillRatePct === null ? '' : c.fillRatePct + '%'}`).join('\n')
        }
        return new Response(csvContent, {
          headers: {
            'Content-Type': 'text/csv; charset=utf-8',
            'Cache-Control': 'private, no-store',
            'Content-Disposition': `attachment; filename="stuvin_report_${reportType}_${now.toISOString().slice(0, 10)}.csv"`,
          },
        })
      }

      return Response.json({ data: {
        periodDays: days,
        ...cash,
        generatedAt: now.toISOString(),
        teacherPerformance,
        classAttendance,
      } }, { headers: { 'Cache-Control': 'private, no-store' } })
    }, undefined, { isolationLevel: 'RepeatableRead' })
  } catch (err) {
    return handleApiError(err)
  }
}
