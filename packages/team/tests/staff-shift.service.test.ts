import { describe, it, expect, vi, beforeEach } from 'vitest'
import { StaffShiftService } from '../src/staff-shift.service'

const { mockPrisma } = vi.hoisted(() => {
  const mockPrisma = {
    staffProfile: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    staffHour: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    auditLogBusiness: { create: vi.fn() },
  }
  return { mockPrisma }
})

vi.mock('@stuvin/db', () => ({
  prisma: mockPrisma,
  withTenantContext: vi.fn(async (_organizationId, cb) => cb(mockPrisma)),
}))

describe('StaffShiftService Unit Tests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('getShiftOverview', () => {
    it('returns empty overview when staffProfile is not found', async () => {
      mockPrisma.staffProfile.findFirst.mockResolvedValue(null)

      const result = await StaffShiftService.getShiftOverview('org_1', 'usr_1')
      expect(result.staffProfile).toBeNull()
      expect(result.activeShift).toBeNull()
      expect(result.recentHours).toEqual([])
      expect(result.tasks).toEqual([])
    })

    it('identifies open active shift where startAt === endAt', async () => {
      const now = new Date()
      mockPrisma.staffProfile.findFirst.mockResolvedValue({
        id: 'prof_1',
        fullName: 'Coach John',
        hours: [{ id: 'hour_1', startAt: now, endAt: now, notes: 'Open shift' }],
        tasks: [{ id: 'task_1', title: 'Check equipment' }],
      })

      const result = await StaffShiftService.getShiftOverview('org_1', 'usr_1')
      expect(result.staffProfile).toEqual({
        id: 'prof_1',
        displayName: 'Coach John',
      })
      expect(result.activeShift?.id).toBe('hour_1')
      expect(result.tasks.length).toBe(1)
    })
  })

  describe('clockIn', () => {
    it('returns alreadyClockedIn if there is an active shift', async () => {
      const now = new Date()
      mockPrisma.staffProfile.findFirst.mockResolvedValue({ id: 'prof_1' })
      mockPrisma.staffHour.findFirst.mockResolvedValue({
        id: 'hour_existing',
        startAt: now,
        endAt: now,
        notes: 'Already open',
      })

      const result = await StaffShiftService.clockIn('org_1', { id: 'usr_1' }, { notes: 'New shift' })
      expect(result.alreadyClockedIn).toBe(true)
      expect(result.shift.id).toBe('hour_existing')
      expect(mockPrisma.staffHour.create).not.toHaveBeenCalled()
    })

    it('creates new shift with startAt === endAt on clock in', async () => {
      const now = new Date()
      mockPrisma.staffProfile.findFirst.mockResolvedValue({ id: 'prof_1' })
      mockPrisma.staffHour.findFirst.mockResolvedValue(null)
      mockPrisma.staffHour.create.mockResolvedValue({
        id: 'hour_new',
        startAt: now,
        notes: 'Shift started via Topbar',
      })

      const result = await StaffShiftService.clockIn('org_1', { id: 'usr_1' }, {})
      expect(result.alreadyClockedIn).toBe(false)
      expect(result.shift.id).toBe('hour_new')
      expect(mockPrisma.staffHour.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            organizationId: 'org_1',
            staffProfileId: 'prof_1',
          }),
        }),
      )
    })
  })

  describe('clockOut', () => {
    it('returns null if no staff profile or no active open shift', async () => {
      mockPrisma.staffProfile.findFirst.mockResolvedValue(null)
      const res = await StaffShiftService.clockOut('org_1', 'usr_1', {})
      expect(res).toBeNull()
    })

    it('closes active shift by updating endAt', async () => {
      const startAt = new Date(Date.now() - 3600000)
      const endAt = new Date()
      mockPrisma.staffProfile.findFirst.mockResolvedValue({ id: 'prof_1' })
      mockPrisma.staffHour.findFirst.mockResolvedValue({
        id: 'hour_open',
        startAt,
        endAt: startAt, // open shift
        notes: 'Open',
      })
      mockPrisma.staffHour.update.mockResolvedValue({
        id: 'hour_open',
        startAt,
        endAt,
        notes: 'Open | Done',
      })

      const res = await StaffShiftService.clockOut('org_1', 'usr_1', {
        notes: 'Done',
      })
      expect(res).not.toBeNull()
      expect(res?.id).toBe('hour_open')
      expect(res?.durationMinutes).toBe(60)
    })
  })
})
