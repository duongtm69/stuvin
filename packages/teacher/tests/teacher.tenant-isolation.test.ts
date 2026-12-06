/**
 * tests/teacher.tenant-isolation.test.ts
 *
 * MANDATORY test for the Teacher domain shim — blocks CI merge if fails.
 *
 * LAYER 1 — Unit-level isolation contract tests (không cần DB)
 *   Kiểm tra: repository có luôn truyền organizationId vào mọi query không?
 *
 * LAYER 2 — Integration isolation tests (cần DATABASE_URL + Prisma Extension thật)
 *   Xác nhận Prisma Extension block được cross-tenant queries ở tầng DB thật.
 */

import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import type { TenantPrismaClient } from '@stuvin/db'
import { TeacherRepository } from '../src/teacher.repository.ts'
import type { TenantContext } from '../src/teacher.types.ts'

// ================================================================
// LAYER 1: Unit-level isolation contract (runs without DB)
// ================================================================

const TENANT_A: TenantContext = {
  organizationId: 'org_tenant_a',
  userId: 'user_a',
  role: 'ADMIN',
  permissions: ['teacher.read', 'teacher.write', 'teacher.delete'],
}

const TENANT_B: TenantContext = {
  organizationId: 'org_tenant_b',
  userId: 'user_b',
  role: 'ADMIN',
  permissions: ['teacher.read', 'teacher.write', 'teacher.delete'],
}

const mockPrisma = {
  staffProfile: {
    create: vi.fn().mockResolvedValue({
      id: 'staff_1',
      organizationId: 'org_tenant_a',
      fullName: 'Test Teacher',
      status: 'ACTIVE',
    }),
    update: vi.fn().mockResolvedValue({
      id: 'staff_1',
      organizationId: 'org_tenant_a',
    }),
  },
  instructorProfile: {
    findFirst: vi.fn().mockResolvedValue(null),
    findMany: vi.fn().mockResolvedValue([]),
    count: vi.fn().mockResolvedValue(0),
    create: vi.fn().mockResolvedValue({
      id: 't1',
      organizationId: 'org_tenant_a',
      staffProfileId: 'staff_1',
      fullName: 'Test Teacher',
      status: 'ACTIVE',
      staffProfile: {
        id: 'staff_1',
        fullName: 'Test Teacher',
        phone: null,
        email: null,
      },
    }),
    update: vi.fn().mockResolvedValue({
      id: 't1',
      organizationId: 'org_tenant_a',
      deletedAt: new Date(),
      deletedBy: 'user_a',
    }),
  },
}

describe('Teacher — Tenant Isolation Contract (Layer 1: Unit)', () => {
  let repoA: TeacherRepository
  let repoB: TeacherRepository

  beforeEach(() => {
    vi.clearAllMocks()
    repoA = new TeacherRepository(mockPrisma as any)
    repoB = new TeacherRepository(mockPrisma as any)
  })

  it('findById: always passes organizationId in where clause', async () => {
    await repoA.findById(TENANT_A, 'teacher_1')

    expect(mockPrisma.instructorProfile.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId: TENANT_A.organizationId,
        }),
      }),
    )
    expect(mockPrisma.instructorProfile.findFirst).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_B.organizationId }),
      }),
    )
  })

  it('findMany: always passes organizationId in where clause', async () => {
    await repoA.findMany(TENANT_A, { page: 1, pageSize: 20 })

    const [findCall] = mockPrisma.instructorProfile.findMany.mock.calls
    expect(findCall).toBeDefined()
    expect(findCall![0].where).toMatchObject({ organizationId: TENANT_A.organizationId })
  })

  it('findMany with Tenant B context uses B organizationId, not A', async () => {
    await repoB.findMany(TENANT_B, { page: 1, pageSize: 20 })

    const [findCall] = mockPrisma.instructorProfile.findMany.mock.calls
    expect(findCall).toBeDefined()
    expect(findCall![0].where.organizationId).toBe(TENANT_B.organizationId)
    expect(findCall![0].where.organizationId).not.toBe(TENANT_A.organizationId)
  })

  it('create: always sets organizationId from context', async () => {
    await repoA.create(TENANT_A, { fullName: 'Nguyen Van Giao Vien', specialties: [] })

    expect(mockPrisma.instructorProfile.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: TENANT_A.organizationId,
        }),
      }),
    )
  })

  it('softDelete: always scopes to organizationId — cannot delete across tenants', async () => {
    mockPrisma.instructorProfile.findFirst.mockResolvedValueOnce({
      id: 'teacher_1',
      organizationId: TENANT_A.organizationId,
    } as any)

    await repoA.softDelete(TENANT_A, 'teacher_1')

    expect(mockPrisma.instructorProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'teacher_1',
        }),
        data: expect.objectContaining({
          deletedAt: expect.any(Date),
          deletedBy: TENANT_A.userId,
        }),
      }),
    )
  })

  it('countByOrganization: scoped to specific tenant', async () => {
    await repoA.countByOrganization(TENANT_A)

    expect(mockPrisma.instructorProfile.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_A.organizationId }),
      }),
    )
  })
})

// ================================================================
// LAYER 2: Integration isolation tests — real DB (DATABASE_URL required)
// ================================================================

const suffix = randomUUID()
const TEST_ORG_A = `test_isolation_teacher_org_a_${suffix}`
const TEST_ORG_B = `test_isolation_teacher_org_b_${suffix}`

const describeIfDb = process.env.DATABASE_URL ? describe : describe.skip

describeIfDb('Teacher — Tenant Isolation Integration (Layer 2: real DB)', () => {
  let createTenantDb: typeof import('@stuvin/db').createTenantDb
  let prisma: import('@stuvin/db').PrismaClient

  async function inTenant<T>(organizationId: string, fn: (tx: Pick<TenantPrismaClient, 'instructorProfile'>) => Promise<T>) {
    const db = createTenantDb(organizationId)
    return db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${organizationId}, true)`
      return fn(tx)
    })
  }

  afterAll(async () => {
    if (!prisma) return
    await prisma.instructorProfile.deleteMany({ where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } } })
    await prisma.staffProfile.deleteMany({ where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } } })
    await prisma.organization.deleteMany({ where: { id: { in: [TEST_ORG_A, TEST_ORG_B] } } })
  })

  beforeEach(async () => {
    const db = await import('@stuvin/db')
    createTenantDb = db.createTenantDb
    prisma = db.platformPrisma
    await prisma.organization.createMany({
      data: [TEST_ORG_A, TEST_ORG_B].map((id) => ({ id, name: 'Teacher isolation studio', slug: id })),
      skipDuplicates: true,
    })

    // Clean up test data from previous runs
    await prisma.instructorProfile.deleteMany({
      where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } },
    })
    await prisma.staffProfile.deleteMany({
      where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } },
    })
  })

  it('[Layer 2] should NOT return Tenant A teacher when queried from Tenant B context', async () => {
    const teacherA = await prisma.instructorProfile.create({
      data: {
        organizationId: TEST_ORG_A,
        fullName: 'Layer2 Teacher A',
        specialties: [],
        status: 'ACTIVE',
      },
    })

    const result = await inTenant(TEST_ORG_B, (dbB) => dbB.instructorProfile.findFirst({
      where: { id: teacherA.id },
    }))

    expect(result).toBeNull()
  })

  it('[Layer 2] should NOT list Tenant A teachers when listing from Tenant B context', async () => {
    await prisma.instructorProfile.createMany({
      data: [
        { organizationId: TEST_ORG_A, fullName: 'Teacher A1', specialties: [], status: 'ACTIVE' },
        { organizationId: TEST_ORG_A, fullName: 'Teacher A2', specialties: [], status: 'ACTIVE' },
      ],
    })

    const results = await inTenant(TEST_ORG_B, (dbB) => dbB.instructorProfile.findMany({}))

    expect(results).toHaveLength(0)
  })

  it('[Layer 2] should NOT soft-delete Tenant A teacher from Tenant B context', async () => {
    const teacherA = await prisma.instructorProfile.create({
      data: {
        organizationId: TEST_ORG_A,
        fullName: 'Protected Teacher',
        specialties: [],
        status: 'ACTIVE',
      },
    })

    await inTenant(TEST_ORG_B, (dbB) => dbB.instructorProfile.updateMany({
      where: { id: teacherA.id },
      data: { deletedAt: new Date(), deletedBy: 'attacker' },
    }))

    const original = await prisma.instructorProfile.findUnique({ where: { id: teacherA.id } })
    expect(original).not.toBeNull()
    expect(original?.deletedAt).toBeNull()
  })

  it('[Layer 2] soft-deleted teachers: invisible in normal queries, visible via raw prisma', async () => {
    const teacher = await prisma.instructorProfile.create({
      data: {
        organizationId: TEST_ORG_A,
        fullName: 'To Be Soft Deleted',
        specialties: [],
        status: 'ACTIVE',
      },
    })

    await prisma.instructorProfile.update({
      where: { id: teacher.id },
      data: { deletedAt: new Date(), deletedBy: 'user_a' },
    })

    // Tenant client với extension: invisible
    const notVisible = await inTenant(TEST_ORG_A, (dbA) => dbA.instructorProfile.findFirst({ where: { id: teacher.id } }))
    expect(notVisible).toBeNull()

    const count = await inTenant(TEST_ORG_A, (dbA) => dbA.instructorProfile.count({}))
    expect(count).toBe(0)

    // Raw prisma: vẫn tồn tại
    const rawRecord = await prisma.instructorProfile.findUnique({ where: { id: teacher.id } })
    expect(rawRecord).not.toBeNull()
    expect(rawRecord?.deletedAt).not.toBeNull()
    expect(rawRecord?.deletedBy).toBe('user_a')
  })
})
