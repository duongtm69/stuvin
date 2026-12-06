import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { POST as registerOrganizationPost } from '../app/api/auth/register-organization/route'
import { PATCH as organizationPatch } from '../app/api/organization/route'

let mockEdition: 'cloud' | 'community' = 'community'
let mockOrgCount = 0
let mockExistingSlugOrg: { id: string } | null = null
let mockCreatedOrg: Record<string, unknown> | null = null
let mockSession: { user: { id: string; email?: string } } | null = {
  user: { id: 'usr_owner_1', email: 'owner@example.invalid' },
}

const { mockPlatformSubUpsert, mockInvalidateTenantCache } = vi.hoisted(() => ({
  mockPlatformSubUpsert: vi.fn(async () => ({ id: 'psub_1' })),
  mockInvalidateTenantCache: vi.fn(async () => undefined),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers()),
}))

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn(async () => ({ organizationId: 'org_1', slug: 'studio-one' })),
}))

vi.mock('@/lib/email-delivery-service', () => ({
  sendStuvinEmail: vi.fn(async () => undefined),
  emailCommandKey: vi.fn(() => 'cmd_welcome_1'),
}))

vi.mock('@stuvin/redis', () => ({
  invalidateTenantCache: mockInvalidateTenantCache,
}))

vi.mock('@stuvin/media', () => ({
  deleteFromCloudflareR2: vi.fn(async () => undefined),
  extractStorageKeyFromUrl: vi.fn(() => null),
}))

vi.mock('@/lib/service-factory', () => ({
  createOrganizationService: vi.fn(() => ({
    getOrganization: vi.fn(async () => ({ id: 'org_1', logo: null })),
    updateOrganization: vi.fn(async () => ({ id: 'org_1', name: 'Updated Studio' })),
  })),
}))

vi.mock('@stuvin/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stuvin/auth')>()
  return {
    ...actual,
    auth: {
      api: {
        getSession: vi.fn(async () => mockSession),
      },
    },
    requirePermission: vi.fn(async () => undefined),
    getUserWorkspaceContext: vi.fn(async () => ({ workspaces: [] })),
    isCommunityEdition: vi.fn(() => mockEdition === 'community'),
  }
})

vi.mock('@stuvin/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stuvin/db')>()
  return {
    ...actual,
    platformPrisma: {
      organization: {
        count: vi.fn(async () => mockOrgCount),
      },
    },
    prisma: {
      organization: {
        findUnique: vi.fn(async () => mockExistingSlugOrg),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          mockCreatedOrg = { id: 'org_1', ...data }
          return mockCreatedOrg
        }),
      },
      platformSubscription: {
        findUnique: vi.fn(async () => null),
      },
    },
    withTenantContext: vi.fn(async (_orgId: string, fn: (tx: unknown) => Promise<unknown>) =>
      fn({
        membership: { create: vi.fn(async () => ({ id: 'mem_1' })) },
        workspace: { create: vi.fn(async () => ({ id: 'ws_1' })) },
        userWorkspace: { create: vi.fn(async () => ({ id: 'uws_1' })) },
        location: { create: vi.fn(async () => ({ id: 'loc_1' })) },
        room: { create: vi.fn(async () => ({ id: 'room_1' })) },
        appActivation: { createMany: vi.fn(async () => ({ count: 4 })) },
        user: { update: vi.fn(async () => ({ id: 'usr_owner_1' })) },
        session: { updateMany: vi.fn(async () => ({ count: 1 })) },
        platformSubscription: { upsert: mockPlatformSubUpsert },
      }),
    ),
  }
})

describe('STUVIN Community Single-Studio Guards', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockEdition = 'community'
    mockOrgCount = 0
    mockExistingSlugOrg = null
    mockCreatedOrg = null
    mockSession = { user: { id: 'usr_owner_1', email: 'owner@example.invalid' } }
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('allows creating the first studio in community mode with SCALE tier and active subscription', async () => {
    const req = new NextRequest('http://localhost:4000/api/auth/register-organization', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Zen Flow Studio',
        slug: 'zen-flow',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        locale: 'vi',
      }),
    })

    const res = await registerOrganizationPost(req)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.success).toBe(true)
    expect(mockCreatedOrg?.planTier).toBe('SCALE')
    expect(mockPlatformSubUpsert).toHaveBeenCalledTimes(1)
    expect(mockInvalidateTenantCache).toHaveBeenCalledWith({ slug: 'zen-flow', communityDefault: true })
  })

  it('blocks creating a second studio in community mode with 403 SINGLE_STUDIO_EDITION_LIMIT', async () => {
    mockOrgCount = 1
    const req = new NextRequest('http://localhost:4000/api/auth/register-organization', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Second Studio',
        slug: 'second-studio',
      }),
    })

    const res = await registerOrganizationPost(req)
    expect(res.status).toBe(403)
    const body = await res.json()
    expect(body.code).toBe('SINGLE_STUDIO_EDITION_LIMIT')
    expect(body.message).toContain('STUVIN')
  })

  it('prevents removing Powered by STUVIN branding in community mode', async () => {
    const req = new NextRequest('http://localhost:4000/api/organization', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        settings: {
          brand: {
            removeBranding: true,
          },
        },
      }),
    })

    const res = await organizationPatch(req)
    expect(res.status).toBe(403)
    const body = await res.json()
    expect(body.code).toBe('BRANDING_REMOVAL_NOT_ALLOWED')
    expect(body.error).toContain('Powered by STUVIN')
  })
})
