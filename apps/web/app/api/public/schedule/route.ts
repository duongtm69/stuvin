/**
 * apps/web/app/api/public/schedule/route.ts
 *
 * Public Studio Schedule API for online booking & schedule view (STUVIN Parity).
 * Accessible without authentication.
 * Production Standard: Multi-tenant RLS compliant via withTenantContext.
 */

import { NextRequest, NextResponse } from 'next/server'
import { prisma, withTenantContext } from '@stuvin/db'
import { getTenantContext } from '@/lib/tenant'

export const dynamic = 'force-dynamic'

function getLocalDateInTimezone(date: Date, timeZone: string = 'Asia/Ho_Chi_Minh'): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date)
  } catch {
    return date.toISOString().slice(0, 10)
  }
}

export async function GET(request: NextRequest) {
  try {
    const isVi = request.cookies.get('stuvin_locale')?.value !== 'en'
    const { searchParams } = new URL(request.url)
    const slugParam = searchParams.get('slug')
    const dateParam = searchParams.get('date') // YYYY-MM-DD
    const teacherIdParam = searchParams.get('teacherId')
    const locationIdParam = searchParams.get('locationId')

    let orgId: string | null = null

    const tenantCtx = await getTenantContext()
    if (tenantCtx) {
      orgId = tenantCtx.organizationId
    } else if (slugParam) {
      const foundOrg = await prisma.organization.findUnique({
        where: { slug: slugParam, deletedAt: null },
        select: { id: true },
      })
      if (foundOrg) {
        orgId = foundOrg.id
      }
    }

    if (!orgId) {
      return NextResponse.json(
        { error: 'Studio not found' },
        { status: 404 },
      )
    }

    // 1. Fetch organization details
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: {
        id: true,
        name: true,
        slug: true,
        logo: true,
        timezone: true,
        locale: true,
        currency: true,
        country: true,
        settings: true,
      },
    })

    if (!org) {
      return NextResponse.json({ error: 'Studio not found' }, { status: 404 })
    }

    const orgSettings = (typeof org.settings === 'object' && org.settings !== null ? org.settings : {}) as Record<string, unknown>
    const businessInfo = (typeof orgSettings.business === 'object' && orgSettings.business !== null ? orgSettings.business : {}) as Record<string, unknown>
    const brandInfo = (typeof orgSettings.brand === 'object' && orgSettings.brand !== null ? orgSettings.brand : {}) as Record<string, unknown>
    const orgTimezone = org.timezone || 'Asia/Ho_Chi_Minh'

    const todayInStudioTz = getLocalDateInTimezone(new Date(), orgTimezone)
    const targetDateStr = dateParam || todayInStudioTz

    // 2. Query all schedule data under tenant transaction context (RLS compliant)
    const payload = await withTenantContext(orgId, async (tx) => {
      // Query window: 36h before and after target date to safely cover all timezone offsets
      const targetMid = new Date(`${targetDateStr}T12:00:00.000Z`)
      const windowStart = new Date(targetMid.getTime() - 36 * 3600 * 1000)
      const windowEnd = new Date(targetMid.getTime() + 36 * 3600 * 1000)

      // Upcoming window: start from beginning of today in studio timezone
      const todayStartUtc = new Date(`${todayInStudioTz}T00:00:00.000Z`)
      const upcomingWindowStart = new Date(todayStartUtc.getTime() - 14 * 3600 * 1000)

      const [rawInstructors, locations, candidateSessions, upcomingRaw, monthDotsRaw, rawOfferings, allStudioSchedules, customerTags] = await Promise.all([
        tx.instructorProfile.findMany({
          where: { organizationId: orgId, deletedAt: null },
          include: { staffProfile: true },
          orderBy: { createdAt: 'asc' },
        }),
        tx.location.findMany({
          where: { organizationId: orgId, status: 'ACTIVE', deletedAt: null },
          select: { id: true, name: true, address: true },
          orderBy: { name: 'asc' },
        }),
        tx.classSession.findMany({
          where: {
            organizationId: orgId,
            deletedAt: null,
            status: { not: 'CANCELLED' },
            startsAt: {
              gte: windowStart,
              lte: windowEnd,
            },
          },
          include: {
            enrollments: {
              where: {
                status: { in: ['ACTIVE', 'BOOKED'] },
                deletedAt: null,
              },
              select: { id: true },
            },
            checkoutSessions: {
              where: {
                status: 'HELD',
                holdExpiresAt: { gt: new Date() },
              },
              select: { id: true },
            },
          },
          orderBy: { startsAt: 'asc' },
        }),
        tx.classSession.findMany({
          where: {
            organizationId: orgId,
            deletedAt: null,
            status: { not: 'CANCELLED' },
            startsAt: { gte: upcomingWindowStart },
          },
          include: {
            enrollments: {
              where: {
                status: { in: ['ACTIVE', 'BOOKED'] },
                deletedAt: null,
              },
              select: { id: true },
            },
            checkoutSessions: {
              where: {
                status: 'HELD',
                holdExpiresAt: { gt: new Date() },
              },
              select: { id: true },
            },
          },
          orderBy: { startsAt: 'asc' },
          take: 500,
        }),
        tx.classSession.findMany({
          where: {
            organizationId: orgId,
            deletedAt: null,
            status: { not: 'CANCELLED' },
            startsAt: {
              gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
              lte: new Date(new Date().getFullYear(), new Date().getMonth() + 3, 0),
            },
          },
          select: { startsAt: true },
        }),
        tx.offering.findMany({
          where: { organizationId: orgId, status: 'ACTIVE', deletedAt: null },
          include: {
            prices: {
              where: { status: 'ACTIVE', deletedAt: null },
              orderBy: { effectiveFrom: 'desc' },
              take: 1,
            },
          },
          orderBy: { createdAt: 'asc' },
        }),
        tx.classSchedule.findMany({
          where: {
            organizationId: orgId,
            deletedAt: null,
            isPrivate: false,
            classType: { not: 'PRIVATE_CLASS' },
          },
          select: { id: true, classType: true, tags: true },
        }),
        tx.customerTagDefinition.findMany({
          where: { organizationId: orgId, status: 'ACTIVE', deletedAt: null },
          select: { name: true },
        }),
      ])

      const availableClassTypes = Array.from(
        new Set(allStudioSchedules.map((s) => s.classType || 'CLASS')),
      )

      const allTags = Array.from(
        new Set(
          [
            ...customerTags.map((t) => t.name.trim()),
            ...allStudioSchedules.flatMap((s) => (Array.isArray(s.tags) ? s.tags : []).map((t) => t.trim())),
          ].filter(Boolean),
        ),
      )

      // Filter candidate sessions matching the exact target date in the studio's timezone
      const sessions = candidateSessions.filter(
        (s) => getLocalDateInTimezone(s.startsAt, orgTimezone) === targetDateStr,
      )

      const allScheduleIds = Array.from(
        new Set([
          ...sessions.map((s) => s.classScheduleId),
          ...upcomingRaw.map((s) => s.classScheduleId),
        ]),
      )

      const schedules = await tx.classSchedule.findMany({
        where: { id: { in: allScheduleIds }, organizationId: orgId, deletedAt: null },
        include: {
          location: true,
          enrollments: {
            where: { status: 'ACTIVE', deletedAt: null },
            select: { id: true },
          },
        },
      })

      const scheduleMap = new Map(schedules.map((s) => [s.id, s]))

      const teachers = rawInstructors.map((i) => ({
        id: i.id,
        fullName: i.staffProfile?.fullName ?? (isVi ? 'Huấn luyện viên' : 'Instructor'),
        avatarUrl: i.staffProfile?.avatarUrl ?? null,
        specialties: i.specialties,
      }))
      const teacherMap = new Map(teachers.map((t) => [t.id, t]))

      const formatSession = (session: typeof candidateSessions[0]) => {
        const schedule = scheduleMap.get(session.classScheduleId)
        if (!schedule) return null

        // STUVIN specification: Private classes do not show on the public schedule
        if (schedule.isPrivate || schedule.classType === 'PRIVATE_CLASS') {
          return null
        }

        if (locationIdParam && schedule.locationId !== locationIdParam) {
          return null
        }

        const teacherId = session.overrideInstructorProfileId || schedule.instructorProfileId || null
        if (teacherIdParam && teacherId !== teacherIdParam) {
          return null
        }

        const teacher = teacherId ? teacherMap.get(teacherId) : null
        const teacherName = teacher?.fullName || (isVi ? 'Đội ngũ Huấn luyện viên' : 'Instructor Team')
        const teacherAvatar = teacher?.avatarUrl || null

        const maxCap = schedule.maxCapacity ?? 15
        const confirmedCount = session.enrollments?.length ?? 0
        const holdCount = session.checkoutSessions?.length ?? 0
        const enrolledCount = confirmedCount + holdCount
        const spotsLeft = Math.max(0, maxCap - enrolledCount)

        const startMs = new Date(session.startsAt).getTime()
        const endMs = new Date(session.endsAt).getTime()
        const durationMinutes = Math.max(15, Math.round((endMs - startMs) / 60000))

        const priceAmount = schedule.enrollmentFeeAmount
          ? Number(schedule.enrollmentFeeAmount)
          : 0

        return {
          id: session.id,
          classScheduleId: schedule.id,
          name: schedule.name,
          description: schedule.description || (isVi ? 'Lớp học chất lượng cao cùng huấn luyện viên chuyên nghiệp tại studio.' : 'High-quality studio class led by experienced instructors.'),
          startsAt: session.startsAt.toISOString(),
          endsAt: session.endsAt.toISOString(),
          durationMinutes,
          teacherId,
          teacherName,
          teacherAvatar,
          teacherBio: (teacher as any)?.bio || null,
          locationId: schedule.locationId || null,
          locationName: schedule.location?.name || (isVi ? 'Studio chính' : 'Main Studio'),
          locationAddress: schedule.location?.address || (businessInfo.address as string | undefined) || '',
          priceAmount,
          currency: schedule.enrollmentFeeCurrency || org.currency || 'VND',
          maxCapacity: maxCap,
          enrolledCount,
          spotsLeft,
          status: session.status,
          classType: schedule.classType || 'CLASS',
          tags: Array.isArray(schedule.tags) ? schedule.tags : [],
          bannerImageUrl: schedule.bannerImageUrl || null,
        }
      }

      const formattedSessions = sessions.map(formatSession).filter(Boolean)
      const upcomingFiltered = upcomingRaw.filter(
        (s) => getLocalDateInTimezone(s.startsAt, orgTimezone) >= todayInStudioTz,
      )
      const formattedUpcoming = upcomingFiltered.map(formatSession).filter(Boolean)

      const datesWithSessions = Array.from(
        new Set(monthDotsRaw.map((s) => getLocalDateInTimezone(s.startsAt, orgTimezone))),
      )

      const offerings = rawOfferings.map((off) => ({
        id: off.id,
        name: off.name,
        description: off.description || '',
        type: off.type,
        price: off.prices[0] ? Number(off.prices[0].amount) : 0,
        currency: off.prices[0]?.currency || org.currency || 'VND',
      }))

      const appointmentServices = rawOfferings
        .filter((off) => off.type === 'SERVICE')
        .map((off) => {
          let category = 'Appointments'
          let cleanDesc = off.description || ''
          const matchCategory = cleanDesc.match(/^\[(.*?)\]\s*(.*)$/s)
          if (matchCategory && matchCategory[1]) {
            category = matchCategory[1].trim()
            cleanDesc = matchCategory[2] ? matchCategory[2].trim() : ''
          } else if (cleanDesc.includes('Corporate Event') || off.name.includes('Corporate')) {
            category = 'Corporate Event'
          } else if (cleanDesc.includes('Space Rental') || off.name.includes('Rental')) {
            category = 'Space Rental'
          } else if (cleanDesc.includes('Private Yoga') || off.name.includes('Yoga') || cleanDesc.includes('Pilates') || off.name.includes('Pilates')) {
            category = 'Private Yoga (1-on-1 or group)'
          } else {
            category = 'Private 1-on-1'
          }

          let durationMinutes = 60
          const matchDurationMin = (off.name + ' ' + cleanDesc).match(/(\d+)\s*(?:min|phút)/i)
          const matchDurationHr = (off.name + ' ' + cleanDesc).match(/(\d+)\s*(?:hr|hour|giờ)/i)
          if (matchDurationMin && matchDurationMin[1]) {
            durationMinutes = parseInt(matchDurationMin[1], 10)
          } else if (matchDurationHr && matchDurationHr[1]) {
            durationMinutes = parseInt(matchDurationHr[1], 10) * 60
          }

          return {
            id: off.id,
            name: off.name,
            description: cleanDesc,
            category,
            durationMinutes,
            price: off.prices[0] ? Number(off.prices[0].amount) : 0,
            currency: off.prices[0]?.currency || org.currency || 'VND',
          }
        })

      return {
        teachers,
        locations,
        sessions: formattedSessions,
        upcomingSessions: formattedUpcoming,
        datesWithSessions,
        offerings,
        appointmentServices,
        availableClassTypes,
        allTags,
      }
    })

    return NextResponse.json({
      organization: {
        id: org.id,
        name: org.name,
        slug: org.slug,
        logo: org.logo || (brandInfo.logoUrl as string | undefined) || null,
        bio: ((businessInfo.bio as string | undefined)?.trim() || (businessInfo.description as string | undefined)?.trim()) || null,
        address: (businessInfo.address as string | undefined) || '',
        phone: (businessInfo.phone as string | undefined) || '',
        email: (businessInfo.email as string | undefined) || '',
        openingHours: (businessInfo.openingHours as string | undefined) || '',
        website: (businessInfo.website as string | undefined) || '',
        instagram: (businessInfo.instagram as string | undefined) || '',
        facebook: (businessInfo.facebook as string | undefined) || '',
        amenities: Array.isArray(businessInfo.amenities) ? (businessInfo.amenities as string[]) : [],
        timezone: orgTimezone,
        locale: org.locale || 'vi-VN',
        currency: org.currency || 'VND',
      },
      selectedDate: targetDateStr,
      teachers: payload.teachers,
      locations: payload.locations,
      sessions: payload.sessions,
      upcomingSessions: payload.upcomingSessions,
      datesWithSessions: payload.datesWithSessions,
      offerings: payload.offerings,
      appointmentServices: payload.appointmentServices,
      availableClassTypes: payload.availableClassTypes,
      allTags: payload.allTags,
    })
  } catch (error) {
    console.error('[Public Schedule API Error]:', error)
    return NextResponse.json(
      { error: 'Internal Server Error' },
      { status: 500 },
    )
  }
}
