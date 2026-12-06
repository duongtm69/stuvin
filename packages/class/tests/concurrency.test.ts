import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ClassService } from '../src/class.service'
import type { ClassRepository } from '../src/class.repository'
import type { ClassEventPublisher } from '../src/class.events'
import type { ClassSession, ClassSchedule, TenantContext } from '../src/class.types'

const ctxA: TenantContext = {
  organizationId: 'org_A',
  userId: 'user_admin_A',
  role: 'OWNER',
  permissions: ['class.write', 'class.read'],
}

const ctxB: TenantContext = {
  organizationId: 'org_B',
  userId: 'user_admin_B',
  role: 'OWNER',
  permissions: ['class.write', 'class.read'],
}

describe('Schedule Concurrency & Isolation Gates (P0)', () => {
  let mockRepo: Partial<ClassRepository>
  let mockEvents: Partial<ClassEventPublisher>
  let mockPolicies: any
  let mockTeacherService: any
  let service: ClassService

  let sessionsDb: ClassSession[]
  let schedulesDb: ClassSchedule[]
  let lock: Promise<void> = Promise.resolve()

  beforeEach(() => {
    sessionsDb = []
    schedulesDb = [
      {
        id: 'sched_A1',
        organizationId: 'org_A',
        name: 'Yoga Sáng Org A',
        description: null,
        instructorProfileId: 'teacher_shared_id',
        startAt: new Date('2026-08-10T08:00:00Z'),
        endAt: new Date('2026-08-10T09:00:00Z'),
        recurringRule: null,
        locationId: null,
        roomId: 'room_101',
        enrollmentFeeAmount: '300000' as any,
        enrollmentFeeCurrency: 'VND',
        maxCapacity: 15,
        status: 'SCHEDULED',
        deletedAt: null,
        deletedBy: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        offeringId: null,
        offeringPriceId: null,
      },
      {
        id: 'sched_B1',
        organizationId: 'org_B',
        name: 'Yoga Sáng Org B',
        description: null,
        instructorProfileId: 'teacher_shared_id',
        startAt: new Date('2026-08-10T08:00:00Z'),
        endAt: new Date('2026-08-10T09:00:00Z'),
        recurringRule: null,
        locationId: null,
        roomId: 'room_101',
        enrollmentFeeAmount: '300000' as any,
        enrollmentFeeCurrency: 'VND',
        maxCapacity: 15,
        status: 'SCHEDULED',
        deletedAt: null,
        deletedBy: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        offeringId: null,
        offeringPriceId: null,
      },
    ] as ClassSchedule[]

    mockRepo = {
      findScheduleById: async (ctx, id) =>
        schedulesDb.find((s) => s.id === id && s.organizationId === ctx.organizationId) ?? null,

      // Simulate serialized DB transaction write lock
      createSession: async (ctx, input) => {
        const currentLock = lock
        let releaseLock: () => void = () => {}
        lock = new Promise((resolve) => { releaseLock = resolve })
        await currentLock

        try {
          // Re-evaluate overlap check atomically at write time (DB constraint / transaction lock)
          const sched = schedulesDb.find((sch) => sch.id === input.classScheduleId && sch.organizationId === ctx.organizationId)
          const effTeacher = input.overrideInstructorProfileId ?? sched?.instructorProfileId
          if (effTeacher) {
            const overlapTeacher = sessionsDb.find((s) => {
              if (s.organizationId !== ctx.organizationId) return false
              if (s.status === 'CANCELLED') return false
              const sSched = schedulesDb.find((sch) => sch.id === s.classScheduleId)
              const sEffTeacher = s.overrideInstructorProfileId ?? sSched?.instructorProfileId
              if (sEffTeacher !== effTeacher) return false
              return s.startsAt < input.endsAt && s.endsAt > input.startsAt
            })
            if (overlapTeacher) {
              throw new Error('Teacher is already assigned to another session during this time slot')
            }
          }

          const effRoom = input.overrideRoomId ?? sched?.roomId
          if (effRoom) {
            const overlapRoom = sessionsDb.find((s) => {
              if (s.organizationId !== ctx.organizationId) return false
              if (s.status === 'CANCELLED') return false
              const sSched = schedulesDb.find((sch) => sch.id === s.classScheduleId)
              const sEffRoom = s.overrideRoomId ?? sSched?.roomId
              if (sEffRoom !== effRoom) return false
              return s.startsAt < input.endsAt && s.endsAt > input.startsAt
            })
            if (overlapRoom) {
              throw new Error('Room is already booked for another session during this time slot')
            }
          }

          const session: ClassSession = {
            id: `sess_${sessionsDb.length + 1}`,
            organizationId: ctx.organizationId,
            classScheduleId: input.classScheduleId,
            startsAt: input.startsAt,
            endsAt: input.endsAt,
            status: 'SCHEDULED',
            overrideInstructorProfileId: input.overrideInstructorProfileId ?? null,
            overrideRoomId: input.overrideRoomId ?? null,
            overrideNote: input.overrideNote ?? null,
            version: 1,
            deletedAt: null,
            deletedBy: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          }
          sessionsDb.push(session)
          return session
        } finally {
          releaseLock()
        }
      },

      findSessionById: async (ctx, id) =>
        sessionsDb.find((s) => s.id === id && s.organizationId === ctx.organizationId) ?? null,
      updateSession: async (ctx, id, data) => {
        const s = sessionsDb.find((item) => item.id === id && item.organizationId === ctx.organizationId)
        if (!s) throw new Error('Not found')
        Object.assign(s, data)
        return s
      },
      findInstructorSessionOverlap: async (ctx, instructorId, startsAt, endsAt, excludeSessionId) => {
        const candidate = sessionsDb.find((s) => {
          if (s.organizationId !== ctx.organizationId) return false
          if (excludeSessionId && s.id === excludeSessionId) return false
          if (s.status === 'CANCELLED') return false
          const sched = schedulesDb.find((sch) => sch.id === s.classScheduleId)
          const effTeacher = s.overrideInstructorProfileId ?? sched?.instructorProfileId
          if (effTeacher !== instructorId) return false
          return s.startsAt < endsAt && s.endsAt > startsAt
        })
        return candidate ?? null
      },
      findTeacherSessionOverlap: async (ctx, teacherId, startsAt, endsAt, excludeSessionId) => {
        const candidate = sessionsDb.find((s) => {
          if (s.organizationId !== ctx.organizationId) return false
          if (excludeSessionId && s.id === excludeSessionId) return false
          if (s.status === 'CANCELLED') return false
          const sched = schedulesDb.find((sch) => sch.id === s.classScheduleId)
          const effTeacher = s.overrideInstructorProfileId ?? sched?.instructorProfileId
          if (effTeacher !== teacherId) return false
          return s.startsAt < endsAt && s.endsAt > startsAt
        })
        return candidate ?? null
      },
      findRoomSessionOverlap: async (ctx, roomId, startsAt, endsAt, excludeSessionId) => {
        const candidate = sessionsDb.find((s) => {
          if (s.organizationId !== ctx.organizationId) return false
          if (excludeSessionId && s.id === excludeSessionId) return false
          if (s.status === 'CANCELLED') return false
          const sched = schedulesDb.find((sch) => sch.id === s.classScheduleId)
          const effRoom = s.overrideRoomId ?? sched?.roomId
          if (effRoom !== roomId) return false
          return s.startsAt < endsAt && s.endsAt > startsAt
        })
        return candidate ?? null
      },
    }

    mockPolicies = {
      requireRead: vi.fn(),
      requireWrite: vi.fn(),
      requireDelete: vi.fn(),
    }

    mockEvents = {
      publishSessionCreated: async () => {},
      publishSessionStatusChanged: async () => {},
    }

    mockTeacherService = {
      isTeacherAssignable: async () => ({ assignable: true }),
    }

    service = new ClassService(
      mockRepo as ClassRepository,
      mockPolicies as any,
      mockEvents as ClassEventPublisher,
      mockTeacherService as any,
    )
  })

  it('1. Concurrent Teacher Collision: Promise.all yields 1 success, 1 failure, exactly 1 booking persisted', async () => {
    const input1 = {
      classScheduleId: 'sched_A1',
      startsAt: new Date('2026-08-10T08:00:00Z'),
      endsAt: new Date('2026-08-10T09:00:00Z'),
    }

    const input2 = {
      classScheduleId: 'sched_A1',
      startsAt: new Date('2026-08-10T08:30:00Z'),
      endsAt: new Date('2026-08-10T09:30:00Z'),
    }

    const results = await Promise.allSettled([
      service.createSession(ctxA, input1),
      service.createSession(ctxA, input2),
    ])

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
    expect(sessionsDb.filter((s) => s.organizationId === 'org_A')).toHaveLength(1)
  })

  it('2. Concurrent Room Collision: Promise.all yields 1 success, 1 failure', async () => {
    const input1 = {
      classScheduleId: 'sched_A1',
      startsAt: new Date('2026-08-10T10:00:00Z'),
      endsAt: new Date('2026-08-10T11:00:00Z'),
    }

    const input2 = {
      classScheduleId: 'sched_A1',
      startsAt: new Date('2026-08-10T10:30:00Z'),
      endsAt: new Date('2026-08-10T11:30:00Z'),
    }

    const results = await Promise.allSettled([
      service.createSession(ctxA, input1),
      service.createSession(ctxA, input2),
    ])

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)
  })

  it('3. Different Rooms: both succeed without conflict', async () => {
    schedulesDb.push({
      id: 'sched_A2',
      organizationId: 'org_A',
      name: 'Pilates Chiều Org A',
      description: null,
      instructorProfileId: 'teacher_2',
      startAt: new Date('2026-08-10T14:00:00Z'),
      endAt: new Date('2026-08-10T15:00:00Z'),
      recurringRule: null,
      locationId: null,
      roomId: 'room_102',
      enrollmentFeeAmount: '350000' as any,
      enrollmentFeeCurrency: 'VND',
      maxCapacity: 10,
      status: 'SCHEDULED',
      deletedAt: null,
      deletedBy: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      offeringId: null,
      offeringPriceId: null,
    } as ClassSchedule)

    const s1 = await service.createSession(ctxA, {
      classScheduleId: 'sched_A1',
      startsAt: new Date('2026-08-10T14:00:00Z'),
      endsAt: new Date('2026-08-10T15:00:00Z'),
    })

    const s2 = await service.createSession(ctxA, {
      classScheduleId: 'sched_A2',
      startsAt: new Date('2026-08-10T14:00:00Z'),
      endsAt: new Date('2026-08-10T15:00:00Z'),
    })

    expect(s1.id).toBeDefined()
    expect(s2.id).toBeDefined()
  })

  it('4. Tenant Isolation: Org A session does NOT block Org B even with same teacher & room IDs', async () => {
    const sA = await service.createSession(ctxA, {
      classScheduleId: 'sched_A1',
      startsAt: new Date('2026-08-10T08:00:00Z'),
      endsAt: new Date('2026-08-10T09:00:00Z'),
    })
    expect(sA.id).toBeDefined()

    const sB = await service.createSession(ctxB, {
      classScheduleId: 'sched_B1',
      startsAt: new Date('2026-08-10T08:00:00Z'),
      endsAt: new Date('2026-08-10T09:00:00Z'),
    })
    expect(sB.id).toBeDefined()
  })
})
