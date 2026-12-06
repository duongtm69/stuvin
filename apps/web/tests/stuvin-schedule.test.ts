import { describe, it, expect } from 'vitest'
import { prisma } from '@stuvin/db'
import { createClassService } from '@/lib/service-factory'

describe('STUVIN Schedule Parity & Database Integration', () => {
  const puswSlug = 'pusw'

  it('fetches calendar schedule across month, day, week, and list timeframes without mock data', async () => {
    const org = await prisma.organization.findUnique({
      where: { slug: puswSlug },
    })

    expect(org).toBeDefined()
    if (!org) return

    const locations = await prisma.location.findMany({
      where: { organizationId: org.id },
    })

    const instructors = await prisma.instructorProfile.findMany({
      where: { organizationId: org.id },
    })

    const adminUser = await prisma.user.findFirst({
      where: {
        memberships: {
          some: { organizationId: org.id },
        },
      },
    })
    expect(adminUser).toBeDefined()
    if (!adminUser) return

    const ctx = {
      organizationId: org.id,
      userId: adminUser.id,
      role: 'OWNER',
      permissions: ['class.read', 'class.write'],
    }

    const classService = createClassService(adminUser.id, org.id, prisma as never)

    // 1. Month View (month='2026-10')
    const monthSessions = await classService.getCalendarSchedule(ctx, {
      month: '2026-10',
    })
    expect(Array.isArray(monthSessions)).toBe(true)
    expect(monthSessions.length).toBeGreaterThan(0)

    // Verify session schema parity
    const sample = monthSessions[0]!
    expect(sample).toHaveProperty('id')
    expect(sample).toHaveProperty('className')
    expect(sample).toHaveProperty('startsAt')
    expect(sample).toHaveProperty('endsAt')
    expect(sample).toHaveProperty('teacherName')
    expect(sample).toHaveProperty('enrolledCount')
    expect(sample).toHaveProperty('attendedCount')
    expect(sample).toHaveProperty('maxCapacity')
    expect(typeof sample.enrolledCount).toBe('number')
    expect(typeof sample.attendedCount).toBe('number')

    // 2. Day View (date='2026-10-09')
    const daySessions = await classService.getCalendarSchedule(ctx, {
      date: '2026-10-09',
    })
    expect(Array.isArray(daySessions)).toBe(true)
    daySessions.forEach((s) => {
      const d = new Date(s.startsAt).toLocaleDateString('en-CA')
      expect(d).toBe('2026-10-09')
    })

    // 3. Week View (startDate & endDate)
    const weekSessions = await classService.getCalendarSchedule(ctx, {
      startDate: '2026-10-05',
      endDate: '2026-10-11',
    })
    expect(Array.isArray(weekSessions)).toBe(true)
    weekSessions.forEach((s) => {
      const t = new Date(s.startsAt).getTime()
      const startT = new Date('2026-10-05T00:00:00.000Z').getTime()
      const endT = new Date('2026-10-11T23:59:59.999Z').getTime()
      // Session starts within range or near local TZ
      expect(t).toBeGreaterThanOrEqual(startT - 86400000)
      expect(t).toBeLessThanOrEqual(endT + 86400000)
    })

    // 4. List View (Upcoming timeframe)
    const upcomingSessions = await classService.getCalendarSchedule(ctx, {
      timeframe: 'upcoming',
      limit: 20,
    })
    expect(Array.isArray(upcomingSessions)).toBe(true)

    // 5. List View (Past timeframe)
    const pastSessions = await classService.getCalendarSchedule(ctx, {
      timeframe: 'past',
      limit: 20,
    })
    expect(Array.isArray(pastSessions)).toBe(true)

    // 6. Filter by Location
    if (locations.length > 0) {
      const locId = locations[0]!.id
      const filteredLoc = await classService.getCalendarSchedule(ctx, {
        month: '2026-10',
        locationId: locId,
      })
      expect(Array.isArray(filteredLoc)).toBe(true)
      filteredLoc.forEach((s) => {
        expect(s.locationId).toBe(locId)
      })
    }

    // 7. Filter by Instructor
    if (instructors.length > 0) {
      const instId = instructors[0]!.id
      const filteredTeacher = await classService.getCalendarSchedule(ctx, {
        month: '2026-10',
        teacherId: instId,
      })
      expect(Array.isArray(filteredTeacher)).toBe(true)
      filteredTeacher.forEach((s) => {
        expect(s.instructorProfileId || s.teacherId).toBe(instId)
      })
    }
  })
})
