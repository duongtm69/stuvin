/**
 * apps/web/app/api/instructor/dashboard/route.ts
 *
 * Instructor Dashboard Data API — Real DB queries, no mock data.
 *
 * Returns:
 * - Instructor profile info (name, specialties)
 * - Today's classes scheduled for this instructor
 * - Upcoming classes this week
 * - Today's appointments
 * - Monthly stats: sessions count
 */

import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { prisma, withTenantContext } from '@stuvin/db'
import { getTenantContext } from '@/lib/tenant'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    const headersList = await headers()
    const session = await auth.api.getSession({ headers: headersList })

    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const tenant = await getTenantContext()
    if (!tenant) {
      return Response.json({ error: 'Tenant not found' }, { status: 404 })
    }

    const userId = session.user.id
    const organizationId = tenant.organizationId

    const dashboard = await withTenantContext(
      organizationId,
      async (tx) => {
        // ── Lookup instructor profile linked to this user ──
        const instructorProfile = await tx.instructorProfile.findFirst({
          where: {
            organizationId,
            deletedAt: null,
            OR: [{ userId }, { staffProfile: { userId } }],
          },
          include: { staffProfile: true },
        })

        const instructorName =
          instructorProfile?.staffProfile?.fullName ?? instructorProfile?.fullName ?? session.user.name ?? 'Instructor'

        const instructorProfileId = instructorProfile?.id ?? null

        if (!instructorProfileId) {
          return {
            instructor: { name: instructorName, specialties: [], userId },
            stats: {
              classesToday: 0,
              appointmentsToday: 0,
              sessionsThisMonth: 0,
            },
            todayClasses: [],
            upcomingThisWeek: [],
            todayAppointments: [],
          }
        }

        // ── Date ranges ──
        const now = new Date()
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0)
        const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)

        // End of week (Sunday)
        const dayOfWeek = now.getDay()
        const daysToSunday = dayOfWeek === 0 ? 0 : 7 - dayOfWeek
        const weekEnd = new Date(now)
        weekEnd.setDate(now.getDate() + daysToSunday)
        weekEnd.setHours(23, 59, 59, 999)

        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1)
        const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999)

        // Lookup schedules taught by this instructor
        const instructorScheduleIds = (
          await tx.classSchedule.findMany({
            where: { organizationId, instructorProfileId, deletedAt: null },
            select: { id: true },
          })
        ).map((schedule) => schedule.id)

        const sessionInstructorFilter = {
          OR: [
            { overrideInstructorProfileId: instructorProfileId },
            ...(instructorScheduleIds.length > 0
              ? [
                  {
                    classScheduleId: { in: instructorScheduleIds },
                    overrideInstructorProfileId: null,
                  },
                ]
              : []),
          ],
        }

        // ── Today's class sessions ──
        const todayScheduleWhere = {
          organizationId,
          startsAt: { gte: todayStart, lte: todayEnd },
          deletedAt: null,
          ...sessionInstructorFilter,
        }

        const weekScheduleWhere = {
          organizationId,
          startsAt: { gte: now, lte: weekEnd },
          deletedAt: null,
          ...sessionInstructorFilter,
        }

        // ── Execute parallel queries ──
        const [todayClassSessions, upcomingClassSessions, monthSessionCount, todayAppointments] = await Promise.all([
          // Today's sessions
          tx.classSession.findMany({
            where: todayScheduleWhere,
            select: {
              id: true,
              startsAt: true,
              endsAt: true,
              status: true,
              classScheduleId: true,
              enrollments: {
                where: { status: 'ACTIVE' },
                select: { id: true },
              },
            },
            orderBy: { startsAt: 'asc' },
            take: 10,
          }),

          // Upcoming this week
          tx.classSession.findMany({
            where: weekScheduleWhere,
            select: {
              id: true,
              startsAt: true,
              endsAt: true,
              status: true,
              classScheduleId: true,
              enrollments: {
                where: { status: 'ACTIVE' },
                select: { id: true },
              },
            },
            orderBy: { startsAt: 'asc' },
            take: 5,
          }),

          // Monthly session count
          tx.classSession.count({
            where: {
              organizationId,
              startsAt: { gte: monthStart, lte: monthEnd },
              deletedAt: null,
              ...sessionInstructorFilter,
            },
          }),

          // Today's appointments
          tx.appointment.findMany({
            where: {
              organizationId,
              startAt: { gte: todayStart, lte: todayEnd },
              deletedAt: null,
              status: { notIn: ['CANCELLED'] },
              instructorProfileId,
            },
            select: {
              id: true,
              startAt: true,
              endAt: true,
              status: true,
              customerProfile: {
                select: { fullName: true },
              },
              offering: {
                select: { name: true },
              },
            },
            orderBy: { startAt: 'asc' },
            take: 5,
          }),
        ])

        // ── Fetch ClassSchedule names for sessions (deduplicated) ──
        const scheduleIds = [
          ...new Set([
            ...todayClassSessions.map((s) => s.classScheduleId),
            ...upcomingClassSessions.map((s) => s.classScheduleId),
          ]),
        ]

        const schedules =
          scheduleIds.length > 0
            ? await tx.classSchedule.findMany({
                where: { id: { in: scheduleIds } },
                select: {
                  id: true,
                  name: true,
                  maxCapacity: true,
                  location: { select: { name: true } },
                },
              })
            : []

        const scheduleMap = new Map(schedules.map((s) => [s.id, s]))

        const mapSession = (s: (typeof todayClassSessions)[0]) => {
          const schedule = scheduleMap.get(s.classScheduleId)
          return {
            id: s.id,
            name: schedule?.name ?? 'Class',
            startAt: s.startsAt,
            endAt: s.endsAt,
            location: schedule?.location?.name ?? null,
            enrolled: s.enrollments.length,
            capacity: schedule?.maxCapacity ?? 0,
            status: s.status,
          }
        }

        return {
          instructor: {
            name: instructorName,
            specialties: instructorProfile?.specialties ?? [],
            userId,
          },
          stats: {
            classesToday: todayClassSessions.length,
            appointmentsToday: todayAppointments.length,
            sessionsThisMonth: monthSessionCount,
          },
          todayClasses: todayClassSessions.map(mapSession),
          upcomingThisWeek: upcomingClassSessions.map(mapSession),
          todayAppointments: todayAppointments.map((a) => ({
            id: a.id,
            startAt: a.startAt,
            endAt: a.endAt,
            status: a.status,
            customerName: a.customerProfile?.fullName ?? 'Customer',
            serviceName: a.offering?.name ?? 'Appointment',
          })),
        }
      },
      prisma,
    )

    return Response.json(dashboard)
  } catch (err) {
    console.error('[API /api/instructor/dashboard] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}
