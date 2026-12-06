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
let currentSession: { user: { id: string; role?: string } } | null = {
  user: { id: 'usr_owner_a', role: 'OWNER' },
}

let userPermissions: string[] = ['org.settings.read', 'org.settings.write', 'finance.read']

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
  normalizePlanTier: (tier?: string | null) => {
    if (!tier) return 'FREE'
    const u = tier.toUpperCase()
    if (u === 'PRO' || u === 'PROFESSIONAL') return 'PRO'
    if (u === 'SCALE' || u === 'ENTERPRISE') return 'SCALE'
    if (u === 'STARTER') return 'STARTER'
    return 'FREE'
  },
  ForbiddenError: class ForbiddenError extends Error {
    constructor(perm: string) {
      super(`Permission denied: "${perm}" required`)
      this.name = 'ForbiddenError'
    }
  },
}))

// Mock Prisma DB
let mockOrg: any = null
let mockSubscription: any = null
let mockInvoice: any = null


vi.mock('@stuvin/db', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@stuvin/db')>()
  const mocked = {
  prisma: {
    organization: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id === mockOrg?.id) return mockOrg
        return null
      }),
      update: vi.fn(async ({ where, data }: any) => {
        if (where.id === mockOrg?.id) {
          mockOrg = { ...mockOrg, ...data }
          return mockOrg
        }
        return null
      }),
    },
    subscription: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.organizationId === mockSubscription?.organizationId) return mockSubscription
        return null
      }),
      upsert: vi.fn(async ({ create, update }: any) => {
        mockSubscription = { ...mockSubscription, ...create, ...update, id: mockSubscription?.id || 'sub_123' }
        return mockSubscription
      }),
    },
    platformSubscription: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.organizationId === mockSubscription?.organizationId || where.id === mockSubscription?.id) return mockSubscription
        return null
      }),
      create: vi.fn(async ({ data }: any) => {
        mockSubscription = { id: 'psub_123', ...data }
        if (mockOrg) mockOrg.platformSubscription = mockSubscription
        return mockSubscription
      }),
      update: vi.fn(async ({ data }: any) => {
        mockSubscription = { ...mockSubscription, ...data }
        if (mockOrg) mockOrg.platformSubscription = mockSubscription
        return mockSubscription
      }),
      upsert: vi.fn(async ({ create, update }: any) => {
        mockSubscription = { ...mockSubscription, ...create, ...update, id: mockSubscription?.id || 'psub_123' }
        if (mockOrg) mockOrg.platformSubscription = mockSubscription
        return mockSubscription
      }),
    },
    platformInvoice: {
      findMany: vi.fn(async () => []),
      create: vi.fn(async ({ data }: any) => {
        mockInvoice = { ...data, id: 'pinv_123', createdAt: new Date() }
        return mockInvoice
      }),
    },
    invoice: {
      findFirst: vi.fn(async ({ where }: any) => {
        if (mockInvoice && where.id === mockInvoice.id && where.organizationId === mockInvoice.organizationId) {
          return mockInvoice
        }
        return null
      }),
      findUnique: vi.fn(async ({ where }: any) => {
        if (mockInvoice && where.id === mockInvoice.id) {
          return mockInvoice
        }
        return null
      }),
    },
    $transaction: vi.fn(async (cb: any) => {
      return cb({
        subscription: {
          upsert: vi.fn(async ({ create, update }: any) => {
            mockSubscription = { ...mockSubscription, ...create, ...update, id: mockSubscription?.id || 'sub_123' }
            return mockSubscription
          }),
        },
        platformSubscription: {
          findUnique: vi.fn(async ({ where }: any) => {
            if (where.organizationId === mockSubscription?.organizationId || where.id === mockSubscription?.id) return mockSubscription
            return null
          }),
          create: vi.fn(async ({ data }: any) => {
            mockSubscription = { id: 'psub_123', ...data }
            if (mockOrg) mockOrg.platformSubscription = mockSubscription
            return mockSubscription
          }),
          update: vi.fn(async ({ data }: any) => {
            mockSubscription = { ...mockSubscription, ...data }
            if (mockOrg) mockOrg.platformSubscription = mockSubscription
            return mockSubscription
          }),
          upsert: vi.fn(async ({ create, update }: any) => {
            mockSubscription = { ...mockSubscription, ...create, ...update, id: mockSubscription?.id || 'psub_123' }
            if (mockOrg) mockOrg.platformSubscription = mockSubscription
            return mockSubscription
          }),
        },
        platformInvoice: {
          create: vi.fn(async ({ data }: any) => {
            mockInvoice = { ...data, id: 'pinv_123', createdAt: new Date() }
            return mockInvoice
          }),
        },
        organization: {
          update: vi.fn(async ({ where, data }: any) => {
            if (where.id === mockOrg?.id) {
              mockOrg = { ...mockOrg, ...data }
              return mockOrg
            }
            return null
          }),
        },
      })
    }),
  },
  createTenantDb: vi.fn(() => ({
    invoice: {
      findFirst: vi.fn(async ({ where }: any) => {
        if (mockInvoice && where.id === mockInvoice.id && where.organizationId === mockInvoice.organizationId) {
          return mockInvoice
        }
        return null
      }),
    },
    student: {
      findFirst: vi.fn(async () => null),
    },
    paymentProviderAccount: {
      findFirst: vi.fn(async () => ({
        bankAccount: '0901234567',
        bankCode: 'MB',
        isActive: true,
      })),
    },
    organization: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (where.id === mockOrg?.id) return mockOrg
        return null
      }),
    },
  })),
  }
  return {
    ...actual,
    ...mocked,
    platformPrisma: mocked.prisma,
    withTenantContext: vi.fn(async (_organizationId, fn) => fn(mocked.prisma)),
  }
})

import { GET as getBillingRoute } from '../app/api/billing/route'
import { POST as postCardRoute, DELETE as deleteCardRoute } from '../app/api/billing/card/route'
import { POST as upgradeRoute } from '../app/api/billing/upgrade/route'
import { GET as getVietQRRoute } from '../app/api/finance/vietqr/route'

describe('Wave 1A: Billing & VietQR Security + Financial Integrity', () => {
  beforeEach(() => {
    process.env.VIETQR_BANK_ID = '970422'
    process.env.VIETQR_ACCOUNT_NUMBER = '0123456789'
    process.env.VIETQR_ACCOUNT_NAME = 'STUVIN'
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
    userPermissions = ['org.settings.read', 'org.settings.write', 'finance.read']
    mockOrg = {
      id: 'org_a',
      name: 'Studio A',
      slug: 'studio-a',
      planTier: 'STARTER',
      currency: 'VND',
      settings: {
        billing: {
          card: null,
          history: [],
        },
      },
    }
    mockSubscription = {
      id: 'sub_123',
      organizationId: 'org_a',
      planId: 'starter',
      status: 'ACTIVE',
      currentPeriodStart: new Date(),
      currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    }
    mockInvoice = {
      id: 'inv_100',
      organizationId: 'org_a',
      amount: 500000,
      currency: 'VND',
      description: 'Lớp Yoga gói tháng',
      status: 'PENDING',
      paymentCode: 'STV12345678',
      paidAt: null,
    }
  })



  // AUTH-01, AUTH-02, AUTH-03: Unauthenticated requests
  describe('Authentication Gates (401)', () => {
    beforeEach(() => {
      currentSession = null
    })

    it('AUTH-01: Unauthenticated GET /api/billing is rejected with 401', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/billing')
      const res = await getBillingRoute(req)
      expect(res.status).toBe(401)
      const json = await res.json()
      expect(json.error).toBe('Unauthorized')
    })

    it('AUTH-02: Unauthenticated POST /api/billing/card is rejected with 401', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/billing/card', {
        method: 'POST',
        body: JSON.stringify({ cardNumber: '4242424242424242', expMonth: 12, expYear: 28, cardholderName: 'User A' }),
      })
      const res = await postCardRoute(req)
      expect(res.status).toBe(401)
    })

    it('AUTH-02: Unauthenticated DELETE /api/billing/card is rejected with 401', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/billing/card', { method: 'DELETE' })
      const res = await deleteCardRoute(req)
      expect(res.status).toBe(401)
    })

    it('AUTH-02: Unauthenticated POST /api/billing/upgrade is rejected with 401', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/billing/upgrade', {
        method: 'POST',
        body: JSON.stringify({ planId: 'business', tier: 'PROFESSIONAL' }),
      })
      const res = await upgradeRoute(req)
      expect(res.status).toBe(401)
    })

    it('AUTH-03: Unauthenticated GET /api/finance/vietqr is rejected with 401', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/finance/vietqr?invoiceId=inv_100')
      const res = await getVietQRRoute(req)
      expect(res.status).toBe(401)
    })
  })

  // TENANT-01, TENANT-02, TENANT-03: Multi-tenant Isolation
  describe('Tenant Boundary Isolation (403)', () => {
    beforeEach(() => {
      // Caller session belongs to Org A, but tenant context points to Org B
      currentTenant = {
        organizationId: 'org_b',
        slug: 'studio-b',
        name: 'Studio B',
        timezone: 'Asia/Ho_Chi_Minh',
        currency: 'VND',
        planTier: 'STARTER',
      }
    })

    it('TENANT-02: User from Org A attempting GET /api/billing on Org B is rejected with 403', async () => {
      const req = new NextRequest('http://studio-b.localhost:3000/api/billing')
      const res = await getBillingRoute(req)
      expect(res.status).toBe(403)
      const json = await res.json()
      expect(json.code).toBe('FORBIDDEN')
    })

    it('TENANT-02: User from Org A attempting upgrade on Org B is rejected with 403', async () => {
      const req = new NextRequest('http://studio-b.localhost:3000/api/billing/upgrade', {
        method: 'POST',
        body: JSON.stringify({ planId: 'business', tier: 'PROFESSIONAL' }),
      })
      const res = await upgradeRoute(req)
      expect(res.status).toBe(403)
    })

    it('TENANT-03: User from Org A attempting GET /api/finance/vietqr for Org B invoice is rejected with 403', async () => {
      const req = new NextRequest('http://studio-b.localhost:3000/api/finance/vietqr?invoiceId=inv_100')
      const res = await getVietQRRoute(req)
      expect(res.status).toBe(403)
    })
  })

  // PERM-01, PERM-02: Permission RBAC Checks
  describe('Permission RBAC Enforcement (403)', () => {
    it('PERM-01: User without org.settings.read cannot view billing', async () => {
      userPermissions = ['student.read']
      const req = new NextRequest('http://studio-a.localhost:3000/api/billing')
      const res = await getBillingRoute(req)
      expect(res.status).toBe(403)
    })

    it('PERM-02: User with org.settings.read but without org.settings.write cannot mutate card', async () => {
      userPermissions = ['org.settings.read']
      const req = new NextRequest('http://studio-a.localhost:3000/api/billing/card', {
        method: 'POST',
        body: JSON.stringify({ cardNumber: '4242424242424242', expMonth: 12, expYear: 28, cardholderName: 'User A' }),
      })
      const res = await postCardRoute(req)
      expect(res.status).toBe(403)
    })

    it('PERM-02: User without org.settings.write cannot upgrade plan', async () => {
      userPermissions = ['org.settings.read']
      const req = new NextRequest('http://studio-a.localhost:3000/api/billing/upgrade', {
        method: 'POST',
        body: JSON.stringify({ planId: 'business', tier: 'PROFESSIONAL' }),
      })
      const res = await upgradeRoute(req)
      expect(res.status).toBe(403)
    })

    it('PERM-01: User without finance.read cannot read VietQR', async () => {
      userPermissions = ['org.settings.read']
      const req = new NextRequest('http://studio-a.localhost:3000/api/finance/vietqr?invoiceId=inv_100')
      const res = await getVietQRRoute(req)
      expect(res.status).toBe(403)
    })
  })

  // CARD-01, CARD-02: Card Management
  describe('Card On File Management', () => {
    it('CARD-01: Authorized card add saves sanitized metadata with tokenized paymentMethodId', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/billing/card', {
        method: 'POST',
        body: JSON.stringify({
          paymentMethodId: 'pm_tok_test_123',
          last4: '1234',
          expMonth: 11,
          expYear: 27,
          cardholderName: 'DUONG TRINH',
          brand: 'Visa',
        }),
      })
      const res = await postCardRoute(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.success).toBe(true)
      expect(json.card.last4).toBe('1234')
      expect(json.card.brand).toBe('VISA')
      expect(json.card.expMonth).toBe(11)
      expect(json.card.expYear).toBe(27)
    })

    it('CARD-02: Authorized card delete removes card on file', async () => {
      mockOrg.settings.billing.card = { last4: '1234', brand: 'VISA' }
      const req = new NextRequest('http://studio-a.localhost:3000/api/billing/card', { method: 'DELETE' })
      const res = await deleteCardRoute(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.success).toBe(true)
      expect(mockOrg.settings.billing.card).toBeNull()
    })
  })

  // UPGRADE-01 to UPGRADE-05: Plan Upgrade Financial Integrity
  describe('Plan Upgrade & Financial Integrity', () => {
    it('UPGRADE-01: Valid upgrade creates PENDING invoice and records pendingPlanTier awaiting settlement (R2 Invariant)', async () => {
      mockOrg.settings.billing.card = { last4: '4242', brand: 'VISA', expMonth: 12, expYear: 28, cardholderName: 'Owner' }
      const req = new NextRequest('http://studio-a.localhost:3000/api/billing/upgrade', {
        method: 'POST',
        body: JSON.stringify({ planId: 'pro', tier: 'PRO' }),
      })
      const res = await upgradeRoute(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.subscription.pendingPlanTier).toBe('PRO')
      expect(json.subscription.status).toBe('ACTIVE')
      expect(json.invoice.status).toBe('PENDING')
      expect(json.invoice.amountUSD).toBe(49)
      expect(json.invoice.paidAt).toBeNull()
    })

    it('UPGRADE-03: Upgrade WITHOUT card on file produces PENDING invoice and pendingPlanTier', async () => {
      mockOrg.settings.billing.card = null
      const req = new NextRequest('http://studio-a.localhost:3000/api/billing/upgrade', {
        method: 'POST',
        body: JSON.stringify({ planId: 'pro', tier: 'PRO' }),
      })
      const res = await upgradeRoute(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.subscription.pendingPlanTier).toBe('PRO')
      expect(json.subscription.status).toBe('ACTIVE')
      expect(json.invoice.status).toBe('PENDING')
      expect(json.invoice.paidAt).toBeNull()
    })

    it('UPGRADE-04: Repeated upgrade request on same active tier returns idempotent response', async () => {
      mockOrg.planTier = 'PRO'
      mockSubscription = {
        id: 'psub_pro_1',
        organizationId: 'org_a',
        planId: 'pro',
        planTier: 'PRO',
        status: 'ACTIVE',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 20 * 24 * 60 * 60 * 1000),
      }
      mockOrg.platformSubscription = mockSubscription

      const req = new NextRequest('http://studio-a.localhost:3000/api/billing/upgrade', {
        method: 'POST',
        body: JSON.stringify({ planId: 'pro', tier: 'PRO' }),
      })
      const res = await upgradeRoute(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.message).toBe('Plan already active')
    })
  })

  // VIETQR-01 to VIETQR-03: VietQR & Invoice Integrity
  describe('VietQR & Invoicing Integrity', () => {
    it('VIETQR-01: Correct invoice retrieves server-recorded amount and generated QR URL', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/finance/vietqr?invoiceId=inv_100&bankCode=MB&bankAccount=0901234567')
      const res = await getVietQRRoute(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.invoice.id).toBe('inv_100')
      expect(json.invoice.amount).toBe(500000)
      expect(json.paymentCode).toBe('STV12345678')
      expect(json.qrUrl).toContain('vietqr.io')
    })

    it('VIETQR-02: Client cannot override invoice amount', async () => {
      // Even if client attempts to pass amount=1000 in searchParams, server strictly uses invoice.amount (500000)
      const req = new NextRequest('http://studio-a.localhost:3000/api/finance/vietqr?invoiceId=inv_100&amount=1000&bankCode=MB&bankAccount=0901234567')
      const res = await getVietQRRoute(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(json.invoice.amount).toBe(500000)
      expect(json.qrUrl).toContain('amount=500000')
    })

    it('VIETQR-03: Foreign tenant invoice lookup returns 404', async () => {
      mockInvoice.organizationId = 'org_foreign'
      const req = new NextRequest('http://studio-a.localhost:3000/api/finance/vietqr?invoiceId=inv_100')
      const res = await getVietQRRoute(req)
      expect(res.status).toBe(404)
      const json = await res.json()
      expect(json.code).toBe('INVOICE_NOT_FOUND')
    })

    it('VIETQR-04: Returns supported bank list if invoiceId is omitted', async () => {
      const req = new NextRequest('http://studio-a.localhost:3000/api/finance/vietqr')
      const res = await getVietQRRoute(req)
      expect(res.status).toBe(200)
      const json = await res.json()
      expect(Array.isArray(json.banks)).toBe(true)
      expect(json.banks.length).toBeGreaterThan(0)
    })
  })
})
