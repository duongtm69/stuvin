/**
 * tests/attendance.tenant-isolation.test.ts
 *
 * MANDATORY test — blocks CI merge if fails.
 * Layer 1: unit-level isolation (no DB needed)
 * Layer 2: integration with real DB (DATABASE_URL required)
 *
 * Đảm bảo Tenant B không thể đọc/ghi AttendanceRecord của Tenant A.
 * Đây là guardrail cốt lõi nhất của toàn dự án.
 */

import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import { AttendanceRepository } from '../src/attendance.repository.ts'
import type { TenantContext } from '../src/attendance.types.ts'

// ================================================================
// LAYER 1: Unit-level isolation contract (runs without DB)
// ================================================================

const TENANT_A: TenantContext = {
  organizationId: 'org_tenant_a',
  userId: 'user_a',
  role: 'ADMIN',
  permissions: ['attendance.read', 'attendance.write', 'attendance.lock'],
}

const TENANT_B: TenantContext = {
  organizationId: 'org_tenant_b',
  userId: 'user_b',
  role: 'ADMIN',
  permissions: ['attendance.read', 'attendance.write', 'attendance.lock'],
}

const mockRecord = {
  id: 'record_1',
  organizationId: 'org_tenant_a',
  classSessionId: 'session_1',
  customerProfileId: 'cust_prof_1',
  status: 'PRESENT',
  note: null,
  recordedBy: 'user_a',
  lastModifiedBy: null,
  lockedAt: null,
  lockedBy: null,
  deletedAt: null,
  deletedBy: null,
  createdAt: new Date(),
  updatedAt: new Date(),
}

const mockPrisma = {
  attendanceRecord: {
    findFirst: vi.fn().mockResolvedValue(null),
    findMany: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockResolvedValue(mockRecord),
    update: vi.fn().mockResolvedValue({ ...mockRecord, status: 'ABSENT' }),
    updateMany: vi.fn().mockResolvedValue({ count: 0 }),
  },
}

describe('AttendanceRecord — Tenant Isolation Contract (Layer 1: Unit)', () => {
  let repoA: AttendanceRepository
  let repoB: AttendanceRepository

  beforeEach(() => {
    vi.clearAllMocks()
    repoA = new AttendanceRepository(mockPrisma as any)
    repoB = new AttendanceRepository(mockPrisma as any)
  })

  it('findById: passes organizationId from context', async () => {
    await repoA.findById(TENANT_A, 'record_1')

    expect(mockPrisma.attendanceRecord.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_A.organizationId }),
      }),
    )
    expect(mockPrisma.attendanceRecord.findFirst).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_B.organizationId }),
      }),
    )
  })

  it('findById: Tenant B uses B organizationId, not A', async () => {
    await repoB.findById(TENANT_B, 'record_1')

    const [call] = mockPrisma.attendanceRecord.findFirst.mock.calls
    expect(call![0].where.organizationId).toBe(TENANT_B.organizationId)
    expect(call![0].where.organizationId).not.toBe(TENANT_A.organizationId)
  })

  it('findExistingRecord: scoped to organizationId', async () => {
    await repoA.findExistingRecord(TENANT_A, 'session_1', 'student_1')

    expect(mockPrisma.attendanceRecord.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_A.organizationId }),
      }),
    )
  })

  it('findSessionAttendance: scoped to organizationId', async () => {
    await repoA.findSessionAttendance(TENANT_A, 'session_1')

    const [call] = mockPrisma.attendanceRecord.findMany.mock.calls
    expect(call![0].where).toMatchObject({ organizationId: TENANT_A.organizationId })
    expect(call![0].where.organizationId).not.toBe(TENANT_B.organizationId)
  })

  it('createRecord: organizationId comes from context, NOT from input', async () => {
    await repoA.createRecord(TENANT_A, {
      classSessionId: 'session_1',
      customerProfileId: 'cust_prof_1',
      status: 'PRESENT',
      recordedBy: 'user_a',
    })

    expect(mockPrisma.attendanceRecord.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ organizationId: TENANT_A.organizationId }),
      }),
    )
    const [call] = mockPrisma.attendanceRecord.create.mock.calls
    // Xác nhận organizationId đến từ context, không từ input
    expect(call![0].data.organizationId).toBe(TENANT_A.organizationId)
  })

  it('updateRecord: scoped — cannot update across tenants', async () => {
    await repoA.updateRecord(TENANT_A, 'record_1', { status: 'ABSENT' })

    expect(mockPrisma.attendanceRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'record_1',
          organizationId: TENANT_A.organizationId,
        }),
      }),
    )
    expect(mockPrisma.attendanceRecord.update).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_B.organizationId }),
      }),
    )
  })

  it('lockSessionRecords: scoped — only locks records within organizationId', async () => {
    const lockedAt = new Date()
    await repoA.lockSessionRecords(TENANT_A, 'session_1', lockedAt, 'payroll_system')

    expect(mockPrisma.attendanceRecord.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_A.organizationId }),
      }),
    )
    const [call] = mockPrisma.attendanceRecord.updateMany.mock.calls
    expect(call![0].where.organizationId).toBe(TENANT_A.organizationId)
  })

  it('softDelete: scoped to organizationId with deletedAt/deletedBy', async () => {
    await repoA.softDelete(TENANT_A, 'record_1')

    expect(mockPrisma.attendanceRecord.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'record_1',
          organizationId: TENANT_A.organizationId,
        }),
        data: expect.objectContaining({
          deletedAt: expect.any(Date),
          deletedBy: TENANT_A.userId,
        }),
      }),
    )
  })
})

import { platformPrisma, createTenantDb } from '@stuvin/db'

// ================================================================
// LAYER 2: Integration isolation tests — real DB
// ================================================================

const TEST_ORG_A = 'test_isolation_attendance_org_a'
const TEST_ORG_B = 'test_isolation_attendance_org_b'

const isolatedDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const platform = new URL(process.env.PLATFORM_DATABASE_URL ?? '')
    return [admin, platform].every((url) =>
      ['localhost', '127.0.0.1'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    ) && admin.pathname === platform.pathname
  } catch {
    return false
  }
})()

describe.skipIf(!isolatedDatabase)('AttendanceRecord — Tenant Isolation Integration (Layer 2: real DB)', () => {
  let sessionAId: string

  beforeEach(async () => {

    // Cleanup
    await platformPrisma.attendanceRecord.deleteMany({
      where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } },
    })
    await platformPrisma.classSession.deleteMany({
      where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } },
    })
    await platformPrisma.classSchedule.deleteMany({
      where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } },
    })
    await platformPrisma.customerProfile.deleteMany({
      where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } },
    })

    await platformPrisma.organization.createMany({
      data: [
        { id: TEST_ORG_A, slug: TEST_ORG_A, name: 'Attendance Tenant A' },
        { id: TEST_ORG_B, slug: TEST_ORG_B, name: 'Attendance Tenant B' },
      ],
      skipDuplicates: true,
    })

    // Seed: CustomerProfiles
    await platformPrisma.customerProfile.createMany({
      data: [
        { id: 'cust_prof_a', organizationId: TEST_ORG_A, fullName: 'Customer A' },
        { id: 'cust_prof_1', organizationId: TEST_ORG_A, fullName: 'Customer 1' },
        { id: 'cust_prof_2', organizationId: TEST_ORG_A, fullName: 'Customer 2' },
        { id: 'cust_prof_soft_delete', organizationId: TEST_ORG_A, fullName: 'Customer Soft Delete' },
        { id: 'cust_prof_tenant_b', organizationId: TEST_ORG_B, fullName: 'Customer B' },
      ],
    })

    // Seed: ClassSchedule + ClassSession để AttendanceRecord có thể reference
    const schedule = await platformPrisma.classSchedule.create({
      data: {
        organizationId: TEST_ORG_A,
        name: 'Attendance Layer2 Test',
        startAt: new Date(),
        endAt: new Date(Date.now() + 3600000),
        status: 'SCHEDULED',
      },
    })

    const session = await platformPrisma.classSession.create({
      data: {
        organizationId: TEST_ORG_A,
        classScheduleId: schedule.id,
        startsAt: new Date('2026-09-01T09:00:00Z'),
        endsAt: new Date('2026-09-01T10:30:00Z'),
        status: 'ONGOING',
      },
    })
    sessionAId = session.id
  })

  afterAll(async () => {
    await platformPrisma.attendanceRecord.deleteMany({ where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } } })
    await platformPrisma.classSession.deleteMany({ where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } } })
    await platformPrisma.classSchedule.deleteMany({ where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } } })
    await platformPrisma.customerProfile.deleteMany({ where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } } })
    await platformPrisma.organization.deleteMany({ where: { id: { in: [TEST_ORG_A, TEST_ORG_B] } } })
  })

  it('[Layer 2] Tenant B cannot read AttendanceRecord of Tenant A', async () => {
    const recordA = await platformPrisma.attendanceRecord.create({
      data: {
        organizationId: TEST_ORG_A,
        classSessionId: sessionAId,
        customerProfileId: 'cust_prof_a',
        status: 'PRESENT',
        recordedBy: 'user_a',
      },
    })

    const dbB = createTenantDb(TEST_ORG_B)
    const result = await dbB.attendanceRecord.findFirst({ where: { id: recordA.id } })

    expect(result).toBeNull()
  })

  it('[Layer 2] Tenant B cannot list Tenant A AttendanceRecords', async () => {
    await platformPrisma.attendanceRecord.createMany({
      data: [
        { organizationId: TEST_ORG_A, classSessionId: sessionAId, customerProfileId: 'cust_prof_1', status: 'PRESENT', recordedBy: 'user_a' },
        { organizationId: TEST_ORG_A, classSessionId: sessionAId, customerProfileId: 'cust_prof_2', status: 'ABSENT', recordedBy: 'user_a' },
      ],
    })

    const dbB = createTenantDb(TEST_ORG_B)
    const results = await dbB.attendanceRecord.findMany({})

    expect(results).toHaveLength(0)
  })

  it('[Layer 2] soft-deleted record: invisible via tenant client, visible via raw prisma', async () => {
    const dbA = createTenantDb(TEST_ORG_A)
    const record = await platformPrisma.attendanceRecord.create({
      data: {
        organizationId: TEST_ORG_A,
        classSessionId: sessionAId,
        customerProfileId: 'cust_prof_soft_delete',
        status: 'PENDING',
        recordedBy: 'user_a',
      },
    })

    await platformPrisma.attendanceRecord.update({
      where: { id: record.id },
      data: { deletedAt: new Date(), deletedBy: 'user_a' },
    })

    const notVisible = await dbA.attendanceRecord.findFirst({ where: { id: record.id } })
    expect(notVisible).toBeNull()

    const rawRecord = await platformPrisma.attendanceRecord.findUnique({ where: { id: record.id } })
    expect(rawRecord?.deletedAt).not.toBeNull()
  })

  it('[Layer 2] Tenant A client with explicit caller organizationId=Tenant B + deletedAt filter: ZERO cross-tenant access', async () => {
    // Create soft-deleted record in Tenant B
    const recordB = await platformPrisma.attendanceRecord.create({
      data: {
        organizationId: TEST_ORG_B,
        classSessionId: sessionAId,
        customerProfileId: 'cust_prof_tenant_b',
        status: 'PRESENT',
        recordedBy: 'user_b',
        deletedAt: new Date(),
        deletedBy: 'user_b',
      },
    })

    const dbA = createTenantDb(TEST_ORG_A)

    // Caller attempts forged query attempting to read Tenant B soft-deleted record using Tenant A client
    const forgedAttempt = await dbA.attendanceRecord.findFirst({
      where: {
        id: recordB.id,
        // @ts-expecting forged input attempt
        organizationId: TEST_ORG_B,
        deletedAt: { not: new Date('1970-01-01T00:00:00.000Z') },
      } as any,
    })

    expect(forgedAttempt).toBeNull()
  })
})
