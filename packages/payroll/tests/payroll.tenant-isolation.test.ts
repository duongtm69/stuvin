/**
 * tests/payroll.tenant-isolation.test.ts
 *
 * Tenant isolation tests cho SessionRepository (cross-domain DB §14).
 *
 * Dù chỉ là read-only, cross-domain DB query vẫn phải luôn filter theo organizationId.
 * Test này xác nhận SessionRepository không thể đọc chéo tenant — kể cả khi query
 * trực tiếp vào classSession table (không qua class/ service).
 *
 * NOTE: Đây là Layer 1 (unit) — mock Prisma client để verify query WHERE clause.
 * Layer 2 (real DB) yêu cầu DATABASE_URL và chạy riêng trong CI có DB.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { SessionRepository } from '../src/payroll.repository'
import type { TenantContext } from '../src/payroll.types'

// ================================================================
// Helpers
// ================================================================

const ORG_A: TenantContext = {
  organizationId: 'org_A',
  userId: 'user_A',
  permissions: ['payroll.process'],
}

const ORG_B: TenantContext = {
  organizationId: 'org_B',
  userId: 'user_B',
  permissions: ['payroll.process'],
}

const periodStart = new Date('2026-08-01T00:00:00Z')
const periodEnd   = new Date('2026-08-31T23:59:59Z')

// ================================================================
// SessionRepository — tenant isolation
// ================================================================

describe('SessionRepository — tenant isolation (cross-domain DB §14)', () => {
  let mockDb: {
    classSession: { findMany: ReturnType<typeof vi.fn> }
    classSchedule: { findMany: ReturnType<typeof vi.fn> }
  }
  let repo: SessionRepository

  beforeEach(() => {
    mockDb = {
      classSession: { findMany: vi.fn().mockResolvedValue([]) },
      classSchedule: { findMany: vi.fn().mockResolvedValue([]) },
    }
    repo = new SessionRepository(mockDb as any)
  })

  it('always includes organizationId in classSession WHERE clause', async () => {
    await repo.findCompletedInPeriod(ORG_A, periodStart, periodEnd)

    const queryArgs = mockDb.classSession.findMany.mock.calls[0]?.[0]
    expect(queryArgs?.where?.organizationId).toBe('org_A')
  })

  it('always includes organizationId in classSchedule WHERE clause (batch join)', async () => {
    // Simulate một session để trigger schedule batch load
    mockDb.classSession.findMany.mockResolvedValueOnce([
      { id: 'sess_1', startsAt: new Date(), overrideTeacherId: null, classScheduleId: 'sched_1' },
    ])
    mockDb.classSchedule.findMany.mockResolvedValueOnce([
      { id: 'sched_1', teacherId: 'teacher_A' },
    ])

    await repo.findCompletedInPeriod(ORG_A, periodStart, periodEnd)

    const scheduleArgs = mockDb.classSchedule.findMany.mock.calls[0]?.[0]
    expect(scheduleArgs?.where?.organizationId).toBe('org_A')
  })

  it('Org B cannot see Org A sessions — different organizationId produces different query', async () => {
    // Org A
    await repo.findCompletedInPeriod(ORG_A, periodStart, periodEnd)
    const orgAQuery = mockDb.classSession.findMany.mock.calls[0]?.[0]

    mockDb.classSession.findMany.mockClear()

    // Org B
    await repo.findCompletedInPeriod(ORG_B, periodStart, periodEnd)
    const orgBQuery = mockDb.classSession.findMany.mock.calls[0]?.[0]

    expect(orgAQuery?.where?.organizationId).toBe('org_A')
    expect(orgBQuery?.where?.organizationId).toBe('org_B')
    // Hai queries không thể trả về kết quả của nhau
    expect(orgAQuery?.where?.organizationId).not.toBe(orgBQuery?.where?.organizationId)
  })

  it('always filters status = COMPLETED — no other status leaks through', async () => {
    await repo.findCompletedInPeriod(ORG_A, periodStart, periodEnd)

    const queryArgs = mockDb.classSession.findMany.mock.calls[0]?.[0]
    expect(queryArgs?.where?.status).toBe('COMPLETED')
    // CANCELLED, SCHEDULED, ONGOING không lọt qua
    expect(queryArgs?.where?.status).not.toBe('CANCELLED')
    expect(queryArgs?.where?.status).not.toBe('SCHEDULED')
  })

  it('returns empty list when no sessions — does NOT leak other org data', async () => {
    mockDb.classSession.findMany.mockResolvedValue([])

    const result = await repo.findCompletedInPeriod(ORG_A, periodStart, periodEnd)

    expect(result).toEqual([])
    // classSchedule.findMany không được gọi (không có scheduleId để load)
    expect(mockDb.classSchedule.findMany).not.toHaveBeenCalled()
  })

  it('resolves overrideTeacherId correctly from session data', async () => {
    mockDb.classSession.findMany.mockResolvedValueOnce([
      {
        id: 'sess_sub',
        startsAt: new Date('2026-08-15T09:00:00Z'),
        overrideInstructorProfileId: 'teacher_B',
        classScheduleId: 'sched_1',
      },
    ])
    mockDb.classSchedule.findMany.mockResolvedValueOnce([
      { id: 'sched_1', instructorProfileId: 'teacher_A' },
    ])

    const sessions = await repo.findCompletedInPeriod(ORG_A, periodStart, periodEnd)

    expect(sessions).toHaveLength(1)
    expect(sessions[0]).toMatchObject({
      id: 'sess_sub',
      overrideTeacherId: 'teacher_B',  // sub teacher preserved
      scheduleTeacherId: 'teacher_A',  // original teacher preserved
    })
  })
})

// ================================================================
// Layer 2 placeholder — real DB test (requires DATABASE_URL)
// ================================================================

// ================================================================
// Layer 2: Integration isolation tests (real DB)
//
// Pattern giống student/, teacher/, attendance/ — dùng describeIfDb.
// Requires DATABASE_URL — set in CI via postgres service container,
// và locally via: DATABASE_URL="postgresql://..." pnpm --filter @stuvin/payroll test
//
// Test xác nhận: SessionRepository (cross-domain DB §14) thực sự filter
// theo organizationId ở DB level, không chỉ ở contract level.
// ================================================================

const TEST_ORG_A = 'test_payroll_isolation_org_a'
const TEST_ORG_B = 'test_payroll_isolation_org_b'

const describeIfDb = process.env.DATABASE_URL
  ? describe
  : describe.skip

describeIfDb('SessionRepository — Tenant Isolation Layer 2 (real DB)', () => {
  let createTenantDb: typeof import('@stuvin/db').createTenantDb
  let prisma: import('@stuvin/db').PrismaClient

  const TEST_TEACHER_ID = 'test_teacher_payroll_isolation'
  let scheduleIdA: string

  beforeEach(async () => {
    const db = await import('@stuvin/db')
    createTenantDb = db.createTenantDb
    prisma = db.platformPrisma

    // Clean up any leftover test data
    await prisma.classSession.deleteMany({
      where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } },
    })
    await prisma.classSchedule.deleteMany({
      where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } },
    })
    await prisma.instructorProfile.deleteMany({
      where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } },
    })

    await prisma.instructorProfile.create({
      data: {
        id: TEST_TEACHER_ID,
        organizationId: TEST_ORG_A,
        fullName: 'Test Instructor Isolation',
      },
    })

    // Tạo ClassSchedule cho Org A
    const schedule = await prisma.classSchedule.create({
      data: {
        organizationId: TEST_ORG_A,
        instructorProfileId: TEST_TEACHER_ID,
        name: 'Layer2 Schedule A',
        status: 'SCHEDULED',
        startAt: new Date('2026-08-01'),
        endAt: new Date('2026-08-31'),
      },
    })
    scheduleIdA = schedule.id

    // Tạo ClassSession COMPLETED cho Org A
    await prisma.classSession.create({
      data: {
        organizationId: TEST_ORG_A,
        classScheduleId: scheduleIdA,
        status: 'COMPLETED',
        startsAt: new Date('2026-08-10T09:00:00Z'),
        endsAt: new Date('2026-08-10T10:00:00Z'),
        overrideInstructorProfileId: null,
        overrideNote: null,
      },
    })
  })

  afterEach(async () => {
    await prisma.classSession.deleteMany({
      where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } },
    })
    await prisma.classSchedule.deleteMany({
      where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } },
    })
  })

  it('[Layer 2] Org B cannot read Org A completed sessions', async () => {
    // Org B context không được thấy session của Org A
    const dbB = createTenantDb(TEST_ORG_B, prisma)
    const repoB = new SessionRepository(dbB)

    const sessions = await repoB.findCompletedInPeriod(
      ORG_B,
      new Date('2026-08-01T00:00:00Z'),
      new Date('2026-08-31T23:59:59Z'),
    )

    expect(sessions).toHaveLength(0)  // Org B không thấy session của Org A
  })

  it('[Layer 2] Org A can read its own completed sessions', async () => {
    const dbA = createTenantDb(TEST_ORG_A, prisma)
    const repoA = new SessionRepository(dbA)

    const sessions = await repoA.findCompletedInPeriod(
      ORG_A,
      new Date('2026-08-01T00:00:00Z'),
      new Date('2026-08-31T23:59:59Z'),
    )

    expect(sessions).toHaveLength(1)
    expect(sessions[0]).toMatchObject({
      scheduleInstructorProfileId: TEST_TEACHER_ID,
    })
  })

  it('[Layer 2] CANCELLED sessions are NOT returned (only COMPLETED)', async () => {
    // Thêm CANCELLED session cho Org A
    await prisma.classSession.create({
      data: {
        organizationId: TEST_ORG_A,
        classScheduleId: scheduleIdA,
        status: 'CANCELLED',
        startsAt: new Date('2026-08-15T09:00:00Z'),
        endsAt: new Date('2026-08-15T10:00:00Z'),
        overrideInstructorProfileId: null,
        overrideNote: null,
      },
    })

    const dbA = createTenantDb(TEST_ORG_A, prisma)
    const repoA = new SessionRepository(dbA)

    const sessions = await repoA.findCompletedInPeriod(
      ORG_A,
      new Date('2026-08-01T00:00:00Z'),
      new Date('2026-08-31T23:59:59Z'),
    )

    // Chỉ COMPLETED session được trả về — CANCELLED bị lọc
    expect(sessions).toHaveLength(1)
    expect(sessions.every(s => s.id !== undefined)).toBe(true)
  })
})
