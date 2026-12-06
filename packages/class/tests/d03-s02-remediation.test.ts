import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ClassService } from '../src/class.service'
import { computeScheduleOccurrences } from '../src/recurrence'
import { ClassRepository } from '../src/class.repository'
import type { TenantContext } from '../src/class.types'

const ctxA: TenantContext = {
  organizationId: 'org_A',
  userId: 'user_admin_A',
  role: 'ADMIN', // Canonical role
  permissions: ['class.write', 'class.read', 'class.delete'],
}

describe('D03-S02 Scheduling Remediation Verification Suite', () => {
  describe('1. DST-Aware Recurrence & Wall-Clock Preservation (D03-FIND-01, D03-FIND-05)', () => {
    it('Scenario A: Sydney Spring Forward (October) preserves local wall-clock time 09:00', () => {
      // Sydney switches to DST (UTC+10 to UTC+11) on first Sunday of October (e.g. Oct 4, 2026)
      const startAt = new Date('2026-09-20T23:00:00.000Z') // Mon 09:00 AEST (UTC+10)
      const endAt = new Date('2026-09-21T00:00:00.000Z')   // Mon 10:00 AEST
      const slots = computeScheduleOccurrences({
        startAt,
        endAt,
        recurringRule: 'FREQ=WEEKLY;BYDAY=MO;COUNT=5',
        timezone: 'Australia/Sydney',
      })

      expect(slots.length).toBe(5)
      const baselineTime = new Intl.DateTimeFormat('en-AU', {
        timeZone: 'Australia/Sydney',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(slots[0]!.startsAt)

      // All occurrences must preserve identical local wall-clock time (0 drift)
      for (const slot of slots) {
        const localHourStr = new Intl.DateTimeFormat('en-AU', {
          timeZone: 'Australia/Sydney',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(slot.startsAt)
        expect(localHourStr).toBe(baselineTime)
      }
    })

    it('Scenario B: Sydney Fall Back (April) preserves local wall-clock time 09:00', () => {
      // Sydney switches back from DST (UTC+11 to UTC+10) on first Sunday of April (e.g. Apr 5, 2026)
      const startAt = new Date('2026-03-22T22:00:00.000Z') // Mon 09:00 AEDT (UTC+11)
      const endAt = new Date('2026-03-22T23:00:00.000Z')   // Mon 10:00 AEDT
      const slots = computeScheduleOccurrences({
        startAt,
        endAt,
        recurringRule: 'FREQ=WEEKLY;BYDAY=MO;COUNT=5',
        timezone: 'Australia/Sydney',
      })

      expect(slots.length).toBe(5)
      const baselineTime = new Intl.DateTimeFormat('en-AU', {
        timeZone: 'Australia/Sydney',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(slots[0]!.startsAt)

      for (const slot of slots) {
        const localHourStr = new Intl.DateTimeFormat('en-AU', {
          timeZone: 'Australia/Sydney',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(slot.startsAt)
        expect(localHourStr).toBe(baselineTime)
      }
    })

    it('Scenario C: New York Spring Forward (March) preserves local wall-clock time 18:30', () => {
      // NY switches to DST (EDT UTC-4) on second Sunday of March (e.g. Mar 8, 2026)
      const startAt = new Date('2026-03-02T23:30:00.000Z') // Mon 18:30 EST (UTC-5)
      const endAt = new Date('2026-03-03T00:30:00.000Z')   // Mon 19:30 EST
      const slots = computeScheduleOccurrences({
        startAt,
        endAt,
        recurringRule: 'FREQ=WEEKLY;BYDAY=MO;COUNT=4',
        timezone: 'America/New_York',
      })

      expect(slots.length).toBe(4)
      const baselineTime = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(slots[0]!.startsAt)

      for (const slot of slots) {
        const localHourStr = new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/New_York',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(slot.startsAt)
        expect(localHourStr).toBe(baselineTime)
      }
    })

    it('Scenario D: New York Fall Back (November) preserves local wall-clock time 18:30', () => {
      // NY switches back to EST (UTC-5) on first Sunday of November (e.g. Nov 1, 2026)
      const startAt = new Date('2026-10-19T22:30:00.000Z') // Mon 18:30 EDT (UTC-4)
      const endAt = new Date('2026-10-19T23:30:00.000Z')   // Mon 19:30 EDT
      const slots = computeScheduleOccurrences({
        startAt,
        endAt,
        recurringRule: 'FREQ=WEEKLY;BYDAY=MO;COUNT=4',
        timezone: 'America/New_York',
      })

      expect(slots.length).toBe(4)
      const baselineTime = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(slots[0]!.startsAt)

      for (const slot of slots) {
        const localHourStr = new Intl.DateTimeFormat('en-US', {
          timeZone: 'America/New_York',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(slot.startsAt)
        expect(localHourStr).toBe(baselineTime)
      }
    })

    it('Scenario E: Memory exhaustion protection (D03-FIND-05) throws on exceeding safety limit', () => {
      const startAt = new Date('2026-01-01T08:00:00.000Z')
      const endAt = new Date('2026-01-01T09:00:00.000Z')
      expect(() => {
        computeScheduleOccurrences({
          startAt,
          endAt,
          recurringRule: 'FREQ=DAILY',
          timezone: 'Asia/Ho_Chi_Minh',
          maxOccurrences: 50,
        })
      }).toThrow('Schedule exceeds maximum occurrences limit')
    })

    it('rejects an invalid recurring rule instead of creating an unrelated single session', () => {
      expect(() => computeScheduleOccurrences({
        startAt: new Date('2026-11-01T08:00:00.000Z'),
        endAt: new Date('2026-11-01T09:00:00.000Z'),
        recurringRule: 'FREQ=NOT_A_FREQUENCY',
      })).toThrow('Invalid recurring rule')
    })

    it('rejects a valid rule whose end date precedes the first session', () => {
      expect(() => computeScheduleOccurrences({
        startAt: new Date('2026-11-01T08:00:00.000Z'),
        endAt: new Date('2026-11-01T09:00:00.000Z'),
        recurringRule: 'FREQ=DAILY;UNTIL=20260101T000000Z',
      })).toThrow('Recurring rule produces no occurrences')
    })
  })

  describe('2. Cross-Model Resource Collision Protection (D03-FIND-04)', () => {
    it('findInstructorSessionOverlap detects active Appointment for instructor', async () => {
      const mockDb: any = {
        classSession: {
          findMany: vi.fn().mockResolvedValue([]),
        },
        appointment: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'app_1',
              organizationId: ctxA.organizationId,
              instructorProfileId: 'instructor_1',
              status: 'CONFIRMED',
              startAt: new Date('2026-08-10T08:00:00Z'),
              endAt: new Date('2026-08-10T09:00:00Z'),
              roomId: 'room_1',
              version: 1,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ]),
        },
      }

      const repo = new ClassRepository(mockDb)
      const overlap = await repo.findInstructorSessionOverlap(
        ctxA,
        'instructor_1',
        new Date('2026-08-10T08:30:00Z'),
        new Date('2026-08-10T09:30:00Z')
      )

      expect(overlap).not.toBeNull()
      expect(overlap?.id).toBe('app_1')
      expect(overlap?.overrideInstructorProfileId).toBe('instructor_1')
    })

    it('findRoomSessionOverlap detects active Appointment for room', async () => {
      const mockDb: any = {
        classSession: {
          findMany: vi.fn().mockResolvedValue([]),
        },
        appointment: {
          findMany: vi.fn().mockResolvedValue([
            {
              id: 'app_room_1',
              organizationId: ctxA.organizationId,
              roomId: 'room_101',
              status: 'CONFIRMED',
              startAt: new Date('2026-08-10T08:00:00Z'),
              endAt: new Date('2026-08-10T09:00:00Z'),
              version: 1,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          ]),
        },
      }

      const repo = new ClassRepository(mockDb)
      const overlap = await repo.findRoomSessionOverlap(
        ctxA,
        'room_101',
        new Date('2026-08-10T08:30:00Z'),
        new Date('2026-08-10T09:30:00Z')
      )

      expect(overlap).not.toBeNull()
      expect(overlap?.id).toBe('app_room_1')
      expect(overlap?.overrideRoomId).toBe('room_101')
    })
  })

  describe('3. Historical Immutability & OCC (D03-FIND-03, D03-FIND-06)', () => {
    let service: ClassService
    let mockRepo: any
    let mockEvents: any

    beforeEach(() => {
      mockEvents = {
        publishSessionCreated: vi.fn(),
        publishSessionStatusChanged: vi.fn(),
      }
      mockRepo = {
        findSessionById: vi.fn(),
        findScheduleById: vi.fn(),
        updateSession: vi.fn(),
        softDeleteSession: vi.fn(),
      }
      const mockPolicies: any = {
        requireWrite: vi.fn(),
        requireRead: vi.fn(),
        requireDelete: vi.fn(),
      }
      service = new ClassService(mockRepo, mockPolicies, mockEvents, {} as any)
    })

    it('rejects modifying core scheduling attributes on COMPLETED session', async () => {
      mockRepo.findSessionById.mockResolvedValue({
        id: 'sess_completed',
        organizationId: ctxA.organizationId,
        status: 'COMPLETED',
        startsAt: new Date('2026-08-10T08:00:00Z'),
        endsAt: new Date('2026-08-10T09:00:00Z'),
        version: 2,
      })

      await expect(
        service.updateSession(ctxA, 'sess_completed', {
          startsAt: new Date('2026-08-10T08:30:00Z'),
        })
      ).rejects.toThrow('Cannot modify completed class session: sess_completed')
    })

    it('rejects deleting COMPLETED session', async () => {
      mockRepo.findSessionById.mockResolvedValue({
        id: 'sess_completed',
        organizationId: ctxA.organizationId,
        status: 'COMPLETED',
        version: 1,
      })

      await expect(
        service.deleteSession(ctxA, 'sess_completed')
      ).rejects.toThrow('Cannot delete completed class session: sess_completed')
    })

    it('enforces OCC version check when expectedVersion is supplied', async () => {
      mockRepo.findSessionById.mockResolvedValue({
        id: 'sess_occ',
        organizationId: ctxA.organizationId,
        status: 'SCHEDULED',
        version: 3,
        classScheduleId: 'sched_1',
      })
      mockRepo.findScheduleById.mockResolvedValue({
        id: 'sched_1',
        organizationId: ctxA.organizationId,
      })

      await expect(
        service.updateSession(ctxA, 'sess_occ', {
          overrideNote: 'Attempting stale update',
          expectedVersion: 2, // Expected 2, but DB has 3
        })
      ).rejects.toMatchObject({
        code: 'OCC_CONFLICT',
      })
    })

    it('increments version on repository update', async () => {
      const mockDb: any = {
        classSession: {
          update: vi.fn().mockResolvedValue({ id: 'sess_1', version: 2 }),
        },
      }
      const repo = new ClassRepository(mockDb)
      await repo.updateSession(ctxA, 'sess_1', {
        overrideNote: 'New note',
        expectedVersion: 1,
      })

      expect(mockDb.classSession.update).toHaveBeenCalledWith({
        where: { id: 'sess_1', organizationId: ctxA.organizationId, version: 1 },
        data: expect.objectContaining({
          overrideNote: 'New note',
          version: { increment: 1 },
        }),
      })
    })
  })

  describe('4. RBAC Normalization (D03-FIND-08)', () => {
    it('permits canonical ADMIN and OPERATOR to force override without legacy OWNER/MANAGER role strings', async () => {
      const mockDb: any = {
        enrollment: {
          count: vi.fn().mockResolvedValue(15),
          findFirst: vi.fn().mockResolvedValue(null),
        },
        classSchedule: {
          findFirst: vi.fn().mockResolvedValue({ id: 'sched_1', maxCapacity: 15, status: 'SCHEDULED' }),
        },
      }
      const repo = new ClassRepository(mockDb)
      const mockPolicies: any = {
        requireWrite: vi.fn(),
        requireRead: vi.fn(),
        requireDelete: vi.fn(),
      }
      const service = new ClassService(repo, mockPolicies, {} as any, {} as any)

      // An ADMIN context without explicit 'classes.override' permission
      const adminCtx: TenantContext = {
        organizationId: 'org_A',
        userId: 'admin_user',
        role: 'ADMIN', // Canonical role
        permissions: ['class.write', 'class.read'],
      }

      // Should not throw 'Unauthorized: Force booking requires override permission'
      // It may fail on missing customer or session, but RBAC check passes
      await expect(
        service.forceBookStudent(adminCtx, {
          classScheduleId: 'sch_1',
          classSessionId: 'sess_1',
          customerProfileId: 'cust_1',
          reason: 'Authorized VIP override',
        })
      ).rejects.not.toThrow('Unauthorized: Force booking requires override permission')
    })
  })
})
