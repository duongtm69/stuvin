import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ClassService } from '../src/class.service'
import type { ClassRepository } from '../src/class.repository'
import type { ClassEventPublisher } from '../src/class.events'
import type { ClassSession, ClassSchedule, TenantContext } from '../src/class.types'

const ctx: TenantContext = {
  organizationId: 'org_test_overlap',
  userId: 'user_admin',
  role: 'OWNER',
  permissions: ['class.write', 'class.read'],
}

describe('Schedule Correctness Gates — Overlap & Collision Rules', () => {
  let mockRepo: Partial<ClassRepository>
  let mockEvents: Partial<ClassEventPublisher>
  let mockTeacherService: any
  let mockPolicies: any
  let service: ClassService

  let sessionsDb: ClassSession[]
  let schedulesDb: ClassSchedule[]

  beforeEach(() => {
    sessionsDb = []
    schedulesDb = [
      {
        id: 'sched_1',
        organizationId: 'org_test_overlap',
        name: 'Yoga Sáng',
        description: null,
        instructorProfileId: 'teacher_1',
        startAt: new Date('2026-08-10T08:00:00Z'),
        endAt: new Date('2026-08-10T09:00:00Z'),
        recurringRule: null,
        locationId: null,
        roomId: 'room_1',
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
      findScheduleById: async (_ctx, id) => schedulesDb.find((s) => s.id === id) ?? null,
      createSession: async (_ctx, input) => {
        const session: ClassSession = {
          id: `sess_${sessionsDb.length + 1}`,
          organizationId: _ctx.organizationId,
          classScheduleId: input.classScheduleId,
          startsAt: input.startsAt,
          endsAt: input.endsAt,
          status: 'SCHEDULED',
          overrideInstructorProfileId: input.overrideInstructorProfileId ?? input.overrideTeacherId ?? null,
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
      },
      findSessionById: async (_ctx, id) => sessionsDb.find((s) => s.id === id) ?? null,
      updateSession: async (_ctx, id, data) => {
        const s = sessionsDb.find((item) => item.id === id)
        if (!s) throw new Error('Not found')
        Object.assign(s, data)
        return s
      },
      findInstructorSessionOverlap: async (_ctx, instructorId, startsAt, endsAt, excludeSessionId) => {
        const candidate = sessionsDb.find((s) => {
          if (excludeSessionId && s.id === excludeSessionId) return false
          if (s.status === 'CANCELLED') return false
          const sched = schedulesDb.find((sch) => sch.id === s.classScheduleId)
          const effTeacher = s.overrideInstructorProfileId ?? sched?.instructorProfileId
          if (effTeacher !== instructorId) return false
          // Overlap: start < endsAt AND end > startsAt
          return s.startsAt < endsAt && s.endsAt > startsAt
        })
        return candidate ?? null
      },
      findTeacherSessionOverlap: async (_ctx, teacherId, startsAt, endsAt, excludeSessionId) => {
        const candidate = sessionsDb.find((s) => {
          if (excludeSessionId && s.id === excludeSessionId) return false
          if (s.status === 'CANCELLED') return false
          const sched = schedulesDb.find((sch) => sch.id === s.classScheduleId)
          const effTeacher = s.overrideInstructorProfileId ?? sched?.instructorProfileId
          if (effTeacher !== teacherId) return false
          // Overlap: start < endsAt AND end > startsAt
          return s.startsAt < endsAt && s.endsAt > startsAt
        })
        return candidate ?? null
      },
      findRoomSessionOverlap: async (_ctx, roomId, startsAt, endsAt, excludeSessionId) => {
        const candidate = sessionsDb.find((s) => {
          if (excludeSessionId && s.id === excludeSessionId) return false
          if (s.status === 'CANCELLED') return false
          const sched = schedulesDb.find((sch) => sch.id === s.classScheduleId)
          const effRoom = s.overrideRoomId ?? sched?.roomId
          if (effRoom !== roomId) return false
          // Overlap: start < endsAt AND end > startsAt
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

  it('1. Teacher Overlap: rejects overlapping session for the same teacher', async () => {
    await service.createSession(ctx, {
      classScheduleId: 'sched_1',
      startsAt: new Date('2026-08-10T08:00:00Z'),
      endsAt: new Date('2026-08-10T09:00:00Z'),
    })

    await expect(
      service.createSession(ctx, {
        classScheduleId: 'sched_1',
        startsAt: new Date('2026-08-10T08:30:00Z'),
        endsAt: new Date('2026-08-10T09:30:00Z'),
      }),
    ).rejects.toThrow('Teacher is already assigned to another session during this time slot')
  })

  it('2. Adjacent Non-Overlap: allows 08:00-09:00 and 09:00-10:00 without conflict', async () => {
    const s1 = await service.createSession(ctx, {
      classScheduleId: 'sched_1',
      startsAt: new Date('2026-08-10T08:00:00Z'),
      endsAt: new Date('2026-08-10T09:00:00Z'),
    })
    expect(s1.id).toBeDefined()

    const s2 = await service.createSession(ctx, {
      classScheduleId: 'sched_1',
      startsAt: new Date('2026-08-10T09:00:00Z'),
      endsAt: new Date('2026-08-10T10:00:00Z'),
    })
    expect(s2.id).toBeDefined()
  })

  it('3. Cancelled Slot Reuse: allows new session at same slot if previous session was CANCELLED', async () => {
    const s1 = await service.createSession(ctx, {
      classScheduleId: 'sched_1',
      startsAt: new Date('2026-08-10T08:00:00Z'),
      endsAt: new Date('2026-08-10T09:00:00Z'),
    })

    await service.updateSession(ctx, s1.id, { status: 'CANCELLED', expectedVersion: s1.version ?? 1 })

    const s2 = await service.createSession(ctx, {
      classScheduleId: 'sched_1',
      startsAt: new Date('2026-08-10T08:00:00Z'),
      endsAt: new Date('2026-08-10T09:00:00Z'),
    })
    expect(s2.id).toBeDefined()
  })

  it('4. Room Overlap: rejects overlapping sessions in the same room', async () => {
    await service.createSession(ctx, {
      classScheduleId: 'sched_1',
      startsAt: new Date('2026-08-10T14:00:00Z'),
      endsAt: new Date('2026-08-10T15:00:00Z'),
    })

    schedulesDb.push({
      id: 'sched_2',
      organizationId: 'org_test_overlap',
      name: 'Pilates Chiều',
      description: null,
      instructorProfileId: 'teacher_2',
      startAt: new Date('2026-08-10T14:00:00Z'),
      endAt: new Date('2026-08-10T15:00:00Z'),
      recurringRule: null,
      locationId: null,
      roomId: 'room_1',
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

    await expect(
      service.createSession(ctx, {
        classScheduleId: 'sched_2',
        startsAt: new Date('2026-08-10T14:30:00Z'),
        endsAt: new Date('2026-08-10T15:30:00Z'),
      }),
    ).rejects.toThrow('Room is already booked for another session during this time slot')
  })
})
