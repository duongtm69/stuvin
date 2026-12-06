import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'

export const dynamic = 'force-dynamic'

export async function GET(): Promise<Response> {
  try {
    const tenant = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const now = new Date()
    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
    const nextPeriodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))

    const data = await withTenantContext(tenant.organizationId, async (tx) => {
      const instructor = await tx.instructorProfile.findFirst({
        where: {
          organizationId: tenant.organizationId,
          deletedAt: null,
          OR: [{ userId: session.user.id }, { staffProfile: { userId: session.user.id } }],
        },
        select: { id: true, staffProfileId: true },
      })

      if (!instructor) {
        return {
          period: periodStart.toISOString().slice(0, 7),
          status: 'DRAFT',
          summary: null,
          sessions: [],
        }
      }

      const sessions = await tx.sessionPayrollRecord.findMany({
        where: {
          organizationId: tenant.organizationId,
          OR: [
            { instructorProfileId: instructor.id },
            ...(instructor.staffProfileId ? [{ staffProfileId: instructor.staffProfileId }] : []),
          ],
          classSession: { startsAt: { gte: periodStart, lt: nextPeriodStart } },
        },
        include: {
          classSession: {
            select: { id: true, startsAt: true, classScheduleId: true },
          },
        },
        orderBy: { calculatedAt: 'desc' },
      })

      const scheduleIds = Array.from(new Set(sessions.map((row) => row.classSession.classScheduleId)))
      const schedules =
        scheduleIds.length > 0
          ? await tx.classSchedule.findMany({
              where: {
                organizationId: tenant.organizationId,
                id: { in: scheduleIds },
                deletedAt: null,
              },
              select: { id: true, name: true },
            })
          : []
      const scheduleNames = new Map(schedules.map((schedule) => [schedule.id, schedule.name]))

      const period = periodStart.toISOString().slice(0, 7)
      const payrollPeriod = await tx.payrollPeriod.findUnique({
        where: {
          organizationId_period: {
            organizationId: tenant.organizationId,
            period,
          },
        },
        select: { status: true },
      })

      const summary = sessions.reduce(
        (acc, row) => ({
          totalSessions: acc.totalSessions + 1,
          baseSessionPay: acc.baseSessionPay + Number(row.basePay),
          headcountBonus: acc.headcountBonus + Number(row.bonusPay),
          totalEstimated: acc.totalEstimated + Number(row.totalPay),
          currency: row.currency,
        }),
        {
          totalSessions: 0,
          baseSessionPay: 0,
          headcountBonus: 0,
          totalEstimated: 0,
          currency: 'VND',
        },
      )

      return {
        period,
        status: payrollPeriod?.status ?? 'DRAFT',
        summary,
        sessions: sessions.map((row) => ({
          id: row.id,
          date: row.classSession.startsAt.toISOString(),
          className: scheduleNames.get(row.classSession.classScheduleId) ?? 'Class',
          attendeeCount: row.attendeeCount,
          totalPay: Number(row.totalPay),
          currency: row.currency,
          calculatedAt: row.calculatedAt.toISOString(),
        })),
      }
    })

    return Response.json({ data })
  } catch (error) {
    return handleApiError(error)
  }
}
