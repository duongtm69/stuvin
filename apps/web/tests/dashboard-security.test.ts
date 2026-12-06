import { describe, it, expect, vi, beforeEach } from 'vitest'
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
let currentSession: { user: { id: string; role?: string } } | null = {
  user: { id: 'usr_owner_a', role: 'OWNER' },
}

let userPermissions: string[] = ['class.read', 'analytics.read', 'org.settings.read']

vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(async () => currentSession),
    },
  },
  getUserPermissions: vi.fn(async (_userId: string, orgId: string) => {
    if (orgId !== 'org_a') {
      return []
    }
    return userPermissions
  }),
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
  normalizeStudioRole: vi.fn((r: string) => (r === 'OWNER' ? 'ADMIN' : r)),
}))

// Mock Prisma DB
let mockOrg: any = null

vi.mock('@stuvin/db', () => {
  const prisma = {
    organization: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id === mockOrg?.id) return mockOrg
        return null
      }),
    },
    invoice: {
      findMany: vi.fn(async () => []),
    },
    enrollment: {
      findMany: vi.fn(async () => []),
    },
    appointment: {
      findMany: vi.fn(async () => []),
    },
    customerProfile: {
      findMany: vi.fn(async () => []),
    },
    membership: {
      findFirst: vi.fn(async () => ({ role: 'OWNER' })),
      findMany: vi.fn(async () => []),
    },
    entitlement: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
    },
    classSession: {
      findMany: vi.fn(async () => []),
    },
    auditLogBusiness: {
      findMany: vi.fn(async () => []),
    },
    staffTask: {
      findMany: vi.fn(async () => []),
    },
    classSchedule: {
      findMany: vi.fn(async () => []),
    },
    instructorProfile: {
      findMany: vi.fn(async () => []),
    },
  }
  return {
    prisma,
    withTenantContext: vi.fn(async (_orgId: string, callback: (tx: typeof prisma) => Promise<unknown>) => callback(prisma)),
  }
})

import { GET as getDashboardRoute } from '../app/api/dashboard/route'

describe('Wave 1C: Dashboard Security & Authorization Hardening', () => {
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
    currentSession = { user: { id: 'usr_owner_a', role: 'OWNER' } }
    userPermissions = ['class.read', 'analytics.read', 'org.settings.read']
    mockOrg = {
      id: 'org_a',
      name: 'Studio A',
      currency: 'VND',
      settings: {
        onboarding: { hideOnboarding: false },
      },
    }
  })

  it('AUTH-01: Unauthenticated GET /api/dashboard is rejected with 401', async () => {
    currentSession = null
    const res = await getDashboardRoute(new Request('http://localhost/api/dashboard'))
    expect(res.status).toBe(401)
    const json = await res.json()
    expect(json.code).toBe('UNAUTHORIZED')
  })

  it('TENANT-01: User from Org A attempting GET /api/dashboard on Org B is rejected with 403', async () => {
    currentTenant = {
      organizationId: 'org_b',
      slug: 'studio-b',
      name: 'Studio B',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      planTier: 'STARTER',
    }
    const res = await getDashboardRoute(new Request('http://localhost/api/dashboard'))
    expect(res.status).toBe(403)
    const json = await res.json()
    expect(json.code).toBe('FORBIDDEN')
  })

  it('PERM-01: Authenticated user without any studio operational permission is rejected with 403', async () => {
    userPermissions = [] // e.g. An external user with no permissions in this organization
    const res = await getDashboardRoute(new Request('http://localhost/api/dashboard'))
    expect(res.status).toBe(403)
    const json = await res.json()
    expect(json.code).toBe('FORBIDDEN')
  })

  it('PERM-02: Authenticated user with class.read permission receives 200 with full dashboard data', async () => {
    userPermissions = ['class.read']
    const res = await getDashboardRoute(new Request('http://localhost/api/dashboard'))
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.quickOverview).toBeDefined()
    expect(json.sales7Days).toBeDefined()
    expect(json.upcomingClasses).toBeDefined()
    expect(json.upcomingAppointments).toBeDefined()
    expect(json.organizationName).toBe('Studio A')
  })

  it('PERM-03: Authenticated user with analytics.read permission receives 200 with full dashboard data', async () => {
    userPermissions = ['analytics.read']
    const res = await getDashboardRoute(new Request('http://localhost/api/dashboard'))
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.quickOverview).toBeDefined()
  })
})
