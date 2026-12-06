import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { prisma } from '@stuvin/db'

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn(async () => ({
    organizationId: 'org_canonical_web_test',
    slug: 'canonical-web-studio',
  })),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(async () => ({
        user: { id: 'usr_owner_2', role: 'OWNER', email: 'owner2@studio.com' },
      })),
    },
  },
  requirePermission: vi.fn().mockResolvedValue(true),
  resolveEffectivePlanTier: vi.fn((org) => org?.platformSubscription?.planTier ?? org?.planTier ?? 'FREE'),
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

vi.mock('@stuvin/db', () => {
  const p = {
    organization: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    platformSubscription: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    platformInvoice: {
      findMany: vi.fn(),
      create: vi.fn(),
    },
    subscription: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    emailDeliveryLog: {
      create: vi.fn().mockResolvedValue({ id: 'log_2' }),
      update: vi.fn().mockResolvedValue({ id: 'log_2' }),
    },
    $transaction: vi.fn(async (cbOrArr) => {
      if (typeof cbOrArr === 'function') return cbOrArr(p)
      return Promise.all(cbOrArr)
    }),
  }
  return {
    prisma: p,
    platformPrisma: p,
    Prisma: {
      Decimal: class {
        val: any
        constructor(val: any) { this.val = val }
        toString() { return String(this.val) }
      },
    },
  }
})

import { GET as billingOverviewGET } from '../app/api/billing/route.ts'
import { POST as upgradePOST } from '../app/api/billing/upgrade/route.ts'

describe('Web Billing Canonical Domain B Cutover Tests (Gate R2)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.platformInvoice.findMany).mockResolvedValue([])
  })

  describe('GET /api/billing', () => {
    it('returns canonical platform subscription and invoice history', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: 'org_canonical_web_test',
        name: 'Canonical Web Studio',
        slug: 'canonical-web-studio',
        planTier: 'STARTER',
        currency: 'VND',
        settings: {},
        platformSubscription: {
          id: 'psub_1',
          planTier: 'STARTER',
          billingCycle: 'MONTHLY',
          status: 'ACTIVE',
          currentPeriodStart: new Date('2026-08-01T00:00:00Z'),
          currentPeriodEnd: new Date('2026-09-01T00:00:00Z'),
          currentPaymentCode: 'STVWEB01',
        },
      } as any)

      vi.mocked(prisma.platformInvoice.findMany).mockResolvedValue([
        {
          id: 'pinv_web_1',
          amount: 399000,
          currency: 'VND',
          status: 'PAID',
          planTier: 'STARTER',
          marketingPlanName: 'STUVIN Studio Starter Plan - 1 Month',
          paymentCode: 'STVWEB01',
          provider: 'SEPAY',
          createdAt: new Date('2026-08-01T00:00:00Z'),
          dueAt: new Date('2026-08-08T00:00:00Z'),
          paidAt: new Date('2026-08-01T01:00:00Z'),
        } as any,
      ])

      const req = new NextRequest('http://localhost:4000/api/billing', { method: 'GET' })
      const res = await billingOverviewGET(req)
      expect(res.status).toBe(200)
      const data = await res.json()

      expect(data.organization.planTier).toBe('STARTER')
      expect(data.subscription.id).toBe('psub_1')
      expect(data.subscription.currentPaymentCode).toBe('STVWEB01')
      expect(data.billingHistory.length).toBe(1)
      expect(data.billingHistory[0].paymentCode).toBe('STVWEB01')

      // Legacy subscription table is NEVER queried
      expect(prisma.subscription.findUnique).not.toHaveBeenCalled()
    })
  })

  describe('POST /api/billing/upgrade', () => {
    it('handles idempotent re-upgrade when already active on requested tier', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: 'org_canonical_web_test',
        name: 'Canonical Web Studio',
        planTier: 'SCALE',
        platformSubscription: {
          id: 'psub_scale',
          planTier: 'SCALE',
          status: 'ACTIVE',
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(Date.now() + 864000000),
          currentPaymentCode: 'STVSCALE1',
        },
      } as any)

      const req = new NextRequest('http://localhost:4000/api/billing/upgrade', {
        method: 'POST',
        body: JSON.stringify({ planId: 'scale', tier: 'SCALE' }),
      })

      const res = await upgradePOST(req)
      expect(res.status).toBe(200)
      const data = await res.json()

      expect(data.success).toBe(true)
      expect(data.planTier).toBe('SCALE')
      expect(data.message).toBe('Plan already active')
      expect(prisma.platformInvoice.create).not.toHaveBeenCalled()
      expect(prisma.subscription.upsert).not.toHaveBeenCalled()
    })

    it('upgrades to FREE tier without creating invoices or touching legacy Subscription', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: 'org_canonical_web_test',
        name: 'Canonical Web Studio',
        planTier: 'PRO',
        platformSubscription: null,
      } as any)

      vi.mocked(prisma.platformSubscription.upsert).mockResolvedValue({
        id: 'psub_free_now',
        planTier: 'FREE',
        status: 'ACTIVE',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
      } as any)

      const req = new NextRequest('http://localhost:4000/api/billing/upgrade', {
        method: 'POST',
        body: JSON.stringify({ planId: 'free', tier: 'FREE' }),
      })

      const res = await upgradePOST(req)
      expect(res.status).toBe(200)
      const data = await res.json()

      expect(data.success).toBe(true)
      expect(data.planTier).toBe('FREE')
      expect(data.invoice).toBeNull()

      expect(prisma.platformSubscription.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { organizationId: 'org_canonical_web_test' },
          create: expect.objectContaining({ planTier: 'FREE', status: 'ACTIVE' }),
          update: expect.objectContaining({ planTier: 'FREE', status: 'ACTIVE' }),
        }),
      )
      expect(prisma.organization.update).toHaveBeenCalledWith({
        where: { id: 'org_canonical_web_test' },
        data: { planTier: 'FREE' },
      })
      expect(prisma.platformInvoice.create).not.toHaveBeenCalled()
      expect(prisma.subscription.upsert).not.toHaveBeenCalled()
    })
  })
})
