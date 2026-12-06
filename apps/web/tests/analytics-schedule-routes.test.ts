import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn().mockResolvedValue({
    organizationId: 'org_test_1',
    slug: 'test-studio',
    name: 'Test Studio',
    timezone: 'Asia/Ho_Chi_Minh',
    currency: 'VND',
    planTier: 'PRO',
  }),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn().mockResolvedValue({
        user: { id: 'usr_admin_1', role: 'ADMIN' },
      }),
    },
  },
  requirePermission: vi.fn().mockResolvedValue(undefined),
  ForbiddenError: class ForbiddenError extends Error {
    constructor(perm: string) {
      super(`Forbidden: ${perm}`)
      this.name = 'ForbiddenError'
    }
  },
}))

// Declared database/cash-reader unit fixtures. Native journal/RLS oracles live in analytics-live-report.real-db.test.ts.
const { mockPrismaData, calendarDays } = vi.hoisted(() => {
  const calendarDays = () => Array.from({ length: 7 }, (_, index) => {
    const now = new Date(), start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 6 + index))
    return { date: start.toISOString().slice(0, 10), start, end: new Date(start.getTime() + 86400_000) }
  })
  const mockPrismaData = {
    organization: { findUniqueOrThrow: vi.fn().mockResolvedValue({ currency: 'VND', timezone: 'UTC' }) },
    $queryRaw: vi.fn(query => query.sql.includes('WITH local') ? calendarDays()
      : query.sql.includes('FROM enrollments') ? [{ date: calendarDays()[6]!.date, count: 15n }] : [{ count: 4n }]),
    paymentTransaction: { count: vi.fn().mockResolvedValue(0) },
    invoice: { count: vi.fn().mockResolvedValue(0) },
    entitlement: { count: vi.fn().mockResolvedValue(0) },
    enrollment: {
      count: vi.fn().mockResolvedValue(15),
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'enr_1',
          customerProfileId: 'cp_1',
          createdAt: new Date(),
          status: 'BOOKED',
          customerProfile: { fullName: 'Nguyen Van A' },
          classSchedule: { name: 'Pilates Reformer' },
        },
      ]),
    },
    customerProfile: {
      count: vi.fn().mockResolvedValue(6),
      findMany: vi.fn().mockResolvedValue([
        { id: 'cp_1', fullName: 'Nguyen Van A' },
      ]),
    },
    classSession: {
      count: vi.fn().mockResolvedValue(4),
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'sess_1',
          classScheduleId: 'sch_1',
          startsAt: new Date('2026-08-22T09:00:00Z'),
          endsAt: new Date('2026-08-22T10:00:00Z'),
          status: 'SCHEDULED',
          overrideInstructorProfileId: null,
          enrollments: [{ id: 'enr_1', status: 'BOOKED' }],
        },
      ]),
    },
    classSchedule: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'sch_1',
          name: 'Pilates Reformer Core',
          description: 'Lớp nâng cao',
          instructorProfileId: 'ins_1',
          maxCapacity: 12,
          roomId: 'room_1',
          locationId: 'loc_1',
          room: { id: 'room_1', name: 'Phòng Reformer' },
          location: { id: 'loc_1', name: 'Chi nhánh Quận 1' },
        },
      ]),
    },
    instructorProfile: {
      findMany: vi.fn().mockResolvedValue([
        {
          id: 'ins_1',
          fullName: 'Master HLV Linh',
          staffProfile: {
            fullName: 'Master HLV Linh',
            avatarUrl: null,
            phone: '0901234567',
          },
        },
      ]),
    },
    staffTask: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'task_1', title: 'Gọi điện chăm sóc khách hàng tập thử', status: 'TODO' },
      ]),
    },
  }
  return { mockPrismaData, calendarDays }
})

vi.mock('@stuvin/finance', async original => {
  const actual = await original<typeof import('@stuvin/finance')>()
  const { Prisma } = await import('@stuvin/db')
  return { ...actual, readRecordedCashReport: vi.fn(async () => ({
    basis: 'RECORDED_CASH_V1', reviewCount: 0, excludedCurrencyPaymentCount: 0, excludedNonCashPaymentCount: 0,
    daily: calendarDays().map((day, index) => ({ date: day.date, net: new Prisma.Decimal(index === 6 ? '5000000' : '0'),
      gross: new Prisma.Decimal(index === 6 ? '5000000' : '0'), refunded: new Prisma.Decimal(0), returned: new Prisma.Decimal(0), reviewCount: 0 })),
  })) }
})

vi.mock('@stuvin/db', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@stuvin/db')>()),
  prisma: mockPrismaData,
  platformPrisma: mockPrismaData,
  createTenantDb: vi.fn(() => mockPrismaData),
  withTenantContext: vi.fn((_orgId, fn) => fn(mockPrismaData)),
}))



import { GET as getDashboardKpis } from '../app/api/analytics/dashboard-kpis/route.ts'
import { GET as getSchedule } from '../app/api/schedule/route.ts'

describe('Dashboard KPIs and Schedule API Routes', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('GET /api/analytics/dashboard-kpis returns computed KPIs and 7-day revenue', async () => {
    const req = new NextRequest('http://localhost:3000/api/analytics/dashboard-kpis')
    const res = await getDashboardKpis(req)
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.data.kpis.todayRevenue).toBe('5000000')
    expect(json.data.kpis.todayBookings).toBe(15)
    expect(json.data.kpis.weekNewCustomers).toBe(6)
    expect(json.data.kpis.todayClasses).toBe(4)
    expect(json.data.sevenDaysRevenue.length).toBe(7)
    expect(json.data.recentActivities.length).toBe(1)
    expect(json.data.recentActivities[0].title).toContain('Nguyen Van A')
  })

  it('GET /api/schedule returns calendar sessions with teacher, room, and capacity info', async () => {
    const req = new NextRequest('http://localhost:3000/api/schedule?weekStart=2026-08-17')
    const res = await getSchedule(req)
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.data.length).toBe(1)
    expect(json.data[0].id).toBe('sess_1')
    expect(json.data[0].className).toBe('Pilates Reformer Core')
    expect(json.data[0].teacherName).toBe('Master HLV Linh')
    expect(json.data[0].roomName).toBe('Phòng Reformer')
    expect(json.data[0].enrolledCount).toBe(1)
    expect(json.data[0].capacity).toBe(12)
  })
})
