import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { StudioSubscriptionService, buildVietQRUrl } from '../src/studio-subscription.service'

const { mockPrisma } = vi.hoisted(() => {
  const mockPrisma = {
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
    $transaction: vi.fn(async (cb: any) => cb(mockPrisma)),
  }
  return { mockPrisma }
})

vi.mock('@stuvin/db', () => ({
  prisma: mockPrisma,
  platformPrisma: mockPrisma,
  withTenantContext: vi.fn(async (_orgId, fn) => fn(mockPrisma)),
  Prisma: {
    Decimal: class {
      val: any
      constructor(val: any) { this.val = val }
      toString() { return String(this.val) }
    },
  },
}))

describe('StudioSubscriptionService Canonical Platform Unit Tests (Gate R2)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('VIETQR_BANK_ID', 'MB')
    vi.stubEnv('VIETQR_ACCOUNT_NUMBER', '9988776655')
    vi.stubEnv('VIETQR_ACCOUNT_NAME', 'STUVIN TEST ACCOUNT')
    mockPrisma.platformInvoice.findMany.mockResolvedValue([])
  })

  afterEach(() => vi.unstubAllEnvs())

  it('requires a configured platform bank account before generating a payment QR', () => {
    expect(buildVietQRUrl({ amount: 100000, paymentCode: 'STVTEST123' })).toContain('MB-9988776655')
    vi.stubEnv('VIETQR_ACCOUNT_NUMBER', '')
    expect(() => buildVietQRUrl({ amount: 100000, paymentCode: 'STVTEST123' })).toThrow('PLATFORM_VIETQR_ACCOUNT_NOT_CONFIGURED')
  })

  describe('getBillingOverview', () => {
    it('returns null if organization not found', async () => {
      mockPrisma.organization.findUnique.mockResolvedValue(null)

      const result = await StudioSubscriptionService.getBillingOverview('org_nonexistent')
      expect(result).toBeNull()
    })

    it('returns structured billing overview with canonical PlatformSubscription and PlatformInvoice', async () => {
      mockPrisma.organization.findUnique.mockResolvedValue({
        id: 'org_1',
        name: 'Yoga Studio',
        slug: 'yoga',
        planTier: 'STARTER',
        currency: 'VND',
        settings: {
          billing: {
            card: { last4: '4242', brand: 'VISA' },
          },
        },
        platformSubscription: {
          id: 'psub_1',
          planTier: 'STARTER',
          billingCycle: 'MONTHLY',
          status: 'ACTIVE',
          currentPeriodStart: new Date('2026-08-01T00:00:00Z'),
          currentPeriodEnd: new Date('2026-09-01T00:00:00Z'),
          currentPaymentCode: 'STV1234567',
        },
      })

      mockPrisma.platformInvoice.findMany.mockResolvedValue([
        {
          id: 'pinv_1',
          amount: 399000,
          currency: 'VND',
          status: 'PAID',
          planTier: 'STARTER',
          marketingPlanName: 'STUVIN Studio Starter Plan - 1 Month',
          paymentCode: 'STV1234567',
          provider: 'SEPAY',
          createdAt: new Date('2026-08-01T00:00:00Z'),
          dueAt: new Date('2026-08-08T00:00:00Z'),
          paidAt: new Date('2026-08-01T01:00:00Z'),
        },
      ])

      const result = await StudioSubscriptionService.getBillingOverview('org_1')
      expect(result).not.toBeNull()
      expect(result?.organization.planTier).toBe('STARTER')
      expect(result?.subscription?.planTier).toBe('STARTER')
      expect(result?.subscription?.currentPaymentCode).toBe('STV1234567')
      expect(result?.billingHistory.length).toBe(1)
      expect(result?.billingHistory[0]?.paymentCode).toBe('STV1234567')
      expect(result?.billingHistory[0]?.status).toBe('PAID')
      expect(mockPrisma.subscription.findUnique).not.toHaveBeenCalled()
    })

    it('uses the configured bank for pending invoices and never supplies a fallback QR', async () => {
      mockPrisma.organization.findUnique.mockResolvedValue({
        id: 'org_1', name: 'Yoga Studio', slug: 'yoga', planTier: 'STARTER', currency: 'VND',
        settings: {}, createdAt: new Date(), platformSubscription: null,
      })
      mockPrisma.platformInvoice.findMany.mockResolvedValue([{ id: 'pinv_pending', amount: 399000,
        currency: 'VND', status: 'PENDING', planTier: 'STARTER', marketingPlanName: null,
        paymentCode: 'STV1234567', provider: 'SEPAY', createdAt: new Date(), dueAt: null, paidAt: null,
      }])
      const configured = await StudioSubscriptionService.getBillingOverview('org_1')
      expect(configured?.billingHistory[0]?.qrImageUrl).toContain('MB-9988776655')
      expect(configured?.billingHistory[0]?.bankAccount).toBe('9988776655')
      expect(configured?.billingHistory[0]?.amountVND).toBe(399000)
      vi.stubEnv('VIETQR_ACCOUNT_NUMBER', '')
      const missingAccount = await StudioSubscriptionService.getBillingOverview('org_1')
      expect(missingAccount?.billingHistory[0]?.qrImageUrl).toBeNull()
      expect(missingAccount?.billingHistory[0]?.bankAccount).toBeNull()
    })
  })

  describe('saveCardOnFile', () => {
    it('saves sanitized card on file with last4 and brand without raw PAN', async () => {
      mockPrisma.organization.findUnique.mockResolvedValue({
        id: 'org_1',
        settings: {},
      })
      mockPrisma.organization.update.mockResolvedValue({})

      const res = await StudioSubscriptionService.saveCardOnFile('org_1', {
        paymentMethodId: 'pm_test_9999',
        last4: '9999',
        expMonth: '05',
        expYear: '2029',
        cardholderName: 'Jane Doe',
        brand: 'Mastercard',
      })

      expect(res).not.toBeNull()
      expect(res?.last4).toBe('9999')
      expect(res?.brand).toBe('MASTERCARD')
      expect(res?.expMonth).toBe(5)
      expect(res?.expYear).toBe(2029)
      expect(mockPrisma.organization.update).toHaveBeenCalled()
    })
  })

  describe('processTierUpgrade', () => {
    it('returns alreadyActive if PlatformSubscription is already active for target tier', async () => {
      mockPrisma.organization.findUnique.mockResolvedValue({
        id: 'org_1',
        name: 'Studio',
        planTier: 'PRO',
        platformSubscription: {
          id: 'psub_pro',
          planTier: 'PRO',
          status: 'ACTIVE',
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(Date.now() + 864000000),
          currentPaymentCode: 'STVPRO123',
        },
      })

      const res = await StudioSubscriptionService.processTierUpgrade('org_1', {
        planId: 'pro',
        tier: 'PRO',
      })

      expect(res?.alreadyActive).toBe(true)
      expect(res?.planTier).toBe('PRO')
      expect(mockPrisma.platformInvoice.create).not.toHaveBeenCalled()
      expect(mockPrisma.subscription.upsert).not.toHaveBeenCalled()
    })

    it('generates canonical PlatformInvoice and paymentCode when upgrading to paid tier without activating prematurely', async () => {
      mockPrisma.organization.findUnique.mockResolvedValue({
        id: 'org_1',
        name: 'Studio',
        planTier: 'STARTER',
        platformSubscription: {
          id: 'psub_starter',
          planTier: 'STARTER',
          status: 'ACTIVE',
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
          currentPaymentCode: 'STVSTART1',
        },
      })

      mockPrisma.platformSubscription.findUnique.mockResolvedValue({
        id: 'psub_starter',
        planTier: 'STARTER',
        status: 'ACTIVE',
      })

      mockPrisma.platformSubscription.update.mockResolvedValue({
        id: 'psub_starter',
        planTier: 'STARTER',
        pendingPlanTier: 'PRO',
        status: 'ACTIVE',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
        currentPaymentCode: 'STVABCDEFG',
      })

      mockPrisma.platformInvoice.create.mockResolvedValue({
        id: 'pinv_new',
        status: 'PENDING',
        amount: 799000,
        currency: 'VND',
        planTier: 'PRO',
        marketingPlanName: 'STUVIN Studio Pro Plan - 1 Month',
        createdAt: new Date(),
      })

      mockPrisma.organization.update.mockResolvedValue({})

      const res = await StudioSubscriptionService.processTierUpgrade('org_1', {
        planId: 'pro',
        tier: 'PRO',
      })

      expect(res?.alreadyActive).toBe(false)
      // CRITICAL INVARIANT: Effective tier remains STARTER until paid!
      expect(res?.planTier).toBe('STARTER')
      expect(res?.pendingPlanTier).toBe('PRO')
      expect(res?.invoice?.status).toBe('PENDING')
      expect(res?.invoice?.paymentCode).toMatch(/^STV[A-Z0-9]{7}$/)
      expect(res?.qrImageUrl).toContain('vietqr.io')
      expect(res?.transferInstructions).toContain(res?.invoice?.paymentCode)

      // CERTIFY: Canonical models updated
      expect(mockPrisma.platformSubscription.update).toHaveBeenCalled()
      expect(mockPrisma.platformInvoice.create).toHaveBeenCalled()
      expect(mockPrisma.organization.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'org_1' },
          data: { planTier: 'STARTER' }, // Remains STARTER!
        }),
      )

      // CERTIFY: Legacy Subscription NEVER written to
      expect(mockPrisma.subscription.upsert).not.toHaveBeenCalled()
      expect(mockPrisma.subscription.create).not.toHaveBeenCalled()
    })

    it('activates FREE tier immediately without generating an invoice', async () => {
      mockPrisma.organization.findUnique.mockResolvedValue({
        id: 'org_free',
        name: 'Free Studio',
        planTier: 'STARTER',
        platformSubscription: null,
      })

      mockPrisma.platformSubscription.upsert.mockResolvedValue({
        id: 'psub_free',
        planTier: 'FREE',
        status: 'ACTIVE',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
      })

      mockPrisma.organization.update.mockResolvedValue({})

      const res = await StudioSubscriptionService.processTierUpgrade('org_free', {
        planId: 'free',
        tier: 'FREE',
      })

      expect(res?.alreadyActive).toBe(false)
      expect(res?.planTier).toBe('FREE')
      expect(res?.invoice).toBeNull()

      expect(mockPrisma.platformSubscription.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { organizationId: 'org_free' },
          create: expect.objectContaining({ planTier: 'FREE', status: 'ACTIVE' }),
          update: expect.objectContaining({ planTier: 'FREE', status: 'ACTIVE' }),
        }),
      )
      expect(mockPrisma.platformInvoice.create).not.toHaveBeenCalled()
      expect(mockPrisma.subscription.upsert).not.toHaveBeenCalled()
    })
  })
})
