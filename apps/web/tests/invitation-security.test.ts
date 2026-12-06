import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { ForbiddenError } from '@stuvin/auth'
import { POST as inviteHandler } from '@/app/api/auth/invite/route'

// 1. Mock Tenant Context
let currentTenant: { organizationId: string; slug: string; name: string; timezone: string; currency: string; planTier: string } | null = {
  organizationId: 'org_studio_a',
  slug: 'studio-a',
  name: 'Studio A',
  timezone: 'Asia/Ho_Chi_Minh',
  currency: 'VND',
  planTier: 'PRO',
}

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn(async () => {
    if (!currentTenant) {
      throw new Error('Tenant context required but not found. This page must be accessed via a subdomain')
    }
    return currentTenant
  }),
  getTenantContext: vi.fn(async () => currentTenant),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

// 2. Mock Auth & Session
let currentSession: { user: { id: string; email: string; role?: string } } | null = {
  user: { id: 'usr_admin_a', email: 'admin@studio-a.com', role: 'ADMIN' },
}

let userPermissions: string[] = ['team.manage', 'org.admin', '*']

vi.mock('@stuvin/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stuvin/auth')>()
  return {
    ...actual,
    auth: {
      api: {
        getSession: vi.fn(async () => currentSession),
      },
    },
    requirePermission: vi.fn(async (_userId: string, orgId: string, permKey: string) => {
      if (orgId !== currentTenant?.organizationId) {
        throw new ForbiddenError(permKey)
      }
      if (!userPermissions.includes(permKey) && !userPermissions.includes('*')) {
        throw new ForbiddenError(permKey)
      }
    }),
    getUserPermissions: vi.fn(async (_userId: string, _orgId: string) => userPermissions),
    createInvitation: vi.fn(async () => {
      return {
        invitationId: 'inv_test_123',
        token: 'super_secret_unhashed_token_xyz',
        acceptUrl: 'http://localhost:4000/api/auth/accept-invite?token=super_secret_unhashed_token_xyz',
      }
    }),
    normalizeStudioRole: actual.normalizeStudioRole,
    ForbiddenError: actual.ForbiddenError,
  }
})

describe('P1 Security Gate: Invitation Endpoint Security (/api/auth/invite)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    currentTenant = {
      organizationId: 'org_studio_a',
      slug: 'studio-a',
      name: 'Studio A',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      planTier: 'PRO',
    }
    currentSession = {
      user: { id: 'usr_admin_a', email: 'admin@studio-a.com', role: 'ADMIN' },
    }
    userPermissions = ['team.manage', 'org.admin', '*']
  })

  it('1. Rejects anonymous requests with HTTP 401 Unauthorized', async () => {
    currentSession = null

    const req = new NextRequest('http://studio-a.localhost:4000/api/auth/invite', {
      method: 'POST',
      body: JSON.stringify({ email: 'newstaff@studio-a.com', role: 'FRONT_DESK' }),
    })

    const res = await inviteHandler(req)
    expect(res.status).toBe(401)
    const data = await res.json()
    expect(data.code).toBe('UNAUTHORIZED')
  })

  it('2. Rejects authenticated user without team.manage permission with HTTP 403 Forbidden', async () => {
    currentSession = {
      user: { id: 'usr_instructor', email: 'instructor@studio-a.com', role: 'INSTRUCTOR' },
    }
    userPermissions = ['class.read', 'attendance.read'] // Missing 'team.manage'

    const req = new NextRequest('http://studio-a.localhost:4000/api/auth/invite', {
      method: 'POST',
      body: JSON.stringify({ email: 'friend@studio-a.com', role: 'INSTRUCTOR' }),
    })

    const res = await inviteHandler(req)
    expect(res.status).toBe(403)
    const data = await res.json()
    expect(data.code).toBe('FORBIDDEN')
  })

  it('3. Prevents cross-tenant injection (Studio A caller cannot invite into Studio B)', async () => {
    // Caller tries to specify organizationId: 'org_studio_b'
    const req = new NextRequest('http://studio-a.localhost:4000/api/auth/invite', {
      method: 'POST',
      body: JSON.stringify({
        email: 'victim@studio-b.com',
        role: 'FRONT_DESK',
        organizationId: 'org_studio_b',
      }),
    })

    const res = await inviteHandler(req)
    expect(res.status).toBe(403)
    const data = await res.json()
    expect(data.code).toBe('CROSS_TENANT_FORBIDDEN')
  })

  it('4. Prevents privilege escalation: non-admin with team.manage cannot invite an ADMIN', async () => {
    currentSession = {
      user: { id: 'usr_operator', email: 'operator@studio-a.com', role: 'OPERATOR' },
    }
    userPermissions = ['team.manage'] // Has team.manage but NOT 'org.admin' or '*'

    const req = new NextRequest('http://studio-a.localhost:4000/api/auth/invite', {
      method: 'POST',
      body: JSON.stringify({ email: 'hacker@studio-a.com', role: 'ADMIN' }),
    })

    const res = await inviteHandler(req)
    expect(res.status).toBe(403)
    const data = await res.json()
    expect(data.code).toBe('PRIVILEGE_ESCALATION_DENIED')
  })

  it('5. Allows authorized ADMIN to create invitation and binds actor server-side', async () => {
    const { createInvitation } = await import('@stuvin/auth')

    const req = new NextRequest('http://studio-a.localhost:4000/api/auth/invite', {
      method: 'POST',
      body: JSON.stringify({
        email: 'new_coach@studio-a.com',
        role: 'INSTRUCTOR',
        invitedBy: 'spoofed_victim_id', // Spoofed ID should be ignored
      }),
    })

    const res = await inviteHandler(req)
    expect(res.status).toBe(201)

    // Verify createInvitation was called with the authenticated session user ID, not the spoofed ID
    expect(createInvitation).toHaveBeenCalledWith({
      organizationId: 'org_studio_a',
      email: 'new_coach@studio-a.com',
      role: 'INSTRUCTOR',
      invitedBy: 'usr_admin_a', // Bound to session
    })
  })

  it('6. TOKEN CREDENTIAL LEAKAGE GATE: Does NOT expose raw token or acceptUrl in response', async () => {
    const req = new NextRequest('http://studio-a.localhost:4000/api/auth/invite', {
      method: 'POST',
      body: JSON.stringify({ email: 'secure_staff@studio-a.com', role: 'FRONT_DESK' }),
    })

    const res = await inviteHandler(req)
    expect(res.status).toBe(201)
    const data = await res.json()

    // Assert safe metadata
    expect(data.success).toBe(true)
    expect(data.invitation).toBeDefined()
    expect(data.invitation.id).toBe('inv_test_123')
    expect(data.invitation.email).toBe('secure_staff@studio-a.com')
    expect(data.invitation.role).toBe('FRONT_DESK')

    // CRITICAL: Ensure token and acceptUrl are NEVER leaked in response JSON
    expect(data.token).toBeUndefined()
    expect(data.acceptUrl).toBeUndefined()
    expect(data.invitation.token).toBeUndefined()
    expect(data.invitation.acceptUrl).toBeUndefined()
    expect(JSON.stringify(data)).not.toContain('super_secret_unhashed_token_xyz')
  })

  it('7. Rejects invalid email inputs with HTTP 400 Bad Request', async () => {
    const req = new NextRequest('http://studio-a.localhost:4000/api/auth/invite', {
      method: 'POST',
      body: JSON.stringify({ email: 'not-an-email', role: 'INSTRUCTOR' }),
    })

    const res = await inviteHandler(req)
    expect(res.status).toBe(400)
    const data = await res.json()
    expect(data.code).toBe('INVALID_EMAIL')
  })
})
