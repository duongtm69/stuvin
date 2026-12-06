/**
 * tests/student.tenant-isolation.test.ts
 *
 * MANDATORY test for every domain — blocks CI merge if fails.
 *
 * Tổ chức thành 2 lớp:
 *
 * LAYER 1 — Unit-level isolation contract tests (chạy ngay, không cần DB)
 *   Kiểm tra: repository có luôn truyền organizationId vào mọi query không?
 *   Mock the DB client → verify queries always include organizationId filter.
 *   Đây là contract test: nếu repository "quên" truyền filter thì test này đỏ.
 *
 * LAYER 2 — Integration isolation tests (TODO Phase 1 — cần Prisma Extension thật)
 *   Khi Prisma Client Extension được implement (packages/db/src/tenant-client.ts),
 *   uncomment và chạy các test này với real DB để xác nhận extension hoạt động đúng.
 *   Test này chứng minh extension block được query chéo tenant ở tầng DB thật.
 *
 * Tiêu chí Giai đoạn 0: Layer 1 phải pass.
 * Tiêu chí Giai đoạn 1 (section 1.2): Layer 2 phải pass trước khi merge.
 */

import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest'
import { StudentRepository } from '../src/student.repository.ts'
import type { TenantContext } from '../src/student.types.ts'

// ================================================================
// LAYER 1: Unit-level isolation contract (runs without DB)
//
// Strategy: mock the db client → assert that organizationId
// is always included in every call to the underlying Prisma methods.
// If a developer removes the organizationId filter from the repo,
// these tests fail immediately, even without a real database.
// ================================================================

const TENANT_A: TenantContext = {
  organizationId: 'org_tenant_a',
  userId: 'user_a',
  role: 'ADMIN',
  permissions: ['student.read', 'student.write', 'student.delete'],
}

const TENANT_B: TenantContext = {
  organizationId: 'org_tenant_b',
  userId: 'user_b',
  role: 'ADMIN',
  permissions: ['student.read', 'student.write', 'student.delete'],
}

// Mock Prisma client
const mockPrisma = {
  customerProfile: {
    findFirst: vi.fn().mockResolvedValue(null),
    findMany: vi.fn().mockResolvedValue([]),
    count: vi.fn().mockResolvedValue(0),
    create: vi.fn().mockResolvedValue({ id: 'c1', organizationId: 'org_tenant_a', fullName: 'Test' }),
    update: vi.fn().mockResolvedValue({ id: 'c1', organizationId: 'org_tenant_a', deletedAt: new Date(), deletedBy: 'user_a' }),
  },
  enrollment: {
    count: vi.fn().mockResolvedValue(0),
  },
  $transaction: vi.fn().mockImplementation(async (cb) => {
    return cb(mockPrisma)
  }),
}

describe('Student — Tenant Isolation Contract (Layer 1: Unit)', () => {
  let repoA: StudentRepository
  let repoB: StudentRepository

  beforeEach(() => {
    vi.clearAllMocks()
    repoA = new StudentRepository(mockPrisma as any)
    repoB = new StudentRepository(mockPrisma as any)
  })

  it('findById: always passes organizationId in where clause', async () => {
    await repoA.findById(TENANT_A, 'student_1')

    expect(mockPrisma.customerProfile.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          organizationId: TENANT_A.organizationId,
        }),
      }),
    )
    // Verify it uses A's ID, not B's
    expect(mockPrisma.customerProfile.findFirst).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_B.organizationId }),
      }),
    )
  })

  it('findMany: always passes organizationId in where clause', async () => {
    await repoA.findMany(TENANT_A, { page: 1, pageSize: 20 })

    const [findCall] = mockPrisma.customerProfile.findMany.mock.calls
    expect(findCall).toBeDefined()
     
    expect(findCall![0].where).toMatchObject({ organizationId: TENANT_A.organizationId })
  })

  it('findMany with Tenant B context uses B organizationId, not A', async () => {
    await repoB.findMany(TENANT_B, { page: 1, pageSize: 20 })

    const [findCall] = mockPrisma.customerProfile.findMany.mock.calls
    expect(findCall).toBeDefined()
     
    expect(findCall![0].where.organizationId).toBe(TENANT_B.organizationId)
     
    expect(findCall![0].where.organizationId).not.toBe(TENANT_A.organizationId)
  })

  it('create: always sets organizationId from context, not from input', async () => {
    await repoA.create(TENANT_A, { fullName: 'Nguyen Van A' })

    expect(mockPrisma.customerProfile.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          organizationId: TENANT_A.organizationId,
        }),
      }),
    )
  })

  it('softDelete: always scopes to organizationId — cannot delete across tenants', async () => {
    await repoA.softDelete(TENANT_A, 'student_1')

    expect(mockPrisma.customerProfile.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          id: 'student_1',
          organizationId: TENANT_A.organizationId, // must scope to A only
        }),
        data: expect.objectContaining({
          deletedAt: expect.any(Date),
          deletedBy: TENANT_A.userId,
        }),
      }),
    )
    // Critical: delete call must NOT use Tenant B's organizationId
    expect(mockPrisma.customerProfile.update).not.toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_B.organizationId }),
      }),
    )
  })

  it('countByOrganization: scoped to specific tenant', async () => {
    await repoA.countByOrganization(TENANT_A)

    expect(mockPrisma.customerProfile.count).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ organizationId: TENANT_A.organizationId }),
      }),
    )
  })
})

// ================================================================
// LAYER 2: Integration isolation tests — Phase 1 (section 1.2)
//
// Hits real Postgres using Prisma Client Extension (createTenantDb).
// Requires DATABASE_URL env var — set in CI via postgres service container,
// and locally via apps/web/.env.local or DATABASE_URL= prefix.
//
// These tests confirm that the Prisma Extension ACTUALLY blocks cross-tenant
// queries at the DB level — not just at the repository contract level.
// ================================================================

import { createTenantDb, platformPrisma } from '@stuvin/db'

const TEST_ORG_A = `test_isolation_org_a_${process.pid}`
const TEST_ORG_B = `test_isolation_org_b_${process.pid}`

const isolatedDatabase = (() => {
  try {
    const platform = new URL(process.env.PLATFORM_DATABASE_URL ?? '')
    const app = new URL(process.env.APP_DATABASE_URL ?? '')
    const admin = new URL(process.env.DATABASE_URL ?? '')
    return [platform, app, admin].every((url) =>
      ['localhost', '127.0.0.1'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    )
      && platform.pathname === app.pathname
      && platform.pathname === admin.pathname
      && decodeURIComponent(platform.username) === 'stuvin_platform_admin'
      && decodeURIComponent(app.username) === 'stuvin_app'
      && decodeURIComponent(admin.username) === 'stuvin'
  } catch {
    return false
  }
})()

describe.skipIf(!isolatedDatabase)('Student — Tenant Isolation Integration (Layer 2: real DB)', () => {
  beforeAll(async () => {
    await platformPrisma.organization.createMany({
      data: [
        { id: TEST_ORG_A, slug: TEST_ORG_A, name: 'Student Isolation A' },
        { id: TEST_ORG_B, slug: TEST_ORG_B, name: 'Student Isolation B' },
      ],
    })
  })

  beforeEach(async () => {
    // Clean up any leftover test data from previous runs
    await platformPrisma.customerProfile.deleteMany({
      where: {
        organizationId: { in: [TEST_ORG_A, TEST_ORG_B] },
      },
    })
  })

  afterAll(async () => {
    await platformPrisma.customerProfile.deleteMany({
      where: { organizationId: { in: [TEST_ORG_A, TEST_ORG_B] } },
    })
    await platformPrisma.organization.deleteMany({
      where: { id: { in: [TEST_ORG_A, TEST_ORG_B] } },
    })
  })

  it(
    '[Layer 2] should NOT return Tenant A data when queried from Tenant B context',
    async () => {
      // Arrange: create customer in Tenant A using platformPrisma (bypassing extension)
      const customerA = await platformPrisma.customerProfile.create({
        data: {
          organizationId: TEST_ORG_A,
          fullName: 'Layer2 Customer A',
          status: 'ACTIVE',
        },
      })

      // Act: query with Tenant B scoped client — extension auto-injects organizationId: TEST_ORG_B
      const dbB = createTenantDb(TEST_ORG_B)
      const result = await dbB.customerProfile.findFirst({
        where: { id: customerA.id }, // tries to find Tenant A's customer ID via Tenant B client
      })

      // Assert: extension blocks cross-tenant query → returns null
      expect(result).toBeNull()
    },
  )

  it(
    '[Layer 2] should NOT list Tenant A students when listing from Tenant B context',
    async () => {
      // Arrange: create 2 customers in Tenant A
      await platformPrisma.customerProfile.createMany({
        data: [
          { organizationId: TEST_ORG_A, fullName: 'Student A1', status: 'ACTIVE' },
          { organizationId: TEST_ORG_A, fullName: 'Student A2', status: 'ACTIVE' },
        ],
      })

      // Act: list from Tenant B context
      const dbB = createTenantDb(TEST_ORG_B)
      const results = await dbB.customerProfile.findMany({})

      // Assert: Tenant B sees 0 students from Tenant A
      expect(results).toHaveLength(0)
    },
  )

  it(
    '[Layer 2] should NOT soft-delete Tenant A student from Tenant B context',
    async () => {
      // Arrange: create customer in Tenant A
      const customerA = await platformPrisma.customerProfile.create({
        data: {
          organizationId: TEST_ORG_A,
          fullName: 'Protected Student',
          status: 'ACTIVE',
        },
      })

      // Act: Tenant B tries to soft-delete (update adds orgB filter → no match)
      const dbB = createTenantDb(TEST_ORG_B)
      await dbB.customerProfile.updateMany({
        where: { id: customerA.id },
        data: { deletedAt: new Date(), deletedBy: 'attacker' },
      })

      // Assert: Tenant A's customer is untouched
      const original = await platformPrisma.customerProfile.findUnique({ where: { id: customerA.id } })
      expect(original).not.toBeNull()
      expect(original?.deletedAt).toBeNull()
    },
  )

  it(
    '[Layer 2] soft-deleted records: invisible in normal queries, visible via raw prisma',
    async () => {
      // Arrange: create and soft-delete via Tenant A client
      const dbA = createTenantDb(TEST_ORG_A)
      const customer = await platformPrisma.customerProfile.create({
        data: {
          organizationId: TEST_ORG_A,
          fullName: 'Soon To Be Deleted',
          status: 'ACTIVE',
        },
      })

      // Soft delete using platformPrisma (extension blocks delete(), so use update directly)
      await platformPrisma.customerProfile.update({
        where: { id: customer.id },
        data: { deletedAt: new Date(), deletedBy: 'user_a' },
      })

      // Act 1: Normal query via tenant client — extension adds deletedAt: null filter
      const notVisible = await dbA.customerProfile.findFirst({ where: { id: customer.id } })
      expect(notVisible).toBeNull()

      // Act 2: Count via tenant client — should exclude soft-deleted
      const count = await dbA.customerProfile.count({})
      expect(count).toBe(0)

      // Act 3: Verify via platformPrisma the record still exists with deletedAt set
      const rawRecord = await platformPrisma.customerProfile.findUnique({ where: { id: customer.id } })
      expect(rawRecord).not.toBeNull()
      expect(rawRecord?.deletedAt).not.toBeNull()
      expect(rawRecord?.deletedBy).toBe('user_a')
    },
  )
})
