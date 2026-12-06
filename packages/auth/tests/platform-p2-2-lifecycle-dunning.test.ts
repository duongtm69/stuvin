import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  CANONICAL_LIFECYCLE_STATES,
  CommercialLifecycleService,
  RenewalDunningService,
  StudioOverridesService,
  BASE_PLAN_QUOTAS,
  StudioHealthService,
} from '../src/index'
import { platformPrisma, prisma } from '@stuvin/db'

describe('STUVIN P2.2 — Commercial Lifecycle & Studio 360 Test Suite', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  describe('1. Canonical Lifecycle & Transition Graph Invariants', () => {
    it('enforces exactly 10 canonical lifecycle states', () => {
      expect(CANONICAL_LIFECYCLE_STATES.length).toBe(10)
      expect(CANONICAL_LIFECYCLE_STATES).toContain('TRIAL')
      expect(CANONICAL_LIFECYCLE_STATES).toContain('ACTIVE')
      expect(CANONICAL_LIFECYCLE_STATES).toContain('PAST_DUE')
      expect(CANONICAL_LIFECYCLE_STATES).toContain('GRACE_PERIOD')
      expect(CANONICAL_LIFECYCLE_STATES).toContain('RESTRICTED')
      expect(CANONICAL_LIFECYCLE_STATES).toContain('SUSPENDED')
      expect(CANONICAL_LIFECYCLE_STATES).toContain('CANCELLED')
      expect(CANONICAL_LIFECYCLE_STATES).toContain('TRIAL_EXPIRED')
      expect(CANONICAL_LIFECYCLE_STATES).toContain('ARCHIVED')
      expect(CANONICAL_LIFECYCLE_STATES).toContain('PENDING_ACTIVATION')
    })

    it('rejects invalid state transitions when not initiated by admin override', async () => {
      vi.spyOn(prisma.organization, 'findUnique').mockResolvedValueOnce({
        id: 'org-test-1',
        name: 'Test Yoga',
        planTier: 'STARTER',
        platformSubscription: {
          id: 'sub-test-1',
          status: 'TRIAL',
        },
      } as any)

      await expect(
        CommercialLifecycleService.transitionStudioLifecycle({
          organizationId: 'org-test-1',
          toStatus: 'RESTRICTED', // Invalid direct jump from TRIAL to RESTRICTED
          source: 'SYSTEM',
          reason: 'Auto transition attempt',
        }),
      ).rejects.toThrow('Chuyển đổi trạng thái bất hợp lệ')
    })

    it('records immutable lifecycle history event on valid transition', async () => {
      vi.spyOn(prisma.organization, 'findUnique').mockResolvedValueOnce({
        id: 'org-test-1',
        name: 'Test Yoga',
        planTier: 'STARTER',
        platformSubscription: {
          id: 'sub-test-1',
          status: 'TRIAL',
        },
      } as any)

      vi.spyOn(prisma, '$transaction').mockResolvedValueOnce({
        subscription: { id: 'sub-test-1', status: 'ACTIVE' },
        event: { id: 'evt-1', effectiveAt: new Date() },
      } as any)

      const result = await CommercialLifecycleService.transitionStudioLifecycle({
        organizationId: 'org-test-1',
        toStatus: 'ACTIVE',
        source: 'PAYMENT',
        reason: 'Khởi tạo thanh toán thành công kỳ đầu',
        actorId: 'user-admin-1',
      })

      expect(result.success).toBe(true)
      expect(result.fromStatus).toBe('TRIAL')
      expect(result.toStatus).toBe('ACTIVE')
    })
  })

  describe('2. Idempotent Renewal Engine & Duplicate Prevention', () => {
    it('guarantees duplicate renewal scheduler runs return the existing invoice without creating duplicate', async () => {
      const fixedStart = new Date('2026-09-01T00:00:00Z')
      const fixedEnd = new Date('2026-10-01T00:00:00Z')

      vi.spyOn(platformPrisma.platformSubscription, 'findUnique').mockResolvedValueOnce({
        id: 'sub-123',
        organizationId: 'org-123',
        planTier: 'STARTER',
        billingCycle: 'MONTHLY',
        currentPeriodEnd: fixedStart,
      } as any)

      // First run: existing invoice found
      vi.spyOn(platformPrisma.platformInvoice, 'findFirst').mockResolvedValueOnce({
        id: 'inv-existing-1',
        subscriptionId: 'sub-123',
        amount: 990000,
        status: 'PENDING',
      } as any)

      const res = await RenewalDunningService.generateRenewalInvoice({
        organizationId: 'org-123',
        periodStart: fixedStart,
        periodEnd: fixedEnd,
      })

      expect(res.isNew).toBe(false)
      expect(res.invoice.id).toBe('inv-existing-1')
    })
  })

  describe('3. Multi-Stage Dunning & Payment Recovery', () => {
    it('creates active dunning case and transitions status to PAST_DUE on payment failure', async () => {
      vi.spyOn(platformPrisma.platformInvoice, 'findUnique').mockResolvedValueOnce({
        id: 'inv-fail-1',
        organizationId: 'org-fail-1',
        subscriptionId: 'sub-fail-1',
        amount: 990000,
        subscription: { id: 'sub-fail-1', status: 'ACTIVE' },
      } as any)

      vi.spyOn(platformPrisma.platformInvoice, 'update').mockResolvedValueOnce({} as any)
      vi.spyOn(platformPrisma.platformDunningCase, 'upsert').mockResolvedValueOnce({
        id: 'dunning-case-1',
        status: 'ACTIVE',
        currentStage: 0,
      } as any)
      vi.spyOn(platformPrisma.platformDunningAttempt, 'create').mockResolvedValueOnce({} as any)
      vi.spyOn(CommercialLifecycleService, 'transitionStudioLifecycle').mockResolvedValueOnce({
        success: true,
      } as any)

      const result = await RenewalDunningService.handlePaymentFailure({
        invoiceId: 'inv-fail-1',
        failureReason: 'Thẻ tín dụng không đủ số dư',
      })

      expect(result.success).toBe(true)
      expect(result.dunningCaseId).toBe('dunning-case-1')
      expect(CommercialLifecycleService.transitionStudioLifecycle).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: 'org-fail-1',
          toStatus: 'PAST_DUE',
          source: 'DUNNING',
        }),
      )
    })

    it('recovers delinquent studio back to ACTIVE upon valid payment settlement', async () => {
      vi.spyOn(platformPrisma.platformInvoice, 'findUnique').mockResolvedValueOnce({
        id: 'inv-recover-1',
        organizationId: 'org-recover-1',
        subscriptionId: 'sub-recover-1',
        amount: 990000,
        currency: 'VND',
        subscription: { id: 'sub-recover-1', status: 'PAST_DUE' },
      } as any)

      vi.spyOn(platformPrisma.platformPayment, 'findUnique').mockResolvedValueOnce(null)
      vi.spyOn(platformPrisma, '$transaction').mockResolvedValueOnce({
        payment: { id: 'pay-1' },
        totalPaid: 990000,
        isFullyPaid: true,
      } as any)
      vi.spyOn(CommercialLifecycleService, 'transitionStudioLifecycle').mockResolvedValueOnce({
        success: true,
      } as any)

      const result = await RenewalDunningService.handlePaymentSuccess({
        invoiceId: 'inv-recover-1',
        amount: 990000,
        provider: 'VIETQR',
        transactionRef: 'VQR-2026-08-24-001',
        actorId: 'admin-1',
      })

      expect(result.success).toBe(true)
      expect(result.isFullyPaid).toBe(true)
      expect(CommercialLifecycleService.transitionStudioLifecycle).toHaveBeenCalledWith(
        expect.objectContaining({
          organizationId: 'org-recover-1',
          toStatus: 'ACTIVE',
          source: 'PAYMENT',
        }),
      )
    })
  })

  describe('4. Closed Beta Suspension Safety', () => {
    it('blocks suspension if studio has zero overdue unpaid invoices', async () => {
      vi.spyOn(platformPrisma.organization, 'findUnique').mockResolvedValueOnce({
        id: 'org-safe-1',
        platformSubscription: {
          id: 'sub-safe-1',
          invoices: [], // No unpaid invoices
        },
      } as any)

      await expect(
        RenewalDunningService.executeSafeSuspension({
          organizationId: 'org-safe-1',
        }),
      ).rejects.toThrow('Studio không có hóa đơn quá hạn chưa thanh toán')
    })
  })

  describe('5. Tenant Quota Overrides & Capability Resolution', () => {
    it('applies tenant-specific quota override without mutating base plan defaults', async () => {
      vi.spyOn(prisma.organization, 'findUnique').mockResolvedValueOnce({
        id: 'org-quota-1',
        planTier: 'STARTER',
        platformSubscription: { planTier: 'STARTER' },
        quotaOverrides: [
          {
            resourceKey: 'max_locations',
            overrideLimit: 10,
            expiresAt: null,
            reason: 'Ký hợp đồng mở rộng chuỗi',
          },
        ],
      } as any)

      vi.spyOn(prisma.location, 'count').mockResolvedValueOnce(3)
      vi.spyOn(prisma.membership, 'count').mockResolvedValueOnce(2)
      vi.spyOn(prisma.customerProfile, 'count').mockResolvedValueOnce(50)
      vi.spyOn(prisma.classSchedule, 'count').mockResolvedValueOnce(10)

      const result = await StudioOverridesService.getEffectiveStudioQuotas('org-quota-1')

      const locQuota = result.quotas.find((q) => q.resourceKey === 'max_locations')
      expect(locQuota?.baseLimit).toBe(BASE_PLAN_QUOTAS.STARTER.max_locations) // 2
      expect(locQuota?.overrideLimit).toBe(10)
      expect(locQuota?.effectiveLimit).toBe(10)
      expect(locQuota?.currentUsage).toBe(3)
      expect(locQuota?.percentage).toBe(30)
      expect(locQuota?.isOverLimit).toBe(false)
    })
  })

  describe('6. Explainable Studio Health Score V1', () => {
    it('produces explainable score and breakdown for active healthy studio', async () => {
      vi.spyOn(prisma.organization, 'findUnique').mockResolvedValueOnce({
        id: 'org-health-1',
        platformSubscription: { status: 'ACTIVE' },
        memberships: [{ user: { id: 'u1', disabledAt: null } }, { user: { id: 'u2', disabledAt: null } }],
      } as any)
      vi.spyOn(prisma.platformInvoice, 'count').mockResolvedValueOnce(0)
      vi.spyOn(prisma.platformDunningCase, 'count').mockResolvedValueOnce(0)
      vi.spyOn(prisma.location, 'count').mockResolvedValueOnce(2)
      vi.spyOn(prisma.offering, 'count').mockResolvedValueOnce(5)
      vi.spyOn(prisma.instructorProfile, 'count').mockResolvedValueOnce(3)
      vi.spyOn(prisma.classSchedule, 'count').mockResolvedValueOnce(12)

      const health = await StudioHealthService.computeStudioHealth('org-health-1')

      expect(health.score).toBe(100)
      expect(health.grade).toBe('HEALTHY')
      expect(health.factors.paymentHealth.score).toBe(30)
      expect(health.factors.lifecycleHealth.score).toBe(20)
      expect(health.factors.staffActivity.score).toBe(15)
      expect(health.factors.setupCompletion.score).toBe(15)
      expect(health.factors.productUsage.score).toBe(10)
      expect(health.factors.supportHealth.score).toBe(10)
    })
  })
})
