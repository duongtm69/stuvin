import { describe, it, expect, vi, beforeEach } from 'vitest'
import { OverlapValidator } from '../src/overlap.validator'

describe('OverlapValidator', () => {
  const mockDb = {
    appointment: {
      findMany: vi.fn(),
    },
    appointmentResource: {
      findMany: vi.fn(),
    },
  } as any

  const validator = new OverlapValidator(mockDb)

  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('intervalsOverlap static calculation', () => {
    it('correctly calculates half-open intervals [A_start, A_end) and [B_start, B_end)', () => {
      const aStart = new Date('2026-09-01T09:00:00Z')
      const aEnd = new Date('2026-09-01T10:00:00Z')

      // Case 1: Exactly adjacent (Back-to-back) -> [09:00, 10:00) and [10:00, 11:00) DO NOT overlap
      const bStartAdjacent = new Date('2026-09-01T10:00:00Z')
      const bEndAdjacent = new Date('2026-09-01T11:00:00Z')
      expect(OverlapValidator.intervalsOverlap(aStart, aEnd, bStartAdjacent, bEndAdjacent)).toBe(false)

      // Case 2: Adjacent preceding -> [08:00, 09:00) and [09:00, 10:00) DO NOT overlap
      const bStartPreceding = new Date('2026-09-01T08:00:00Z')
      const bEndPreceding = new Date('2026-09-01T09:00:00Z')
      expect(OverlapValidator.intervalsOverlap(aStart, aEnd, bStartPreceding, bEndPreceding)).toBe(false)

      // Case 3: Partial overlap (starts during A)
      const bStartOverlap = new Date('2026-09-01T09:30:00Z')
      const bEndOverlap = new Date('2026-09-01T10:30:00Z')
      expect(OverlapValidator.intervalsOverlap(aStart, aEnd, bStartOverlap, bEndOverlap)).toBe(true)

      // Case 4: Complete containment (B inside A)
      const bStartInside = new Date('2026-09-01T09:15:00Z')
      const bEndInside = new Date('2026-09-01T09:45:00Z')
      expect(OverlapValidator.intervalsOverlap(aStart, aEnd, bStartInside, bEndInside)).toBe(true)

      // Case 5: Complete containment (A inside B)
      const bStartOutside = new Date('2026-09-01T08:00:00Z')
      const bEndOutside = new Date('2026-09-01T11:00:00Z')
      expect(OverlapValidator.intervalsOverlap(aStart, aEnd, bStartOutside, bEndOutside)).toBe(true)
    })
  })

  describe('checkOverlaps database verification', () => {
    const startAt = new Date('2026-09-01T09:00:00Z')
    const endAt = new Date('2026-09-01T10:00:00Z')

    it('returns no overlap when no bookings exist', async () => {
      mockDb.appointment.findMany.mockResolvedValue([])

      const result = await validator.checkOverlaps({
        organizationId: 'org_1',
        startAt,
        endAt,
        teacherId: 'tch_1',
        locationId: 'loc_1',
        roomId: 'rm_1',
      })

      expect(result.hasOverlap).toBe(false)
    })

    it('detects Teacher overlap with CONFIRMED appointment', async () => {
      mockDb.appointment.findMany.mockResolvedValueOnce([
        {
          id: 'app_conflict_1',
          teacherId: 'tch_1',
          status: 'CONFIRMED',
          startAt: new Date('2026-09-01T09:30:00Z'),
          endAt: new Date('2026-09-01T10:30:00Z'),
        },
      ])

      const result = await validator.checkOverlaps({
        organizationId: 'org_1',
        startAt,
        endAt,
        teacherId: 'tch_1',
        locationId: 'loc_1',
      })

      expect(result.hasOverlap).toBe(true)
      expect(result.conflictType).toBe('TEACHER')
      expect(result.conflictingAppointmentId).toBe('app_conflict_1')
    })

    it('ignores expired HELD appointments when evaluating overlaps', async () => {
      const pastHold = new Date(Date.now() - 60000) // Expired 1 min ago
      mockDb.appointment.findMany.mockResolvedValueOnce([
        {
          id: 'app_held_expired',
          teacherId: 'tch_1',
          status: 'HELD',
          holdExpiresAt: pastHold,
          startAt: new Date('2026-09-01T09:00:00Z'),
          endAt: new Date('2026-09-01T10:00:00Z'),
        },
      ])

      const result = await validator.checkOverlaps({
        organizationId: 'org_1',
        startAt,
        endAt,
        teacherId: 'tch_1',
        locationId: 'loc_1',
      })

      expect(result.hasOverlap).toBe(false)
    })

    it('detects Room overlap', async () => {
      mockDb.appointment.findMany
        .mockResolvedValueOnce([]) // Teacher check OK
        .mockResolvedValueOnce([
          {
            id: 'app_room_conflict',
            roomId: 'rm_1',
            status: 'CONFIRMED',
            startAt,
            endAt,
          },
        ]) // Room check conflict

      const result = await validator.checkOverlaps({
        organizationId: 'org_1',
        startAt,
        endAt,
        teacherId: 'tch_1',
        locationId: 'loc_1',
        roomId: 'rm_1',
      })

      expect(result.hasOverlap).toBe(true)
      expect(result.conflictType).toBe('ROOM')
      expect(result.conflictingAppointmentId).toBe('app_room_conflict')
    })

    it('detects Resource overlap', async () => {
      mockDb.appointment.findMany.mockResolvedValue([])
      mockDb.appointmentResource.findMany.mockResolvedValueOnce([
        {
          resourceId: 'res_pilates_reformer',
          appointmentId: 'app_res_conflict',
          appointment: {
            id: 'app_res_conflict',
            status: 'CONFIRMED',
            startAt,
            endAt,
          },
        },
      ])

      const result = await validator.checkOverlaps({
        organizationId: 'org_1',
        startAt,
        endAt,
        teacherId: 'tch_1',
        locationId: 'loc_1',
        resourceIds: ['res_pilates_reformer'],
      })

      expect(result.hasOverlap).toBe(true)
      expect(result.conflictType).toBe('RESOURCE')
      expect(result.conflictingAppointmentId).toBe('app_res_conflict')
    })
  })
})
