import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { ForbiddenError } from '@stuvin/auth'

// Mock tenant context
let currentTenant: { organizationId: string; slug: string; name: string; timezone: string; currency: string; planTier: string } | null = {
  organizationId: 'org_a',
  slug: 'studio-a',
  name: 'Studio A',
  timezone: 'Asia/Ho_Chi_Minh',
  currency: 'VND',
  planTier: 'STARTER',
}

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn(async () => {
    if (!currentTenant) {
      throw new Error('Tenant context required but not found.')
    }
    return currentTenant
  }),
  getTenantContext: vi.fn(async () => currentTenant),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

// Mock Auth
let currentSession: { user: { id: string; name?: string; role?: string } } | null = {
  user: { id: 'usr_owner_a', name: 'Owner A', role: 'OWNER' },
}

let userPermissions: string[] = ['org.settings.read', 'org.settings.write', 'team.read', 'team.write']

vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(async () => currentSession),
    },
  },
  requirePermission: vi.fn(async (_userId: string, orgId: string, permKey: string) => {
    if (orgId !== 'org_a') {
      throw new ForbiddenError(permKey)
    }
    if (!userPermissions.includes(permKey)) {
      throw new ForbiddenError(permKey)
    }
  }),
  ForbiddenError: class ForbiddenError extends Error {
    constructor(perm: string) {
      super(`Permission denied: "${perm}" required`)
      this.name = 'ForbiddenError'
    }
  },
}))

// Mock Prisma DB
let mockOrg: any = null
let mockTasks: any[] = []
let mockStaffProfile: any = null
let mockStaffHours: any[] = []

vi.mock('@stuvin/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stuvin/db')>()
  const mocked = {
  prisma: {
    organization: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id === mockOrg?.id) return mockOrg
        return null
      }),
      findFirst: vi.fn(async ({ where }: any) => {
        if (where.id === mockOrg?.id && mockOrg?.deletedAt == null) return mockOrg
        return null
      }),
      update: vi.fn(async ({ where, data }: any) => {
        if (where.id === mockOrg?.id) {
          mockOrg = { ...mockOrg, ...data, settings: { ...mockOrg.settings, ...data.settings } }
          return mockOrg
        }
        return null
      }),
    },
    staffTask: {
      findMany: vi.fn(async ({ where }: any) => {
        return mockTasks.filter(t => t.organizationId === where.organizationId && t.deletedAt === null)
      }),
      findFirst: vi.fn(async ({ where }: any) => {
        return mockTasks.find(t => t.id === where.id && t.organizationId === where.organizationId && t.deletedAt === null) || null
      }),
      create: vi.fn(async ({ data }: any) => {
        const newTask = { id: `task_${Date.now()}`, ...data, createdAt: new Date(), updatedAt: new Date(), deletedAt: null }
        mockTasks.push(newTask)
        return newTask
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const task = mockTasks.find(t => t.id === where.id)
        if (!task) return null
        Object.assign(task, data)
        return task
      }),
    },
    staffProfile: {
      count: vi.fn().mockResolvedValue(1),
      findFirst: vi.fn(async ({ where }: any) => {
        if (mockStaffProfile && mockStaffProfile.userId === where.userId && mockStaffProfile.organizationId === where.organizationId && mockStaffProfile.deletedAt === null) {
          return {
            ...mockStaffProfile,
            hours: mockStaffHours.filter(h => h.staffProfileId === mockStaffProfile.id && h.deletedAt === null),
            tasks: mockTasks.filter(t => t.organizationId === where.organizationId && t.deletedAt === null),
          }
        }
        return null
      }),
      create: vi.fn(async ({ data }: any) => {
        mockStaffProfile = { id: `sp_${Date.now()}`, ...data, createdAt: new Date(), updatedAt: new Date(), deletedAt: null }
        return mockStaffProfile
      }),
    },
    staffHour: {
      findFirst: vi.fn(async ({ where }: any) => {
        return mockStaffHours.find(h => h.organizationId === where.organizationId && h.staffProfileId === where.staffProfileId && h.deletedAt === null) || null
      }),
      create: vi.fn(async ({ data }: any) => {
        const newHour = { id: `hour_${Date.now()}`, ...data, createdAt: new Date(), updatedAt: new Date(), deletedAt: null }
        mockStaffHours.unshift(newHour)
        return newHour
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const hour = mockStaffHours.find(h => h.id === where.id)
        if (!hour) return null
        Object.assign(hour, data)
        return hour
      }),
    },
    invoice: { count: vi.fn().mockResolvedValue(1) },
    auditLogBusiness: { create: vi.fn().mockResolvedValue({ id: 'audit_mock' }) },
    room: { count: vi.fn().mockResolvedValue(1) },
    customerProfile: { count: vi.fn().mockResolvedValue(1) },
    membership: { count: vi.fn().mockResolvedValue(2) },
    teacher: { count: vi.fn().mockResolvedValue(1) },
    teacherPayConfig: { count: vi.fn().mockResolvedValue(1) },
    instructorProfile: { count: vi.fn().mockResolvedValue(1) },
    payRate: { count: vi.fn().mockResolvedValue(1) },
    location: { count: vi.fn().mockResolvedValue(1) },
    marketingTemplate: { count: vi.fn().mockResolvedValue(1) },
    classSchedule: { count: vi.fn().mockResolvedValue(1) },
    offering: { count: vi.fn().mockResolvedValue(1) },
    student: { count: vi.fn().mockResolvedValue(1) },
  },
  }
  return {
    ...actual,
    ...mocked,
    platformPrisma: mocked.prisma,
    withTenantContext: vi.fn(async (_organizationId, fn) => fn(mocked.prisma)),
  }
})

import { GET as getOrgOnboarding, POST as postOrgOnboarding } from '../app/api/organization/onboarding/route'
import { GET as getPolicies, PUT as putPolicies } from '../app/api/organization/policies/route'
import { POST as postDashboardOnboarding } from '../app/api/dashboard/onboarding/route'
import { GET as getTasks, POST as postTask, PATCH as patchTask, DELETE as deleteTask } from '../app/api/dashboard/tasks/route'
import { GET as getShift, POST as postShift } from '../app/api/staff/shift/route'

describe('Wave 1B: Organization Configuration & Staff Shift Authorization', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    currentTenant = {
      organizationId: 'org_a',
      slug: 'studio-a',
      name: 'Studio A',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      planTier: 'STARTER',
    }
    currentSession = { user: { id: 'usr_owner_a', name: 'Owner A', role: 'OWNER' } }
    userPermissions = ['org.settings.read', 'org.settings.write', 'team.read', 'team.write']
    mockOrg = {
      id: 'org_a',
      name: 'Studio A',
      slug: 'studio-a',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      settings: {
        onboardingCompleted: ['step-1'],
        policies: { waiver: true },
        freezePolicy: { enabled: true, maxPauseMonths: 3 },
      },
    }
    mockTasks = [
      { id: 'task_1', organizationId: 'org_a', title: 'Setup classes', status: 'TODO', deletedAt: null },
      { id: 'task_foreign', organizationId: 'org_foreign', title: 'Foreign task', status: 'TODO', deletedAt: null },
    ]
    mockStaffProfile = {
      id: 'sp_1',
      organizationId: 'org_a',
      userId: 'usr_owner_a',
      fullName: 'Owner A',
      deletedAt: null,
    }
    mockStaffHours = []
  })

  // AUTH-01 to AUTH-04: Unauthenticated Gates (401)
  describe('Authentication Gates (401)', () => {
    beforeEach(() => {
      currentSession = null
    })

    it('AUTH-01: Unauthenticated GET /api/organization/onboarding → 401', async () => {
      const res = await getOrgOnboarding()
      expect(res.status).toBe(401)
    })

    it('AUTH-01: Unauthenticated POST /api/organization/onboarding → 401', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/onboarding', {
        method: 'POST',
        body: JSON.stringify({ completedStepIds: ['step-1'] }),
      })
      const res = await postOrgOnboarding(req)
      expect(res.status).toBe(401)
    })

    it('AUTH-02: Unauthenticated GET /api/organization/policies → 401', async () => {
      const res = await getPolicies()
      expect(res.status).toBe(401)
    })

    it('AUTH-02: Unauthenticated PUT /api/organization/policies → 401', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/policies', {
        method: 'PUT',
        body: JSON.stringify({ cancellationPolicy: { lateCancelCutoffHours: 4 } }),
      })
      const res = await putPolicies(req)
      expect(res.status).toBe(401)
    })

    it('AUTH-03: Unauthenticated GET /api/dashboard/tasks → 401', async () => {
      const res = await getTasks()
      expect(res.status).toBe(401)
    })

    it('AUTH-03: Unauthenticated POST /api/dashboard/tasks → 401', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/dashboard/tasks', {
        method: 'POST',
        body: JSON.stringify({ title: 'New Task' }),
      })
      const res = await postTask(req)
      expect(res.status).toBe(401)
    })

    it('AUTH-04: Unauthenticated GET /api/staff/shift → 401', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/staff/shift')
      const res = await getShift(req)
      expect(res.status).toBe(401)
    })

    it('AUTH-04: Unauthenticated POST /api/staff/shift → 401', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/staff/shift', {
        method: 'POST',
        body: JSON.stringify({ action: 'clock_in' }),
      })
      const res = await postShift(req)
      expect(res.status).toBe(401)
    })
  })

  // TENANT-01 to TENANT-05: Cross-Tenant Isolation (403/404)
  describe('Tenant Boundary Isolation (403)', () => {
    beforeEach(() => {
      // User belongs to Org A, but tenant context points to Org B
      currentTenant = {
        organizationId: 'org_b',
        slug: 'studio-b',
        name: 'Studio B',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        planTier: 'STARTER',
      }
    })

    it('TENANT-02: Org A user attempting GET /api/organization/onboarding on Org B → 403', async () => {
      const res = await getOrgOnboarding()
      expect(res.status).toBe(403)
    })

    it('TENANT-03: Org A user attempting PUT /api/organization/policies on Org B → 403', async () => {
      const req = new NextRequest('http://studio-b.localhost:3000/api/organization/policies', {
        method: 'PUT',
        body: JSON.stringify({ freezePolicy: { maxPauseMonths: 6 } }),
      })
      const res = await putPolicies(req)
      expect(res.status).toBe(403)
    })

    it('TENANT-04: Org A user attempting GET /api/dashboard/tasks on Org B → 403', async () => {
      const res = await getTasks()
      expect(res.status).toBe(403)
    })

    it('TENANT-05: Org A user attempting POST /api/staff/shift on Org B → 403', async () => {
      const req = new NextRequest('http://studio-b.localhost:3000/api/staff/shift', {
        method: 'POST',
        body: JSON.stringify({ action: 'clock_in' }),
      })
      const res = await postShift(req)
      expect(res.status).toBe(403)
    })
  })

  // PERM-01, PERM-02: Permission RBAC Enforcement (403)
  describe('Permission RBAC Enforcement (403)', () => {
    it('PERM-01: User without org.settings.read cannot view organization onboarding or policies', async () => {
      userPermissions = ['team.read']
      const resOnboarding = await getOrgOnboarding()
      expect(resOnboarding.status).toBe(403)

      const resPolicies = await getPolicies()
      expect(resPolicies.status).toBe(403)
    })

    it('PERM-02: User without org.settings.write cannot mutate policies or dashboard onboarding', async () => {
      userPermissions = ['org.settings.read', 'team.read']
      const reqPolicies = new NextRequest('http://studio-a.localhost:3000/api/organization/policies', {
        method: 'PUT',
        body: JSON.stringify({ freezePolicy: { maxPauseMonths: 6 } }),
      })
      const resPolicies = await putPolicies(reqPolicies)
      expect(resPolicies.status).toBe(403)

      const reqDashOnboarding = new NextRequest('http://studio-a.localhost:3000/api/dashboard/onboarding', {
        method: 'POST',
        body: JSON.stringify({ hideOnboarding: true }),
      })
      const resDashOnboarding = await postDashboardOnboarding(reqDashOnboarding)
      expect(resDashOnboarding.status).toBe(403)
    })

    it('PERM-02: User without team.write cannot create or mutate staff tasks or shifts', async () => {
      userPermissions = ['team.read', 'org.settings.read']
      const reqTask = new NextRequest('http://studio-a.localhost:3000/api/dashboard/tasks', {
        method: 'POST',
        body: JSON.stringify({ title: 'New Task' }),
      })
      const resTask = await postTask(reqTask)
      expect(resTask.status).toBe(403)

      const reqShift = new NextRequest('http://studio-a.localhost:3000/api/staff/shift', {
        method: 'POST',
        body: JSON.stringify({ action: 'clock_in' }),
      })
      const resShift = await postShift(reqShift)
      expect(resShift.status).toBe(403)
    })
  })

  // TASK-01: Task isolation and cross-tenant protection
  describe('Staff Task Operations', () => {
    it('TASK-01: Mutating foreign task returns 404', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/dashboard/tasks', {
        method: 'PATCH',
        body: JSON.stringify({ id: 'task_foreign', title: 'Hacked Title' }),
      })
      const res = await patchTask(req)
      expect(res.status).toBe(404)
      const json = await res.json()
      expect(json.code).toBe('TASK_NOT_FOUND')
    })

    it('TASK-02: Deleting foreign task returns 404', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/dashboard/tasks?id=task_foreign', {
        method: 'DELETE',
      })
      const res = await deleteTask(req)
      expect(res.status).toBe(404)
      const json = await res.json()
      expect(json.code).toBe('TASK_NOT_FOUND')
    })

    it('TASK-03: Authorized create task succeeds', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/dashboard/tasks', {
        method: 'POST',
        body: JSON.stringify({ title: 'Verify Sound Equipment', description: 'Check studio 1 mic' }),
      })
      const res = await postTask(req)
      expect(res.status).toBe(201)
      const json = await res.json()
      expect(json.success).toBe(true)
      expect(json.task.title).toBe('Verify Sound Equipment')
      expect(json.task.organizationId).toBe('org_a')
    })
  })

  // STAFF-01 to STAFF-04: Staff Shift Operations
  describe('Staff Shift Management', () => {
    it('STAFF-01: Authorized staff member clocks in successfully', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/staff/shift', {
        method: 'POST',
        body: JSON.stringify({ action: 'clock_in', notes: 'Morning Shift' }),
      })
      const res = await postShift(req)
      expect(res.status).toBe(201)
      const json = await res.json()
      expect(json.message).toBe('Clocked in successfully')
      expect(json.activeShift).toBeDefined()
    })

    it('STAFF-03: Repeated clock in returns existing active shift idempotently', async () => {
      const now = new Date()
      mockStaffHours = [
        {
          id: 'hour_open',
          organizationId: 'org_a',
          staffProfileId: 'sp_1',
          startAt: now,
          endAt: now,
          notes: 'Morning Shift',
          deletedAt: null,
        },
      ]

      const req = new NextRequest('http://studio-a.localhost:3000/api/staff/shift', {
        method: 'POST',
        body: JSON.stringify({ action: 'clock_in' }),
      })
      const res = await postShift(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.message).toBe('Already clocked in')
      expect(json.activeShift.id).toBe('hour_open')
    })

    it('STAFF-04: Clock out closes active shift and calculates duration', async () => {
      const start = new Date(Date.now() - 60 * 60 * 1000) // 1 hour ago
      mockStaffHours = [
        {
          id: 'hour_open',
          organizationId: 'org_a',
          staffProfileId: 'sp_1',
          startAt: start,
          endAt: start,
          notes: 'Morning Shift',
          deletedAt: null,
        },
      ]

      const req = new NextRequest('http://studio-a.localhost:3000/api/staff/shift', {
        method: 'POST',
        body: JSON.stringify({ action: 'clock_out', notes: 'Finished cleaning' }),
      })
      const res = await postShift(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.message).toBe('Clocked out successfully')
      expect(json.completedShift.durationMinutes).toBeGreaterThanOrEqual(59)
    })
  })

  // POLICY-01, POLICY-02: Organization Policies
  describe('Organization Policies', () => {
    it('POLICY-01: Valid policy update merges and persists', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/policies', {
        method: 'PUT',
        body: JSON.stringify({
          cancellationPolicy: { lateCancelCutoffHours: 4, lateCancelFee: 20000, noShowFee: 100000, allowSelfCancel: true },
        }),
      })
      const res = await putPolicies(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.settings.cancellationPolicy.lateCancelCutoffHours).toBe(4)
      expect(json.settings.cancellationPolicy.lateCancelFee).toBe(20000)
    })
  })

  // ONBOARDING-01: Onboarding state persistence
  describe('Onboarding State Persistence', () => {
    it('ONBOARDING-01: Saving completed onboarding steps is idempotent and updates settings', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/onboarding', {
        method: 'POST',
        body: JSON.stringify({ completedStepIds: ['step-1', 'step-2', 'step-3'] }),
      })
      const res = await postOrgOnboarding(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.completedStepIds).toEqual(['step-1', 'step-2', 'step-3'])
      expect(mockOrg.settings.onboardingCompleted).toEqual(['step-1', 'step-2', 'step-3'])
    })
  })
})
