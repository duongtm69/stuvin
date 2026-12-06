import { headers } from 'next/headers'
import { auth, requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { handleApiError } from '@/lib/api-response'
import { requireTenant } from '@/lib/tenant'

export const dynamic = 'force-dynamic'

export async function GET(): Promise<Response> {
  try {
    const tenant = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    await requirePermission(session.user.id, tenant.organizationId, 'attendance.read')

    const now = new Date()
    const from = new Date(now.getTime() - 24 * 60 * 60 * 1000)
    const until = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000)
    const result = await withTenantContext(tenant.organizationId, async (tx) => {
      const profiles = await tx.instructorProfile.findMany({
        where: {
          organizationId: tenant.organizationId,
          deletedAt: null,
          status: 'ACTIVE',
          OR: [
            { userId: session.user.id },
            { staffProfile: { is: { userId: session.user.id } } },
          ],
        },
        select: { id: true },
      })
      if (profiles.length === 0) return { instructorLinked: false, timezone: tenant.timezone, sessions: [] }

      const instructorIds = profiles.map((profile) => profile.id)
      const schedules = await tx.classSchedule.findMany({
        where: { organizationId: tenant.organizationId, deletedAt: null, instructorProfileId: { in: instructorIds } },
        select: { id: true, name: true, classType: true },
      })
      const scheduleIds = schedules.map((schedule) => schedule.id)
      const sessions = await tx.classSession.findMany({
        where: {
          organizationId: tenant.organizationId,
          deletedAt: null,
          status: { not: 'CANCELLED' },
          startsAt: { gte: from, lte: until },
          OR: [
            { overrideInstructorProfileId: { in: instructorIds } },
            { overrideInstructorProfileId: null, classScheduleId: { in: scheduleIds } },
          ],
        },
        select: {
          id: true,
          classScheduleId: true,
          startsAt: true,
          endsAt: true,
          status: true,
        },
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        take: 100,
      })
      const missingIds = sessions
        .map((item) => item.classScheduleId)
        .filter((id) => !schedules.some((schedule) => schedule.id === id))
      const overrideSchedules = missingIds.length
        ? await tx.classSchedule.findMany({
            where: { organizationId: tenant.organizationId, deletedAt: null, id: { in: missingIds } },
            select: { id: true, name: true, classType: true },
          })
        : []
      const scheduleMap = new Map([...schedules, ...overrideSchedules].map((item) => [item.id, item]))

      return {
        instructorLinked: true,
        timezone: tenant.timezone,
        sessions: sessions.flatMap((item) => {
          const schedule = scheduleMap.get(item.classScheduleId)
          return schedule ? [{
            id: item.id,
            className: schedule.name,
            classType: schedule.classType,
            startsAt: item.startsAt,
            endsAt: item.endsAt,
            status: item.status,
          }] : []
        }),
      }
    })

    return Response.json(result)
  } catch (error) {
    return handleApiError(error)
  }
}
