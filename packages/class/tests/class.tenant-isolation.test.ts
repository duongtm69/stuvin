/**
 * tests/class.tenant-isolation.test.ts
 *
 * MANDATORY test — blocks CI merge if fails.
 * Layer 1: unit-level isolation (no DB needed)
 * Layer 2: integration with real DB (DATABASE_URL required)
 */

import { randomUUID } from 'node:crypto'
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import { ClassRepository } from '../src/class.repository.ts'
import type { TenantContext } from '../src/class.types.ts'
type ClassDatabase = ConstructorParameters<typeof ClassRepository>[0]
import { drainedTest } from './helpers/drained-test.ts'
import { requireIsolatedClassDatabase } from './helpers/isolated-class-db.ts'

// ================================================================
// LAYER 1: Unit-level isolation contract (runs without DB)
// ================================================================

const TENANT_A: TenantContext = {
  organizationId: 'org_tenant_a',
  userId: 'user_a',
  role: 'ADMIN',
  permissions: ['class.read', 'class.write', 'class.delete'],
}

const TENANT_B: TenantContext = {
  organizationId: 'org_tenant_b',
  userId: 'user_b',
  role: 'ADMIN',
  permissions: ['class.read', 'class.write', 'class.delete'],
}

const mockSchedule = {
  id: 'cs_1',
  organizationId: 'org_tenant_a',
  teacherId: 'teacher_1',
  name: 'Yoga',
  startAt: new Date(),
  endAt: new Date(),
  status: 'SCHEDULED',
}

const mockEnrollment = {
  id: 'enr_1',
  organizationId: 'org_tenant_a',
  studentId: 'student_1',
  classScheduleId: 'cs_1',
  status: 'ACTIVE',
  enrolledAt: new Date(),
}

const mockPrisma = {
  classSchedule: {
    findFirst: vi.fn().mockResolvedValue(null),
    findMany: vi.fn().mockResolvedValue([]),
    count: vi.fn().mockResolvedValue(0),
    create: vi.fn().mockResolvedValue(mockSchedule),
    update: vi.fn().mockResolvedValue({ ...mockSchedule, deletedAt: new Date() }),
  },
  enrollment: {
    findFirst: vi.fn().mockResolvedValue(null),
    findMany: vi.fn().mockResolvedValue([]),
    count: vi.fn().mockResolvedValue(0),
    create: vi.fn().mockResolvedValue(mockEnrollment),
    update: vi.fn().mockResolvedValue({ ...mockEnrollment, status: 'CANCELLED' }),
  },
}

describe('Class — Tenant Isolation Contract (Layer 1: Unit)', () => {
  let repoA: ClassRepository
  let repoB: ClassRepository

  beforeEach(() => {
    vi.clearAllMocks()
    repoA = new ClassRepository(mockPrisma as unknown as ClassDatabase)
    repoB = new ClassRepository(mockPrisma as unknown as ClassDatabase)
  })

  it('findScheduleById: always passes organizationId in where clause', async () => {
    await repoA.findScheduleById(TENANT_A, 'cs_1')

    expect(mockPrisma.classSchedule.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_A.organizationId }),
      }),
    )
    expect(mockPrisma.classSchedule.findFirst).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_B.organizationId }),
      }),
    )
  })

  it('findManySchedules: scoped to tenant A organizationId', async () => {
    await repoA.findManySchedules(TENANT_A, { page: 1, pageSize: 20 })

    const [call] = mockPrisma.classSchedule.findMany.mock.calls
    expect(call![0].where).toMatchObject({ organizationId: TENANT_A.organizationId })
  })

  it('findManySchedules: Tenant B uses B organizationId, not A', async () => {
    await repoB.findManySchedules(TENANT_B, { page: 1, pageSize: 20 })

    const [call] = mockPrisma.classSchedule.findMany.mock.calls
    expect(call![0].where.organizationId).toBe(TENANT_B.organizationId)
    expect(call![0].where.organizationId).not.toBe(TENANT_A.organizationId)
  })

  it('createSchedule: organizationId comes from context, not input', async () => {
    await repoA.createSchedule(TENANT_A, {
      teacherId: 'teacher_1',
      name: 'Yoga',
      startAt: new Date(),
      endAt: new Date(),
    })

    expect(mockPrisma.classSchedule.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ organizationId: TENANT_A.organizationId }),
      }),
    )
  })

  it('softDeleteSchedule: scoped to organizationId — cannot delete across tenants', async () => {
    await repoA.softDeleteSchedule(TENANT_A, 'cs_1')

    expect(mockPrisma.classSchedule.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'cs_1',
          organizationId: TENANT_A.organizationId,
        }),
        data: expect.objectContaining({
          deletedAt: expect.any(Date),
          deletedBy: TENANT_A.userId,
        }),
      }),
    )
    expect(mockPrisma.classSchedule.update).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_B.organizationId }),
      }),
    )
  })

  it('createEnrollment: organizationId comes from context', async () => {
    await repoA.createEnrollment(TENANT_A, {
      studentId: 'student_1',
      classScheduleId: 'cs_1',
      status: 'ACTIVE',
    })

    expect(mockPrisma.enrollment.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ organizationId: TENANT_A.organizationId }),
      }),
    )
  })

  it('findEnrollmentsByClass: scoped to tenant organizationId', async () => {
    await repoA.findEnrollmentsByClass(TENANT_A, 'cs_1')

    const [call] = mockPrisma.enrollment.findMany.mock.calls
    expect(call![0].where).toMatchObject({ organizationId: TENANT_A.organizationId })
  })
})

import { createTenantDb, platformPrisma } from '@stuvin/db'

// ================================================================
// LAYER 2: Integration isolation tests — real DB
// ================================================================

const isolationRun = randomUUID().replaceAll('-', '')
const TEST_ORG_A = `test_isolation_class_${isolationRun}_a`
const TEST_ORG_B = `test_isolation_class_${isolationRun}_b`
const integrationWhere = { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } }

async function cleanupIntegrationFixtures() {
  requireIsolatedClassDatabase()
  const [identity] = await platformPrisma.$queryRaw<Array<{ ownership: string | null }>>`
    SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()
  `
  expect(identity?.ownership).toMatch(/^STUVIN isolated /)
  await platformPrisma.$transaction([
    platformPrisma.enrollment.deleteMany({ where: integrationWhere }),
    platformPrisma.classSession.deleteMany({ where: integrationWhere }),
    platformPrisma.classSchedule.deleteMany({ where: integrationWhere }),
    platformPrisma.organization.deleteMany({ where: { id: { in: [TEST_ORG_A, TEST_ORG_B] } } }),
  ])
}

async function seedIntegrationTenants() {
  await cleanupIntegrationFixtures()
  await platformPrisma.organization.createMany({ data: [TEST_ORG_A, TEST_ORG_B].map(id => ({
    id, slug: id, name: 'STUVIN declared class isolation fixture',
  })) })
}

describe('Class — Tenant Isolation Integration (Layer 2: real DB)', () => {
  const { it, track, drain } = drainedTest()
  beforeEach(() => track(seedIntegrationTenants()))
  afterAll(async () => { await drain(); await cleanupIntegrationFixtures() })

  it('[Layer 2] should NOT return Tenant A schedule when queried from Tenant B', async () => {
    const scheduleA = await platformPrisma.classSchedule.create({
      data: {
        organizationId: TEST_ORG_A,
        name: 'Layer2 Class A',
        startAt: new Date(),
        endAt: new Date(Date.now() + 3600000),
        status: 'SCHEDULED',
      },
    })

    const dbB = createTenantDb(TEST_ORG_B)
    const result = await dbB.classSchedule.findFirst({ where: { id: scheduleA.id } })

    expect(result).toBeNull()
  })

  it('[Layer 2] should NOT list Tenant A schedules when listing from Tenant B', async () => {
    await platformPrisma.classSchedule.createMany({
      data: [
        { organizationId: TEST_ORG_A, name: 'A1', startAt: new Date(), endAt: new Date(Date.now() + 3600000), status: 'SCHEDULED' },
        { organizationId: TEST_ORG_A, name: 'A2', startAt: new Date(), endAt: new Date(Date.now() + 3600000), status: 'SCHEDULED' },
      ],
    })

    const dbB = createTenantDb(TEST_ORG_B)
    const results = await dbB.classSchedule.findMany({})

    expect(results).toHaveLength(0)
  })

  it('[Layer 2] soft-deleted schedules: invisible via tenant client, visible via raw prisma', async () => {
    const dbA = createTenantDb(TEST_ORG_A)
    const schedule = await platformPrisma.classSchedule.create({
      data: {
        organizationId: TEST_ORG_A,
        name: 'To Delete',
        startAt: new Date(),
        endAt: new Date(Date.now() + 3600000),
        status: 'SCHEDULED',
      },
    })

    await platformPrisma.classSchedule.update({
      where: { id: schedule.id },
      data: { deletedAt: new Date(), deletedBy: 'user_a' },
    })

    const notVisible = await dbA.classSchedule.findFirst({ where: { id: schedule.id } })
    expect(notVisible).toBeNull()

    const rawRecord = await platformPrisma.classSchedule.findUnique({ where: { id: schedule.id } })
    expect(rawRecord?.id).toBe(schedule.id)
    expect(rawRecord?.deletedAt).toBeInstanceOf(Date)
  })
})
// ================================================================
// ClassSession — Tenant Isolation Contract
// Bắt buộc: ClassSession là model mới có dữ liệu thật
// Tenant B không được đọc/ghi ClassSession của Tenant A
// ================================================================

describe('ClassSession — Tenant Isolation Contract (Layer 1: Unit)', () => {
  let repoA: ClassRepository
  let repoB: ClassRepository

  const mockSession = {
    id: 'session_1',
    organizationId: 'org_tenant_a',
    classScheduleId: 'cs_1',
    startsAt: new Date('2026-09-01T09:00:00Z'),
    endsAt: new Date('2026-09-01T10:30:00Z'),
    status: 'SCHEDULED',
    overrideTeacherId: null,
    overrideRoomId: null,
    overrideNote: null,
    deletedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  }

  const mockPrismaWithSession = {
    ...mockPrisma,
    classSession: {
      findFirst: vi.fn().mockResolvedValue(null),
      findMany: vi.fn().mockResolvedValue([]),
      create: vi.fn().mockResolvedValue(mockSession),
      update: vi.fn().mockResolvedValue({ ...mockSession, deletedAt: new Date() }),
    },
  }

  beforeEach(() => {
    vi.clearAllMocks()
    repoA = new ClassRepository(mockPrismaWithSession as unknown as ClassDatabase)
    repoB = new ClassRepository(mockPrismaWithSession as unknown as ClassDatabase)
  })

  it('findSessionById: passes organizationId in where clause', async () => {
    await repoA.findSessionById(TENANT_A, 'session_1')

    expect(mockPrismaWithSession.classSession.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_A.organizationId }),
      }),
    )
    expect(mockPrismaWithSession.classSession.findFirst).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_B.organizationId }),
      }),
    )
  })

  it('findSessionsBySchedule: scoped to tenant A organizationId', async () => {
    await repoA.findSessionsBySchedule(TENANT_A, 'cs_1')

    const [call] = mockPrismaWithSession.classSession.findMany.mock.calls
    expect(call![0].where).toMatchObject({ organizationId: TENANT_A.organizationId })
    expect(call![0].where.organizationId).not.toBe(TENANT_B.organizationId)
  })

  it('findSessionsBySchedule: Tenant B uses B organizationId, not A', async () => {
    await repoB.findSessionsBySchedule(TENANT_B, 'cs_1')

    const [call] = mockPrismaWithSession.classSession.findMany.mock.calls
    expect(call![0].where.organizationId).toBe(TENANT_B.organizationId)
    expect(call![0].where.organizationId).not.toBe(TENANT_A.organizationId)
  })

  it('createSession: organizationId comes from context, not input', async () => {
    await repoA.createSession(TENANT_A, {
      classScheduleId: 'cs_1',
      startsAt: new Date('2026-09-01T09:00:00Z'),
      endsAt: new Date('2026-09-01T10:30:00Z'),
    })

    expect(mockPrismaWithSession.classSession.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ organizationId: TENANT_A.organizationId }),
      }),
    )
    // Quan trọng: không thể inject organizationId từ input
    const [call] = mockPrismaWithSession.classSession.create.mock.calls
    expect(call![0].data.organizationId).toBe(TENANT_A.organizationId)
  })

  it('softDeleteSession: scoped — cannot delete across tenants', async () => {
    await repoA.softDeleteSession(TENANT_A, 'session_1')

    expect(mockPrismaWithSession.classSession.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'session_1',
          organizationId: TENANT_A.organizationId,
        }),
        data: expect.objectContaining({
          deletedAt: expect.any(Date),
          deletedBy: TENANT_A.userId,
        }),
      }),
    )
    expect(mockPrismaWithSession.classSession.update).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_B.organizationId }),
      }),
    )
  })

  it('findActiveSession (contract query): scoped to organizationId', async () => {
    await repoA.findActiveSession(TENANT_A, 'session_1')

    expect(mockPrismaWithSession.classSession.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_A.organizationId }),
      }),
    )
  })

  it('findSessionsByDateRange: uses overlap semantics (startsAt < to AND endsAt > from)', async () => {
    const mockPrismaWithSession = {
      ...mockPrisma,
      classSession: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    }
    const repo = new ClassRepository(mockPrismaWithSession as unknown as ClassDatabase)
    const from = new Date('2026-09-01T08:00:00Z')
    const to = new Date('2026-09-01T20:00:00Z')

    await repo.findSessionsByDateRange(TENANT_A, from, to, {})

    const call = mockPrismaWithSession.classSession.findMany.mock.calls[0]
    expect(call).toBeDefined()
    // startsAt lt: to (overlap semantics)
    expect(call![0].where.startsAt).toEqual(expect.objectContaining({ lt: to }))
    // endsAt gt: from (overlap semantics)
    expect(call![0].where.endsAt).toEqual(expect.objectContaining({ gt: from }))
    // deletedAt: null (soft-delete aware)
    expect(call![0].where.deletedAt).toBeNull()
    // tenant scoped
    expect(call![0].where.organizationId).toBe(TENANT_A.organizationId)
  })

  it('findSessionsByDateRange: does NOT leak sessions from other tenants', async () => {
    const mockPrismaMultiTenant = {
      ...mockPrisma,
      classSession: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    }
    const repoB = new ClassRepository(mockPrismaMultiTenant as unknown as ClassDatabase)
    const from = new Date('2026-09-01T00:00:00Z')
    const to = new Date('2026-09-07T23:59:59Z')

    await repoB.findSessionsByDateRange(TENANT_B, from, to, {})

    const call = mockPrismaMultiTenant.classSession.findMany.mock.calls[0]
    expect(call![0].where.organizationId).toBe(TENANT_B.organizationId)
    expect(call![0].where.organizationId).not.toBe(TENANT_A.organizationId)
  })
})

describe('ClassSession — Tenant Isolation Integration (Layer 2: real DB)', () => {
  const { it, track, drain } = drainedTest()
  let scheduleAId: string

  beforeEach(() => track((async () => {
    await seedIntegrationTenants()

    const scheduleA = await platformPrisma.classSchedule.create({
      data: {
        organizationId: TEST_ORG_A,
        name: 'Layer2 ClassSession Test',
        startAt: new Date(),
        endAt: new Date(Date.now() + 3600000),
        status: 'SCHEDULED',
      },
    })
    scheduleAId = scheduleA.id
  })()))
  afterAll(async () => { await drain(); await cleanupIntegrationFixtures() })

  it('[Layer 2] Tenant B cannot read ClassSession belonging to Tenant A', async () => {
    const sessionA = await platformPrisma.classSession.create({
      data: {
        organizationId: TEST_ORG_A,
        classScheduleId: scheduleAId,
        startsAt: new Date('2026-09-01T09:00:00Z'),
        endsAt: new Date('2026-09-01T10:30:00Z'),
        status: 'SCHEDULED',
      },
    })

    const dbB = createTenantDb(TEST_ORG_B)
    const result = await dbB.classSession.findFirst({ where: { id: sessionA.id } })

    expect(result).toBeNull()
  })

  it('[Layer 2] Tenant B cannot list Tenant A ClassSessions', async () => {
    await platformPrisma.classSession.createMany({
      data: [
        {
          organizationId: TEST_ORG_A,
          classScheduleId: scheduleAId,
          startsAt: new Date('2026-09-01T09:00:00Z'),
          endsAt: new Date('2026-09-01T10:30:00Z'),
          status: 'SCHEDULED',
        },
        {
          organizationId: TEST_ORG_A,
          classScheduleId: scheduleAId,
          startsAt: new Date('2026-09-03T09:00:00Z'),
          endsAt: new Date('2026-09-03T10:30:00Z'),
          status: 'SCHEDULED',
        },
      ],
    })

    const dbB = createTenantDb(TEST_ORG_B)
    const results = await dbB.classSession.findMany({})

    expect(results).toHaveLength(0)
  })

  it('[Layer 2] soft-deleted ClassSession: invisible via tenant client, visible via raw prisma', async () => {
    const dbA = createTenantDb(TEST_ORG_A)
    const session = await platformPrisma.classSession.create({
      data: {
        organizationId: TEST_ORG_A,
        classScheduleId: scheduleAId,
        startsAt: new Date('2026-09-05T09:00:00Z'),
        endsAt: new Date('2026-09-05T10:30:00Z'),
        status: 'SCHEDULED',
      },
    })

    await platformPrisma.classSession.update({
      where: { id: session.id },
      data: { deletedAt: new Date(), deletedBy: 'user_a' },
    })

    const notVisible = await dbA.classSession.findFirst({ where: { id: session.id } })
    expect(notVisible).toBeNull()

    const rawRecord = await platformPrisma.classSession.findUnique({ where: { id: session.id } })
    expect(rawRecord?.id).toBe(session.id)
    expect(rawRecord?.deletedAt).toBeInstanceOf(Date)
  })
})
