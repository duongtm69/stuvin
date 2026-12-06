import { describe, it, expect, vi, beforeEach } from 'vitest'
import { StaffHourService } from '../src/staff-hour.service'
import { prisma } from '@stuvin/db'

vi.mock('@stuvin/db', () => ({
  prisma: {
    staffProfile: { findFirst: vi.fn(), findUnique: vi.fn() },
    staffHour: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    payRate: { findFirst: vi.fn() },
    $transaction: vi.fn(async (cb) => cb(prisma)),
  },
  withTenantContext: vi.fn(async (_organizationId, cb) => cb(prisma)),
}))

describe('StaffHourService Rate Boundary & Timezone Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('rejects logging hours if the shift crosses a pay rate effective boundary', async () => {
    const staff = {
      id: 'staff_1',
      organizationId: 'org_A',
      instructorProfile: { id: 'inst_1' },
    }
    vi.mocked(prisma.staffProfile.findFirst).mockResolvedValueOnce(staff as any)
    vi.mocked(prisma.staffHour.findFirst).mockResolvedValueOnce(null) // no overlap

    const startAt = new Date('2026-08-01T08:00:00Z')
    const endAt = new Date('2026-08-01T12:00:00Z')

    // Rate at start is Rate 1 (100,000)
    vi.mocked(prisma.payRate.findFirst).mockResolvedValueOnce({
      id: 'rate_1',
      amount: 100000,
      type: 'HOURLY',
    } as any)
    // Rate at end is Rate 2 (120,000)
    vi.mocked(prisma.payRate.findFirst).mockResolvedValueOnce({
      id: 'rate_2',
      amount: 120000,
      type: 'HOURLY',
    } as any)

    await expect(StaffHourService.logHours('org_A', 'staff_1', { startAt, endAt })).rejects.toThrow(
      'Shift crosses a pay rate effective boundary. Please log separate time entries for each rate period.',
    )

    expect(prisma.staffHour.create).not.toHaveBeenCalled()
  })

  it('successfully logs hours and preserves explicit timezone when shift is within a single rate boundary', async () => {
    const staff = {
      id: 'staff_1',
      organizationId: 'org_A',
      instructorProfile: { id: 'inst_1' },
    }
    vi.mocked(prisma.staffProfile.findFirst).mockResolvedValueOnce(staff as any)
    vi.mocked(prisma.staffHour.findFirst).mockResolvedValueOnce(null)

    const startAt = new Date('2026-08-01T08:00:00Z')
    const endAt = new Date('2026-08-01T12:00:00Z')
    const rate = { id: 'rate_1', amount: 150000, type: 'HOURLY' }

    vi.mocked(prisma.payRate.findFirst).mockResolvedValueOnce(rate as any)
    vi.mocked(prisma.payRate.findFirst).mockResolvedValueOnce(rate as any)
    vi.mocked(prisma.staffHour.create).mockResolvedValueOnce({
      id: 'hour_1',
    } as any)

    await StaffHourService.logHours('org_A', 'staff_1', {
      startAt,
      endAt,
      timezone: 'Asia/Ho_Chi_Minh',
      notes: 'Morning shift',
    })

    expect(prisma.staffHour.create).toHaveBeenCalledWith({
      data: {
        organizationId: 'org_A',
        staffProfileId: 'staff_1',
        startAt,
        endAt,
        timezone: 'Asia/Ho_Chi_Minh',
        rateAmount: 150000,
        rateCurrency: 'VND',
        payRateId: 'rate_1',
        notes: 'Morning shift',
      },
    })
  })
})
