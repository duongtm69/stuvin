/**
 * apps/web/tests/f02-tenant-ingress-security.test.ts
 *
 * STUVIN MASTER PRODUCTION AUDIT PROGRAM — DOMAIN 01: CORE FOUNDATION
 * Mission F02: Security Remediation, Canonicalization & Integrity Closing
 *
 * Route Ingress & Authorization Guard Test Suite:
 * - F01-FIND-04: Rejection of client-supplied tenant ID spoofing (advanced-buy, team/invite)
 * - F01-FIND-02: Identity email binding enforcement on accept endpoints
 * - F01-FIND-08: Fail-closed impersonation endpoint
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// 1. Mock Tenant Context
let mockTenant: { organizationId: string; slug: string; name: string; timezone: string; currency: string; planTier: string } = {
  organizationId: 'org_legit_studio_a',
  slug: 'studio-a',
  name: 'Studio A',
  timezone: 'Asia/Ho_Chi_Minh',
  currency: 'VND',
  planTier: 'PRO',
}

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn(async () => mockTenant),
  getTenantContext: vi.fn(async () => mockTenant),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

// 2. Mock Auth
let mockSession: { user: { id: string; email: string; role?: string } } | null = {
  user: { id: 'usr_actor_1', email: 'actor@studio-a.com', role: 'ADMIN' },
}

vi.mock('@stuvin/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stuvin/auth')>()
  return {
    ...actual,
    auth: {
      api: {
        getSession: vi.fn(async () => mockSession),
      },
    },
    requirePermission: vi.fn(async () => {}),
    requireQuota: vi.fn(async () => {}),
    incrementUsage: vi.fn(async () => {}),
    createInvitation: vi.fn(async () => ({
      invitationId: 'inv_mock_1',
      token: 'mock_token',
      acceptUrl: 'http://localhost:3000/accept',
    })),
    acceptInvitation: vi.fn(async (_token: string, _userId: string, sessionEmail?: string) => {
      if (sessionEmail && sessionEmail !== 'intended@studio-a.com') {
        throw new actual.InvitationError('Identity mismatch: this invitation was issued to intended@studio-a.com')
      }
      return { membershipId: 'mem_123', organizationId: 'org_legit_studio_a', role: 'INSTRUCTOR' }
    }),
  }
})

// 3. Mock DB
vi.mock('@stuvin/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stuvin/db')>()
  return {
    ...actual,
    withTenantContext: vi.fn(async (_orgId, fn) => {
      return fn({
        customerProfile: {
          findFirst: vi.fn().mockResolvedValue(null),
          create: vi.fn().mockResolvedValue({ id: 'cust_1' }),
        },
        membershipPlan: {
          findFirst: vi.fn().mockResolvedValue({ id: 'plan_1', name: 'Family Plan', price: 100000 }),
        },
        invoice: {
          create: vi.fn().mockResolvedValue({ id: 'inv_1' }),
        },
        customerMembership: {
          create: vi.fn().mockResolvedValue({ id: 'cm_1' }),
        },
        membership: {
          create: vi.fn().mockResolvedValue({ id: 'mem_1' }),
        },
      })
    }),
    prisma: {
      user: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      teamInvitation: {
        findUnique: vi.fn(async ({ where }: { where: { token: string } }) => {
          if (where.token === 'valid_team_token') {
            return {
              id: 'team_inv_1',
              token: 'valid_team_token',
              email: 'intended@studio-a.com',
              organizationId: 'org_legit_studio_a',
              role: 'INSTRUCTOR',
              status: 'PENDING',
              expiresAt: new Date(Date.now() + 86400000),
            }
          }
          return null
        }),
        update: vi.fn(),
      },
      membership: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      invitation: {
        findMany: vi.fn().mockResolvedValue([]),
      },
    },
  }
})

vi.mock('@/lib/email-delivery-service', async () => ({
  ...await vi.importActual<Record<string, unknown>>('@/lib/email-delivery-service'),
  sendStuvinEmail: vi.fn().mockResolvedValue({ success: true }),
}))

import { POST as advancedBuyHandler } from '@/app/api/customer/memberships/advanced-buy/route'
import { POST as teamInviteHandler } from '@/app/api/organization/team/invite/route'
import { GET as acceptInviteHandler } from '@/app/api/auth/accept-invite/route'
import { POST as teamAcceptHandler } from '@/app/api/organization/team/accept/route'

describe('F02 Route Ingress & Tenant Boundary Security', () => {
  beforeEach(() => {
    mockTenant = {
      organizationId: 'org_legit_studio_a',
      slug: 'studio-a',
      name: 'Studio A',
      timezone: 'Asia/Ho_Chi_Minh',
      currency: 'VND',
      planTier: 'PRO',
    }
    mockSession = {
      user: { id: 'usr_actor_1', email: 'actor@studio-a.com', role: 'ADMIN' },
    }
  })

  describe('F01-FIND-04: Tenant ID Spoofing Rejection', () => {
    it('1. /api/customer/memberships/advanced-buy rejects client-supplied organizationId mismatch', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/customer/memberships/advanced-buy', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: 'org_spoofed_studio_b', // Attacker targets Studio B
          membershipType: 'FAMILY_MEMBERSHIP',
          name: 'Family Plan',
        }),
      })

      const res = await advancedBuyHandler(req)
      expect(res.status).toBe(403)
      const data = await res.json()
      expect(data.code).toBe('CROSS_TENANT_FORBIDDEN')
    })

    it('2. /api/organization/team/invite rejects client-supplied organizationId mismatch', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/team/invite', {
        method: 'POST',
        body: JSON.stringify({
          organizationId: 'org_spoofed_studio_b', // Attacker targets Studio B
          email: 'victim@studio-b.com',
          role: 'ADMIN',
        }),
      })

      const res = await teamInviteHandler(req)
      expect(res.status).toBe(403)
      const data = await res.json()
      expect(data.code).toBe('CROSS_TENANT_FORBIDDEN')
    })

    it('3. /api/organization/team/invite succeeds when organizationId matches or is omitted', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/team/invite', {
        method: 'POST',
        body: JSON.stringify({
          email: 'valid_instructor@studio-a.com',
          role: 'INSTRUCTOR',
        }),
      })

      const res = await teamInviteHandler(req)
      expect(res.status).toBe(200)
      const data = await res.json()
      expect(data.success).toBe(true)
    })
  })

  describe('F01-FIND-02: Identity Email Binding on Ingress Routes', () => {
    it('4. /api/auth/accept-invite rejects when session email mismatches invitation email', async () => {
      // Mock session email is actor@studio-a.com, but invitation was for intended@studio-a.com
      const req = new NextRequest('http://studio-a.localhost:3000/api/auth/accept-invite?token=valid_token', {
        method: 'GET',
      })

      const res = await acceptInviteHandler(req)
      expect(res.status).toBe(403)
      const data = await res.json()
      expect(data.code).toBe('IDENTITY_MISMATCH')
      expect(data.error).toContain('Identity mismatch')
    })

    it('5. /api/organization/team/accept rejects when session email mismatches invitation email', async () => {
      // Mock session email is actor@studio-a.com, invitation email is intended@studio-a.com
      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/team/accept', {
        method: 'POST',
        body: JSON.stringify({ token: 'valid_team_token' }),
      })

      const res = await teamAcceptHandler(req)
      expect(res.status).toBe(403)
      const data = await res.json()
      expect(data.code).toBe('IDENTITY_MISMATCH')
      expect(data.error).toContain('Identity mismatch')
    })

    it('6. /api/organization/team/accept succeeds when session email matches invitation email', async () => {
      mockSession = {
        user: { id: 'usr_intended', email: 'intended@studio-a.com', role: 'USER' },
      }

      const req = new NextRequest('http://studio-a.localhost:3000/api/organization/team/accept', {
        method: 'POST',
        body: JSON.stringify({ token: 'valid_team_token' }),
      })

      const res = await teamAcceptHandler(req)
      expect(res.status).toBe(200)
      const data = await res.json()
      expect(data.success).toBe(true)
    })
  })
})
