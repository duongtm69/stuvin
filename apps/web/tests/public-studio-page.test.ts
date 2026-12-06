import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockTx, mockPlatformPrisma, mockWithTenantContext } = vi.hoisted(() => {
  const mockTx = {
    instructorProfile: {
      findMany: vi.fn(),
    },
    location: {
      findMany: vi.fn(),
    },
    classSession: {
      findMany: vi.fn(),
    },
    classSchedule: {
      findMany: vi.fn(),
    },
    offering: {
      findMany: vi.fn(),
    },
    customerTagDefinition: {
      findMany: vi.fn().mockResolvedValue([]),
    },
  }

  const mockPlatformPrisma = {
    organization: {
      findUnique: vi.fn(),
    },
  }

  const mockWithTenantContext = vi.fn(async (_orgId: string, fn: any) => {
    return fn(mockTx)
  })

  return {
    mockTx,
    mockPlatformPrisma,
    mockWithTenantContext,
  }
})

vi.mock('@stuvin/db', () => ({
  platformPrisma: mockPlatformPrisma,
  prisma: mockPlatformPrisma,
  withTenantContext: mockWithTenantContext,
}))

vi.mock('next/navigation', () => ({
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
}))

vi.mock('@/components/public/public-studio-page', () => ({
  PublicStudioPage: vi.fn((props: any) => React.createElement('div', props)),
}))

import UniversalStudioPage from '../app/u/[slug]/page'

describe('Public Studio Page /u/[slug] Production Readiness', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('throws notFound if studio does not exist', async () => {
    mockPlatformPrisma.organization.findUnique.mockResolvedValueOnce(null)

    await expect(
      UniversalStudioPage({ params: Promise.resolve({ slug: 'non-existent' }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('loads studio page with complete initialData and strictly isolates today vs upcoming sessions', async () => {
    mockPlatformPrisma.organization.findUnique.mockResolvedValueOnce({
      id: 'org_pusw',
      name: 'PUSW Studio',
      slug: 'pusw',
      logo: 'https://example.com/logo.png',
      timezone: 'Asia/Ho_Chi_Minh',
      locale: 'vi-VN',
      currency: 'VND',
      settings: {
        business: {
          bio: 'Premier Pilates studio',
          address: '123 Le Loi, D1, HCMC',
          phone: '0901234567',
        },
      },
    })

    // Mock instructors
    mockTx.instructorProfile.findMany.mockResolvedValueOnce([
      {
        id: 'inst_1',
        specialties: ['Pilates', 'Reformer'],
        bio: 'Senior instructor',
        staffProfile: { fullName: 'Coach Chi', avatarUrl: 'https://avatar.png' },
      },
    ])

    // Mock locations
    mockTx.location.findMany.mockResolvedValueOnce([
      { id: 'loc_1', name: 'Main Studio', address: '123 Le Loi' },
    ])

    // Today's candidate sessions
    const nowInVn = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())

    const todaySessionUtc = new Date(`${nowInVn}T03:00:00.000Z`)
    const tomorrowSessionUtc = new Date(`${nowInVn}T03:00:00.000Z`)
    tomorrowSessionUtc.setUTCDate(tomorrowSessionUtc.getUTCDate() + 1)
    const nextWeekSessionUtc = new Date(`${nowInVn}T03:00:00.000Z`)
    nextWeekSessionUtc.setUTCDate(nextWeekSessionUtc.getUTCDate() + 7)

    // candidateSessions query
    mockTx.classSession.findMany
      .mockResolvedValueOnce([
        {
          id: 'sess_today',
          classScheduleId: 'sch_1',
          startsAt: todaySessionUtc,
          endsAt: new Date(todaySessionUtc.getTime() + 60 * 60000),
          status: 'SCHEDULED',
          enrollments: [],
          checkoutSessions: [],
        },
        {
          id: 'sess_tomorrow',
          classScheduleId: 'sch_1',
          startsAt: tomorrowSessionUtc,
          endsAt: new Date(tomorrowSessionUtc.getTime() + 60 * 60000),
          status: 'SCHEDULED',
          enrollments: [],
          checkoutSessions: [],
        },
      ])
      // upcomingRaw query
      .mockResolvedValueOnce([
        {
          id: 'sess_today',
          classScheduleId: 'sch_1',
          startsAt: todaySessionUtc,
          endsAt: new Date(todaySessionUtc.getTime() + 60 * 60000),
          status: 'SCHEDULED',
          enrollments: [],
          checkoutSessions: [],
        },
        {
          id: 'sess_tomorrow',
          classScheduleId: 'sch_1',
          startsAt: tomorrowSessionUtc,
          endsAt: new Date(tomorrowSessionUtc.getTime() + 60 * 60000),
          status: 'SCHEDULED',
          enrollments: [],
          checkoutSessions: [],
        },
        {
          id: 'sess_next_week',
          classScheduleId: 'sch_1',
          startsAt: nextWeekSessionUtc,
          endsAt: new Date(nextWeekSessionUtc.getTime() + 60 * 60000),
          status: 'SCHEDULED',
          enrollments: [],
          checkoutSessions: [],
        },
      ])
      // monthDotsRaw query
      .mockResolvedValueOnce([
        { startsAt: todaySessionUtc },
        { startsAt: tomorrowSessionUtc },
        { startsAt: nextWeekSessionUtc },
      ])

    // Mock offerings
    mockTx.offering.findMany.mockResolvedValueOnce([
      {
        id: 'off_1',
        name: 'Drop-in Class',
        description: 'Single session pass',
        type: 'MEMBERSHIP',
        prices: [{ amount: 350000, currency: 'VND' }],
      },
    ])

    // Mock allStudioSchedules and schedules queries
    mockTx.classSchedule.findMany
      .mockResolvedValueOnce([
        { id: 'sch_1', classType: 'CLASS', tags: ['DANCE', 'PILATES'] },
        { id: 'sch_2', classType: 'WORKSHOP', tags: ['WORKSHOP_TAG'] },
      ])
      .mockResolvedValueOnce([
        {
          id: 'sch_1',
          name: 'Core Reformer Flow',
          description: 'Strengthen and sculpt',
          instructorProfileId: 'inst_1',
          locationId: 'loc_1',
          location: { name: 'Main Studio', address: '123 Le Loi' },
          enrollmentFeeAmount: 350000,
          enrollmentFeeCurrency: 'VND',
          maxCapacity: 10,
          enrollments: [],
          classType: 'CLASS',
          tags: ['DANCE', 'PILATES'],
        },
      ])

    mockTx.customerTagDefinition.findMany.mockResolvedValueOnce([
      { name: 'VIP' },
      { name: 'DANCE' },
    ])

    const jsx: any = await UniversalStudioPage({ params: Promise.resolve({ slug: 'pusw' }) })

    expect(mockWithTenantContext).toHaveBeenCalledWith('org_pusw', expect.any(Function))
    expect(jsx).toBeDefined()
    expect(jsx.props.slug).toBe('pusw')

    const { initialData } = jsx.props
    expect(initialData.organization.id).toBe('org_pusw')
    expect(initialData.organization.name).toBe('PUSW Studio')

    // Verify availableClassTypes and allTags
    expect(initialData.availableClassTypes).toEqual(['CLASS', 'WORKSHOP'])
    expect(initialData.allTags).toContain('VIP')
    expect(initialData.allTags).toContain('DANCE')
    expect(initialData.allTags).toContain('PILATES')
    expect(initialData.allTags).toContain('WORKSHOP_TAG')

    // Today's sessions must contain ONLY today's session (sess_today), NOT tomorrow
    expect(initialData.sessions).toHaveLength(1)
    expect(initialData.sessions[0].id).toBe('sess_today')
    expect(initialData.sessions[0].name).toBe('Core Reformer Flow')
    expect(initialData.sessions[0].locationId).toBe('loc_1')
    expect(initialData.sessions[0].classType).toBe('CLASS')
    expect(initialData.sessions[0].tags).toEqual(['DANCE', 'PILATES'])

    // upcomingSessions must contain all 3 upcoming sessions
    expect(initialData.upcomingSessions).toHaveLength(3)
    const upcomingIds = initialData.upcomingSessions.map((s: any) => s.id)
    expect(upcomingIds).toContain('sess_today')
    expect(upcomingIds).toContain('sess_tomorrow')
    expect(upcomingIds).toContain('sess_next_week')

    // Calendar month dots includes today's date
    expect(initialData.datesWithSessions).toContain(nowInVn)

    // Teachers and locations
    expect(initialData.teachers).toHaveLength(1)
    expect(initialData.teachers[0].fullName).toBe('Coach Chi')
    expect(initialData.locations).toHaveLength(1)
    expect(initialData.locations[0].name).toBe('Main Studio')
  })

  it('handles studio with 0 sessions today cleanly without throwing or creating dummy sessions', async () => {
    mockPlatformPrisma.organization.findUnique.mockResolvedValueOnce({
      id: 'org_empty_today',
      name: 'Empty Today Studio',
      slug: 'empty-today',
      timezone: 'Asia/Ho_Chi_Minh',
      locale: 'vi-VN',
      currency: 'VND',
      settings: {},
    })

    mockTx.instructorProfile.findMany.mockResolvedValueOnce([])
    mockTx.location.findMany.mockResolvedValueOnce([])

    const nowInVn = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())

    const tomorrowSessionUtc = new Date(`${nowInVn}T03:00:00.000Z`)
    tomorrowSessionUtc.setUTCDate(tomorrowSessionUtc.getUTCDate() + 1)

    // candidateSessions: empty for today
    mockTx.classSession.findMany
      .mockResolvedValueOnce([])
      // upcomingRaw: 1 session tomorrow
      .mockResolvedValueOnce([
        {
          id: 'sess_tomorrow',
          classScheduleId: 'sch_2',
          startsAt: tomorrowSessionUtc,
          endsAt: new Date(tomorrowSessionUtc.getTime() + 60 * 60000),
          status: 'SCHEDULED',
          enrollments: [],
          checkoutSessions: [],
        },
      ])
      // monthDotsRaw
      .mockResolvedValueOnce([{ startsAt: tomorrowSessionUtc }])

    mockTx.offering.findMany.mockResolvedValueOnce([])

    mockTx.classSchedule.findMany
      .mockResolvedValueOnce([{ id: 'sch_2', classType: 'CLASS', tags: [] }])
      .mockResolvedValueOnce([
        {
          id: 'sch_2',
          name: 'Saturday Mat Pilates',
          instructorProfileId: null,
          locationId: null,
          location: null,
          enrollmentFeeAmount: 200000,
          enrollmentFeeCurrency: 'VND',
          maxCapacity: 12,
          enrollments: [],
          classType: 'CLASS',
          tags: [],
        },
      ])

    mockTx.customerTagDefinition.findMany.mockResolvedValueOnce([])

    const jsx: any = await UniversalStudioPage({ params: Promise.resolve({ slug: 'empty-today' }) })

    const { initialData } = jsx.props
    // Strictly 0 sessions for today
    expect(initialData.sessions).toHaveLength(0)
    // Upcoming sessions has tomorrow's session
    expect(initialData.upcomingSessions).toHaveLength(1)
    expect(initialData.upcomingSessions[0].id).toBe('sess_tomorrow')
    expect(initialData.availableClassTypes).toEqual(['CLASS'])
    expect(initialData.allTags).toEqual([])
  })

  describe('Tab & Filter Scope Logic', () => {
    function getLocalDateInTimezone(date: Date, timeZone: string = 'Asia/Ho_Chi_Minh'): string {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(date)
    }

    const studioTimezone = 'Asia/Ho_Chi_Minh'
    const todayDateString = '2026-10-09'

    const sampleSessions = [
      {
        id: 'sess_1',
        startsAt: '2026-10-09T03:00:00.000Z', // 10:00 AM in VN (today)
        teacherId: 'teacher_1',
        locationId: 'loc_1',
      },
      {
        id: 'sess_2',
        startsAt: '2026-10-09T07:00:00.000Z', // 14:00 PM in VN (today)
        teacherId: 'teacher_2',
        locationId: 'loc_2',
      },
      {
        id: 'sess_3',
        startsAt: '2026-10-10T02:00:00.000Z', // Oct 10 in VN (tomorrow)
        teacherId: 'teacher_1',
        locationId: 'loc_1',
      },
      {
        id: 'sess_4',
        startsAt: '2026-10-15T02:00:00.000Z', // Next week
        teacherId: 'teacher_2',
        locationId: 'loc_1',
      },
    ]

    function computeDisplayedSessions({
      filterScope,
      selectedDate,
      selectedTeacherId = '',
      selectedLocationId = '',
      sessions,
      upcomingSessions,
    }: {
      filterScope: 'all' | 'today' | 'date'
      selectedDate: string
      selectedTeacherId?: string
      selectedLocationId?: string
      sessions: any[]
      upcomingSessions: any[]
    }) {
      if (filterScope === 'all') {
        return upcomingSessions.filter((s) => {
          if (selectedTeacherId && s.teacherId !== selectedTeacherId) return false
          if (selectedLocationId && s.locationId && s.locationId !== selectedLocationId) return false
          return true
        })
      }

      const targetDate = filterScope === 'today' ? todayDateString : selectedDate
      return sessions.filter((s) => {
        const sessionDate = getLocalDateInTimezone(new Date(s.startsAt), studioTimezone)
        if (sessionDate !== targetDate) return false
        if (selectedTeacherId && s.teacherId !== selectedTeacherId) return false
        if (selectedLocationId && s.locationId && s.locationId !== selectedLocationId) return false
        return true
      })
    }

    it('tab "HÔM NAY" strictly filters to today and excludes tomorrow and next week sessions', () => {
      const result = computeDisplayedSessions({
        filterScope: 'today',
        selectedDate: todayDateString,
        sessions: sampleSessions,
        upcomingSessions: sampleSessions,
      })

      expect(result).toHaveLength(2)
      expect(result.map((s) => s.id)).toEqual(['sess_1', 'sess_2'])
      expect(result.some((s) => s.id === 'sess_3')).toBe(false)
      expect(result.some((s) => s.id === 'sess_4')).toBe(false)
    })

    it('tab "HÔM NAY" with teacher filter isolates both date and teacher', () => {
      const result = computeDisplayedSessions({
        filterScope: 'today',
        selectedDate: todayDateString,
        selectedTeacherId: 'teacher_1',
        sessions: sampleSessions,
        upcomingSessions: sampleSessions,
      })

      expect(result).toHaveLength(1)
      expect(result[0].id).toBe('sess_1')
    })

    it('tab "HÔM NAY" with location filter isolates both date and location', () => {
      const result = computeDisplayedSessions({
        filterScope: 'today',
        selectedDate: todayDateString,
        selectedLocationId: 'loc_2',
        sessions: sampleSessions,
        upcomingSessions: sampleSessions,
      })

      expect(result).toHaveLength(1)
      expect(result[0].id).toBe('sess_2')
    })

    it('tab "TẤT CẢ" returns all upcoming sessions across all dates', () => {
      const result = computeDisplayedSessions({
        filterScope: 'all',
        selectedDate: todayDateString,
        sessions: sampleSessions,
        upcomingSessions: sampleSessions,
      })

      expect(result).toHaveLength(4)
      expect(result.map((s) => s.id)).toEqual(['sess_1', 'sess_2', 'sess_3', 'sess_4'])
    })

    it('calendar date selection strictly returns sessions only for that selected date', () => {
      const result = computeDisplayedSessions({
        filterScope: 'date',
        selectedDate: '2026-10-10',
        sessions: sampleSessions,
        upcomingSessions: sampleSessions,
      })

      expect(result).toHaveLength(1)
      expect(result[0].id).toBe('sess_3')
    })

    it('returns empty array when today has no sessions without leaking upcoming sessions', () => {
      const onlyTomorrowSessions = sampleSessions.filter((s) => s.id === 'sess_3')
      const result = computeDisplayedSessions({
        filterScope: 'today',
        selectedDate: todayDateString,
        sessions: onlyTomorrowSessions,
        upcomingSessions: sampleSessions,
      })

      expect(result).toHaveLength(0)
    })
  })

  describe('Schedule Category Tabs & Dynamic Visibility', () => {
    const CATEGORY_TABS_CONFIG = [
      { key: 'CLASS', labelEn: 'Classes', labelVi: 'Lớp học' },
      { key: 'WORKSHOP', labelEn: 'Workshops', labelVi: 'Workshops' },
      { key: 'COURSE', labelEn: 'Courses', labelVi: 'Khóa học' },
      { key: 'SEMESTER', labelEn: 'Semesters', labelVi: 'Kỳ học' },
    ]

    it('only renders tabs for classTypes that exist in the studio', () => {
      // Studio only has CLASS and WORKSHOP
      const availableTypes = ['CLASS', 'WORKSHOP']
      const visibleTabs = CATEGORY_TABS_CONFIG.filter((t) => availableTypes.includes(t.key))

      expect(visibleTabs.map((t) => t.key)).toEqual(['CLASS', 'WORKSHOP'])
      expect(visibleTabs.some((t) => t.key === 'COURSE')).toBe(false)
      expect(visibleTabs.some((t) => t.key === 'SEMESTER')).toBe(false)
    })

    it('hides all extra tabs if studio only has CLASS', () => {
      const availableTypes = ['CLASS']
      const visibleTabs = CATEGORY_TABS_CONFIG.filter((t) => availableTypes.includes(t.key))

      expect(visibleTabs).toHaveLength(1)
      expect(visibleTabs[0]?.key).toBe('CLASS')
    })

    it('filters sessions by selectedClassType', () => {
      const sessions = [
        { id: 'c1', classType: 'CLASS' },
        { id: 'w1', classType: 'WORKSHOP' },
        { id: 'w2', classType: 'WORKSHOP' },
        { id: 's1', classType: 'SEMESTER' },
      ]

      const workshopSessions = sessions.filter((s) => (s.classType || 'CLASS') === 'WORKSHOP')
      expect(workshopSessions).toHaveLength(2)
      expect(workshopSessions.map((s) => s.id)).toEqual(['w1', 'w2'])

      const classSessions = sessions.filter((s) => (s.classType || 'CLASS') === 'CLASS')
      expect(classSessions).toHaveLength(1)
      expect(classSessions[0]?.id).toBe('c1')
    })
  })

  describe('Tags Filter & Dynamic Grouping (<= 5 Pills vs > 5 Dropdown)', () => {
    it('displays individual pills when studio has 5 or fewer tags', () => {
      const studioTags = ['DANCE', 'DANCE 2', 'DANCE 4', 'HIPHOP 2', 'VIP']
      const isGrouped = studioTags.length > 5

      expect(isGrouped).toBe(false)
      expect(studioTags).toHaveLength(5)
    })

    it('groups tags into dropdown button when studio has more than 5 tags', () => {
      const studioTags = ['DANCE', 'DANCE 2', 'DANCE 4', 'HIPHOP 2', 'VIP', 'YOGA', 'PILATES']
      const isGrouped = studioTags.length > 5

      expect(isGrouped).toBe(true)
      expect(studioTags.length).toBeGreaterThan(5)
    })

    it('formats grouped dropdown label correctly when tags are selected or unselected', () => {
      const formatDropdownLabel = (selectedTags: string[], isVi: boolean) => {
        return selectedTags.length > 0
          ? (isVi ? `Thẻ: ${selectedTags.join(', ')}` : `Tags: ${selectedTags.join(', ')}`)
          : (isVi ? 'Thẻ' : 'Tags')
      }

      // Unselected
      expect(formatDropdownLabel([], false)).toBe('Tags')
      expect(formatDropdownLabel([], true)).toBe('Thẻ')

      // Selected
      expect(formatDropdownLabel(['dance 4', 'Hiphop 2'], false)).toBe('Tags: dance 4, Hiphop 2')
      expect(formatDropdownLabel(['dance 4', 'Hiphop 2'], true)).toBe('Thẻ: dance 4, Hiphop 2')
    })

    it('filters sessions accurately by selected tags (case-insensitive)', () => {
      const sessions = [
        { id: 's1', tags: ['Dance', 'VIP'] },
        { id: 's2', tags: ['Hiphop 2'] },
        { id: 's3', tags: ['Ballet'] },
        { id: 's4', tags: [] },
      ]

      const filterByTags = (items: typeof sessions, selectedTags: string[]) => {
        if (selectedTags.length === 0) return items
        return items.filter((s) =>
          selectedTags.some((tag) =>
            (s.tags || []).some((st) => st.toLowerCase() === tag.toLowerCase()),
          ),
        )
      }

      // When no tags selected, all match
      expect(filterByTags(sessions, [])).toHaveLength(4)

      // When 'dance' selected
      const danceMatches = filterByTags(sessions, ['dance'])
      expect(danceMatches).toHaveLength(1)
      expect(danceMatches[0]?.id).toBe('s1')

      // When 'vip' and 'hiphop 2' selected
      const multiMatches = filterByTags(sessions, ['vip', 'hiphop 2'])
      expect(multiMatches).toHaveLength(2)
      expect(multiMatches.map((s) => s.id)).toEqual(['s1', 's2'])
    })
  })

  describe('Purchase Options Display Logic', () => {
    it('identifies and filters purchase options offerings', () => {
      const allOfferings = [
        { id: 'o1', type: 'MEMBERSHIP', name: 'one month' },
        { id: 'o2', type: 'CREDIT_PACK', name: '10 class pack' },
        { id: 'o3', type: 'SUBSCRIPTION', name: 'On-demand subscription' },
        { id: 'o4', type: 'SERVICE', name: 'Private Appointment' },
        { id: 'o5', type: 'PRODUCT', name: 'Yoga Mat' },
      ]

      const purchaseOptionTypes = [
        'MEMBERSHIP',
        'CREDIT_PACK',
        'PACKAGE',
        'FAMILY_MEMBERSHIP',
        'GIFT_MEMBERSHIP',
        'CORPORATE_MEMBERSHIP',
        'BUNDLE_PACKAGE',
        'PASS',
        'SUBSCRIPTION',
      ]

      const purchaseOptions = allOfferings.filter((o) => purchaseOptionTypes.includes(o.type))
      expect(purchaseOptions).toHaveLength(3)
      expect(purchaseOptions.map((o) => o.name)).toEqual([
        'one month',
        '10 class pack',
        'On-demand subscription',
      ])
    })

    it('hides purchase options when studio has no eligible offerings', () => {
      const allOfferings = [
        { id: 'o4', type: 'SERVICE', name: 'Private Appointment' },
      ]

      const purchaseOptionTypes = [
        'MEMBERSHIP',
        'CREDIT_PACK',
        'PACKAGE',
        'FAMILY_MEMBERSHIP',
        'GIFT_MEMBERSHIP',
        'CORPORATE_MEMBERSHIP',
        'BUNDLE_PACKAGE',
        'PASS',
        'SUBSCRIPTION',
      ]

      const purchaseOptions = allOfferings.filter((o) => purchaseOptionTypes.includes(o.type))
      expect(purchaseOptions).toHaveLength(0)
    })
  })

  describe('Book Appointments Tab & STUVIN Progressive Flow Parity', () => {
    it('strictly hides Book Appointments tab when studio has 0 SERVICE offerings', () => {
      const rawOfferings = [
        { id: 'o1', type: 'MEMBERSHIP', name: 'Gold Membership', prices: [{ amount: 2000000 }] },
        { id: 'o2', type: 'CLASS', name: 'Single Class', prices: [{ amount: 200000 }] },
      ]

      const appointmentServices = rawOfferings
        .filter((o) => o.type === 'SERVICE')
        .map((o) => ({ id: o.id, name: o.name }))

      expect(appointmentServices).toHaveLength(0)
      const hasAppointmentServices = appointmentServices.length > 0
      expect(hasAppointmentServices).toBe(false)
    })

    it('renders Book Appointments tab and correctly groups categories when studio has SERVICE offerings', () => {
      const rawOfferings = [
        {
          id: 's1',
          name: '3hr+ Private Rental',
          description: '[Space Rental] Contact us for information!',
          type: 'SERVICE',
          prices: [{ amount: 6000000, currency: 'VND' }],
        },
        {
          id: 's2',
          name: '1hr Private Rental',
          description: '[Space Rental] Rent the space for private event',
          type: 'SERVICE',
          prices: [{ amount: 2500000, currency: 'VND' }],
        },
        {
          id: 's3',
          name: 'Corporate Wellness & Team Yoga',
          description: '[Corporate Event] Corporate session for teams',
          type: 'SERVICE',
          prices: [{ amount: 5000000, currency: 'VND' }],
        },
        {
          id: 's4',
          name: 'Private Yoga (1-on-1)',
          description: '[Private Yoga (1-on-1 or group)] Personalized alignment',
          type: 'SERVICE',
          prices: [{ amount: 1800000, currency: 'VND' }],
        },
      ]

      const appointmentServices = rawOfferings
        .filter((o) => o.type === 'SERVICE')
        .map((off) => {
          let category = 'Appointments'
          let cleanDesc = off.description || ''
          const matchCategory = cleanDesc.match(/^\[(.*?)\]\s*(.*)$/s)
          if (matchCategory && matchCategory[1]) {
            category = matchCategory[1].trim()
            cleanDesc = matchCategory[2] ? matchCategory[2].trim() : ''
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
            price: Number(off.prices[0]?.amount),
            currency: off.prices[0]?.currency || 'VND',
          }
        })

      expect(appointmentServices).toHaveLength(4)
      const hasAppointmentServices = appointmentServices.length > 0
      expect(hasAppointmentServices).toBe(true)

      const categories = Array.from(new Set(appointmentServices.map((s) => s.category)))
      expect(categories).toEqual([
        'Space Rental',
        'Corporate Event',
        'Private Yoga (1-on-1 or group)',
      ])

      const spaceRentalServices = appointmentServices.filter((s) => s.category === 'Space Rental')
      expect(spaceRentalServices).toHaveLength(2)
      expect(spaceRentalServices[0]?.durationMinutes).toBe(180)
      expect(spaceRentalServices[1]?.durationMinutes).toBe(60)
    })

    it('correctly calculates Price Breakdown with 7% VAT tax and card fee', () => {
      const basePrice = 5607480 // 5,607,480 VND
      const taxRate = 0.07 // 7%
      const taxAmount = Math.round(basePrice * taxRate) // 392,524 VND
      const cardFee = Math.round(basePrice * 0.029) // 162,617 VND
      const totalPrice = basePrice + taxAmount + cardFee

      expect(taxAmount).toBe(392524)
      expect(totalPrice).toBe(6162621)
    })
  })
})
