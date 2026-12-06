import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { prisma } from '@stuvin/db'

vi.mock('@/lib/tenant', () => ({
  requireTenant: vi.fn(async () => ({
    organizationId: 'org_legacy_test',
    slug: 'legacy-studio',
  })),
}))

vi.mock('next/headers', () => ({
  headers: vi.fn().mockResolvedValue(new Headers()),
}))

vi.mock('@stuvin/auth', () => ({
  auth: {
    api: {
      getSession: vi.fn(async () => ({
        user: { id: 'usr_owner_1', role: 'OWNER', email: 'owner@studio.com' },
      })),
    },
  },
  requirePermission: vi.fn().mockResolvedValue(true),
  resolveEffectivePlanTier: vi.fn((org) => org?.platformSubscription?.planTier ?? org?.planTier ?? 'FREE'),
  ForbiddenError: class ForbiddenError extends Error {},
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
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
      update: vi.fn(),
    },
    subscription: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    emailDeliveryLog: {
      create: vi.fn().mockResolvedValue({ id: 'log_1' }),
      update: vi.fn().mockResolvedValue({ id: 'log_1' }),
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

import { POST as payInvoicePOST } from '../app/api/billing/invoices/[id]/pay/route.ts'
import { POST as upgradePOST } from '../app/api/billing/upgrade/route.ts'

describe('Legacy Split-Brain Mutation Containment & Canonical Cutover (Gate R2)', () => {
  beforeEach(() => {
    process.env.VIETQR_BANK_ID = '970422'
    process.env.VIETQR_ACCOUNT_NUMBER = '0123456789'
    process.env.VIETQR_ACCOUNT_NAME = 'STUVIN'
    vi.clearAllMocks()
  })

  describe('POST /api/billing/invoices/[id]/pay', () => {
    it('cannot self-settle a pending canonical invoice in development', async () => {
      vi.mocked(prisma.platformInvoice.findFirst).mockResolvedValueOnce({
        id: 'pinv_pending_1',
        organizationId: 'org_legacy_test',
        status: 'PENDING',
        amount: 799000,
      } as any)
      vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({
        id: 'org_legacy_test',
        settings: { billing: { history: [] } },
      } as any)

      const req = new NextRequest('http://localhost:4000/api/billing/invoices/pinv_pending_1/pay', {
        method: 'POST',
      })
      const res = await payInvoicePOST(req, { params: Promise.resolve({ id: 'pinv_pending_1' }) })

      expect(res.status).toBe(400)
      expect((await res.json()).code).toBe('PAYMENT_GATEWAY_REQUIRED')
      expect(prisma.platformInvoice.update).not.toHaveBeenCalled()
    })

    it('strictly forbids client self-settlement of unpaid invoices (returns 400 PAYMENT_GATEWAY_REQUIRED)', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValueOnce({
        id: 'org_legacy_test',
        settings: {
          billing: {
            history: [
              { id: 'inv_unpaid_1', status: 'PENDING', amountVND: 799000 },
            ],
          },
        },
      } as any)

      const req = new NextRequest('http://localhost:4000/api/billing/invoices/inv_unpaid_1/pay', {
        method: 'POST',
      })

      const res = await payInvoicePOST(req, { params: Promise.resolve({ id: 'inv_unpaid_1' }) })
      expect(res.status).toBe(400)
      const json = await res.json()
      expect(json.error).toBe('MANUAL_CLIENT_SETTLEMENT_FORBIDDEN')
      expect(json.code).toBe('PAYMENT_GATEWAY_REQUIRED')

      // Assert that DB was NOT updated to mark PAID
      expect(prisma.organization.update).not.toHaveBeenCalled()
      expect(prisma.subscription.updateMany).not.toHaveBeenCalled()
    })
  })

  describe('POST /api/billing/upgrade', () => {
    it('routes web upgrades to canonical PlatformSubscription and PlatformInvoice without writing to legacy Subscription', async () => {
      vi.mocked(prisma.organization.findUnique).mockResolvedValue({
        id: 'org_legacy_test',
        name: 'Legacy Studio',
        planTier: 'STARTER',
        locale: 'vi',
        platformSubscription: null,
      } as any)

      vi.mocked(prisma.platformSubscription.findUnique).mockResolvedValue(null)
      vi.mocked(prisma.platformSubscription.create).mockResolvedValue({
        id: 'psub_canonical_upgraded',
        planTier: 'FREE',
        pendingPlanTier: 'PRO',
        status: 'ACTIVE',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
        currentPaymentCode: 'STVTEST99',
      } as any)
      vi.mocked(prisma.platformSubscription.update).mockResolvedValue({
        id: 'psub_canonical_upgraded',
        planTier: 'FREE',
        pendingPlanTier: 'PRO',
        status: 'ACTIVE',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
        currentPaymentCode: 'STVTEST99',
      } as any)

      vi.mocked(prisma.platformInvoice.create).mockResolvedValueOnce({
        id: 'pinv_canonical_upgraded',
        amount: 799000,
        currency: 'VND',
        status: 'PENDING',
        planTier: 'PRO',
        marketingPlanName: 'STUVIN Studio Pro Plan - 1 Month',
        paymentCode: 'STVTEST99',
        createdAt: new Date(),
      } as any)

      const req = new NextRequest('http://localhost:4000/api/billing/upgrade', {
        method: 'POST',
        body: JSON.stringify({
          planId: 'pro',
          tier: 'PROFESSIONAL',
        }),
      })

      const res = await upgradePOST(req)
      expect(res.status).toBe(200)
      const json = await res.json()

      // CERTIFY: Canonical response received
      expect(json.success).toBe(true)
      expect(json.pendingPlanTier).toBe('PRO')
      expect(json.invoice.status).toBe('PENDING')
      expect(json.invoice.paymentCode).toMatch(/^STV/)
      expect(json.qrImageUrl).toContain('vietqr.io')

      // CERTIFY: Platform models updated
      expect(prisma.platformSubscription.create).toHaveBeenCalled()
      expect(prisma.platformInvoice.create).toHaveBeenCalled()
      expect(prisma.organization.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'org_legacy_test' },
          data: { planTier: 'FREE' },
        }),
      )

      // STRICT CONTAINMENT: Legacy subscription table NEVER touched
      expect(prisma.subscription.upsert).not.toHaveBeenCalled()
      expect(prisma.subscription.create).not.toHaveBeenCalled()
      expect(prisma.subscription.update).not.toHaveBeenCalled()
      expect(prisma.subscription.updateMany).not.toHaveBeenCalled()
    })
  })
})
