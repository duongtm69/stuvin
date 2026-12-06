import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { createClassService } from '@/lib/service-factory'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const organizationId = webCtx.organizationId
    await requirePermission(session.user.id, organizationId, 'class.read')

    const url = new URL(req.url)
    const weekStartParam = url.searchParams.get('weekStart')
    const dateParam = url.searchParams.get('date')
    const startDateParam = url.searchParams.get('startDate')
    const endDateParam = url.searchParams.get('endDate')
    const monthParam = url.searchParams.get('month')
    const timeframeParam = url.searchParams.get('timeframe') as 'upcoming' | 'past' | null
    const teacherIdParam = url.searchParams.get('teacherId')
    const mine = url.searchParams.get('mine') === 'true'
    const locationIdParam = url.searchParams.get('locationId')
    const statusParam = url.searchParams.get('status')
    const classTypeParam = url.searchParams.get('classType')
    const classScheduleIdParam = url.searchParams.get('classScheduleId')
    const includeCancelledParam = url.searchParams.get('includeCancelled') === 'true'
    const limitParam = url.searchParams.get('limit')

    const { data, meta } = await withTenantContext(organizationId, async (tx) => {
      const instructor = mine
        ? await tx.instructorProfile.findFirst({
            where: {
              organizationId,
              deletedAt: null,
              status: 'ACTIVE',
              OR: [
                { userId: session.user.id },
                { staffProfile: { is: { userId: session.user.id } } },
              ],
            },
            select: { id: true },
          })
        : null

      if (mine && !instructor) {
        return { data: [], meta: { nextUpcomingSession: null, timezone: webCtx.timezone, instructorLinked: false } }
      }

      const classService = createClassService(session.user.id, organizationId, tx)
      const calendarData = await classService.getCalendarSchedule(
        {
          organizationId,
          userId: session.user.id,
          role: (session.user as { role?: string }).role ?? 'MEMBER',
          permissions: ['class.read'],
        },
        {
          weekStart: weekStartParam,
          date: dateParam,
          startDate: startDateParam,
          endDate: endDateParam,
          month: monthParam,
          timeframe: timeframeParam,
          teacherId: mine ? instructor?.id ?? null : teacherIdParam,
          locationId: locationIdParam,
          status: statusParam,
          classType: classTypeParam,
          classScheduleId: classScheduleIdParam,
          includeCancelled: includeCancelledParam,
          limit: limitParam ? Number(limitParam) : null,
        },
      )

      let nextUpcomingSession = null
      if (calendarData.length === 0 && !mine) {
        const nextSession = await tx.classSession.findFirst({
          where: {
            organizationId,
            deletedAt: null,
            status: { not: 'CANCELLED' as never },
            startsAt: { gte: new Date() },
          },
          orderBy: { startsAt: 'asc' },
        })
        if (nextSession) {
          const schedule = await tx.classSchedule.findUnique({
            where: { id: nextSession.classScheduleId, organizationId, deletedAt: null },
            select: { id: true, name: true },
          })
          nextUpcomingSession = {
            id: nextSession.id,
            className: schedule?.name || 'Lớp học',
            startsAt: nextSession.startsAt.toISOString(),
          }
        }
      }

      return { data: calendarData, meta: { nextUpcomingSession, timezone: webCtx.timezone, instructorLinked: true } }
    })

    return Response.json({ success: true, data, meta })
  } catch (err) {
    return handleApiError(err)
  }
}

