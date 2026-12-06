import { NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth, requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const tenant = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    await requirePermission(session.user.id, tenant.organizationId, 'class.read')

    const now = new Date()
    const result = await withTenantContext(tenant.organizationId, async (tx) => {
      const instructor = await tx.instructorProfile.findFirst({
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

      if (!instructor) return { instructorLinked: false, timezone: tenant.timezone, classes: [], payRates: [] }

      const [classes, payRates] = await Promise.all([
        tx.classSchedule.findMany({
          where: {
            organizationId: tenant.organizationId,
            instructorProfileId: instructor.id,
            deletedAt: null,
            status: { in: ['SCHEDULED', 'ONGOING'] },
          },
          select: {
            id: true,
            name: true,
            classType: true,
            scheduleType: true,
            skillLevel: true,
            startAt: true,
            endAt: true,
            maxCapacity: true,
            status: true,
            room: { select: { name: true } },
            location: { select: { name: true } },
          },
          orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
          take: 100,
        }),
        tx.payRate.findMany({
          where: {
            organizationId: tenant.organizationId,
            instructorProfileId: instructor.id,
            deletedAt: null,
            effectiveFrom: { lte: now },
            OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
          },
          select: { type: true, amount: true },
          orderBy: { effectiveFrom: 'desc' },
        }),
      ])

      const classIds = classes.map((item) => item.id)
      const counts = classIds.length
        ? await tx.enrollment.groupBy({
            by: ['classScheduleId'],
            where: {
              organizationId: tenant.organizationId,
              classScheduleId: { in: classIds },
              deletedAt: null,
              status: { in: ['BOOKED', 'ACTIVE', 'ATTENDED', 'NO_SHOW'] },
            },
            _count: { id: true },
          })
        : []
      const enrollmentCount = new Map(counts.map((item) => [item.classScheduleId, item._count.id]))
      const currentRates = new Map<string, number>()
      for (const rate of payRates) {
        if (!currentRates.has(rate.type)) currentRates.set(rate.type, rate.amount)
      }

      return {
        instructorLinked: true,
        timezone: tenant.timezone,
        classes: classes.map((item) => ({
          id: item.id,
          name: item.name,
          classType: item.classType,
          scheduleType: item.scheduleType,
          skillLevel: item.skillLevel,
          startAt: item.startAt,
          durationMinutes: Math.max(0, Math.round((item.endAt.getTime() - item.startAt.getTime()) / 60_000)),
          maxCapacity: item.maxCapacity,
          status: item.status,
          roomName: item.room?.name ?? item.location?.name ?? null,
          enrollmentCount: enrollmentCount.get(item.id) ?? 0,
        })),
        payRates: Array.from(currentRates, ([type, amount]) => ({ type, amount })),
      }
    })

    return NextResponse.json(result)
  } catch (error) {
    return handleApiError(error)
  }
}
