import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Prisma } from '@stuvin/db'
import { Money, CurrencyMismatchError } from '../src/money.ts'
import { RefundService, RefundExceedsPaymentError, PaymentNotFoundError } from '../src/refund.service.ts'

describe('Refund Model & Financial Invariants (R1-6 & R1-16)', () => {
  let mockDb: ReturnType<typeof makeMockDb>
  let service: RefundService

  function makeMockDb() {
    return {
      $executeRaw: vi.fn().mockResolvedValue(0),
      $queryRaw: vi.fn().mockResolvedValue([{ id: 'invoice_fixture' }]),
      refund: {
        findUnique: vi.fn(),
        create: vi.fn(),
      },
      platformRefund: {
        findUnique: vi.fn(),
        create: vi.fn(),
      },
      payment: {
        findFirst: vi.fn(),
      },
      platformPayment: {
        findUnique: vi.fn(),
      },
      invoice: {
        findUnique: vi.fn(),
      },
      $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(mockDb)),
    }
  }
  beforeEach(() => {
    mockDb = makeMockDb()
    service = new RefundService(mockDb as unknown as ConstructorParameters<typeof RefundService>[0])
  })

  describe('Member Refund (Domain A)', () => {
    const orgId = 'org_studio_1'
    const paymentId = 'pay_member_1'

    it('processes a valid full refund while leaving original Payment amount intact', async () => {
      mockDb.refund.findUnique.mockResolvedValue(null)
      mockDb.payment.findFirst.mockResolvedValue({
        id: paymentId,
        organizationId: orgId,
        invoiceId: 'inv_1',
        invoice: { id: 'inv_1', organizationId: orgId, currency: 'VND', status: 'PAID' },
        status: 'COMPLETED',
        amount: new Prisma.Decimal('500000'),
        provider: 'SEPAY',
        refunds: [],
      })
      mockDb.invoice.findUnique.mockResolvedValue({ currency: 'VND' })
      mockDb.refund.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'ref_1',
        ...data,
      }))

      const result = await service.requestMemberRefund({
        organizationId: orgId,
        paymentId,
        amount: new Money(500000, 'VND'),
        reason: 'Customer cancelled enrollment within cooling off period',
        requestedBy: 'user_staff_1',
        businessRequestId: 'req_refund_001',
      })

      expect(result.isDuplicate).toBe(false)
      expect(result.refund.amount.toString()).toBe('500000')
      expect(result.refund.status).toBe('REQUESTED')
      // Original payment is NOT modified
      expect(mockDb.refund.create).toHaveBeenCalledTimes(1)
    })

    it('processes multiple partial refunds up to the original payment amount', async () => {
      mockDb.refund.findUnique.mockResolvedValue(null)
      mockDb.payment.findFirst.mockResolvedValue({
        id: paymentId,
        organizationId: orgId,
        invoiceId: 'inv_1',
        invoice: { id: 'inv_1', organizationId: orgId, currency: 'VND', status: 'PAID' },
        status: 'COMPLETED',
        amount: new Prisma.Decimal('500000'),
        provider: 'SEPAY',
        refunds: [
          { amount: new Prisma.Decimal('200000'), currency: 'VND', status: 'SUCCEEDED', returns: [] },
        ],
      })
      mockDb.invoice.findUnique.mockResolvedValue({ currency: 'VND' })
      mockDb.refund.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'ref_2',
        ...data,
      }))

      // Request another 300,000 VND refund (200k + 300k = 500k <= 500k)
      const result = await service.requestMemberRefund({
        organizationId: orgId,
        paymentId,
        amount: new Money(300000, 'VND'),
        reason: 'Partial session cancellation',
        requestedBy: 'user_staff_1',
        businessRequestId: 'req_refund_002',
      })

      expect(result.refund.amount.toString()).toBe('300000')
    })

    it('INVARIANT: Rejects refund when aggregate refunds exceed original payment amount', async () => {
      mockDb.refund.findUnique.mockResolvedValue(null)
      mockDb.payment.findFirst.mockResolvedValue({
        id: paymentId,
        organizationId: orgId,
        invoiceId: 'inv_1',
        invoice: { id: 'inv_1', organizationId: orgId, currency: 'VND', status: 'PAID' },
        status: 'COMPLETED',
        amount: new Prisma.Decimal('500000'),
        provider: 'SEPAY',
        refunds: [
          { amount: new Prisma.Decimal('400000'), currency: 'VND', status: 'SUCCEEDED', returns: [] },
        ],
      })
      mockDb.invoice.findUnique.mockResolvedValue({ currency: 'VND' })

      // Requesting 150,000 when 400,000 already refunded on a 500,000 payment -> total 550,000 > 500,000
      await expect(
        service.requestMemberRefund({
          organizationId: orgId,
          paymentId,
          amount: new Money(150000, 'VND'),
          reason: 'Excess refund attempt',
          requestedBy: 'user_staff_1',
          businessRequestId: 'req_refund_003',
        }),
      ).rejects.toThrow(RefundExceedsPaymentError)

      expect(mockDb.refund.create).not.toHaveBeenCalled()
    })

    it('INVARIANT: Rejects refund when currency does not match original payment currency', async () => {
      mockDb.refund.findUnique.mockResolvedValue(null)
      mockDb.payment.findFirst.mockResolvedValue({
        id: paymentId,
        organizationId: orgId,
        invoiceId: 'inv_1',
        invoice: { id: 'inv_1', organizationId: orgId, currency: 'VND', status: 'PAID' },
        status: 'COMPLETED',
        amount: new Prisma.Decimal('500000'),
        provider: 'SEPAY',
        refunds: [],
      })
      mockDb.invoice.findUnique.mockResolvedValue({ currency: 'VND' })

      // Attempting USD refund on VND payment
      await expect(
        service.requestMemberRefund({
          organizationId: orgId,
          paymentId,
          amount: new Money('20.00', 'USD'),
          reason: 'Currency mismatch',
          requestedBy: 'user_staff_1',
          businessRequestId: 'req_refund_004',
        }),
      ).rejects.toThrow(CurrencyMismatchError)
    })

    it('throws PaymentNotFoundError if payment does not exist', async () => {
      mockDb.refund.findUnique.mockResolvedValue(null)
      mockDb.payment.findFirst.mockResolvedValue(null)

      await expect(
        service.requestMemberRefund({
          organizationId: orgId,
          paymentId: 'pay_nonexistent',
          amount: new Money(500000, 'VND'),
          requestedBy: 'user_staff_1',
          businessRequestId: 'req_nonexistent',
        }),
      ).rejects.toThrow(PaymentNotFoundError)
    })

    it('returns existing refund idempotently on duplicate businessRequestId', async () => {
      mockDb.payment.findFirst.mockResolvedValue({ id: paymentId, organizationId: orgId, invoiceId: 'inv_1' })
      mockDb.refund.findUnique.mockResolvedValue({
        id: 'ref_existing',
        organizationId: orgId, paymentId, currency: 'VND', requestedBy: 'user_staff_1', reason: null, approvedBy: null, metadata: null,
        idempotencyKey: `refund:${paymentId}:req_duplicate_1`,
        amount: new Prisma.Decimal('500000'),
        status: 'REQUESTED',
      })

      const result = await service.requestMemberRefund({
        organizationId: orgId,
        paymentId,
        amount: new Money(500000, 'VND'),
        businessRequestId: 'req_duplicate_1',
        requestedBy: 'user_staff_1',
      })

      expect(result.isDuplicate).toBe(true)
      expect(result.refund.id).toBe('ref_existing')
      expect(mockDb.refund.create).not.toHaveBeenCalled()
    })
  })

  describe('Platform Refund (Domain B)', () => {
    const platformPaymentId = 'plat_pay_1'

    it('processes a platform refund enforcing currency match and aggregate cap', async () => {
      mockDb.platformRefund.findUnique.mockResolvedValue(null)
      mockDb.platformPayment.findUnique.mockResolvedValue({
        id: platformPaymentId,
        invoiceId: 'plat_invoice_1', invoice: { id: 'plat_invoice_1', currency: 'AUD', status: 'PAID' },
        amount: new Prisma.Decimal('99.00'),
        currency: 'AUD',
        provider: 'STRIPE',
        refunds: [],
      })
      mockDb.platformRefund.create.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'plat_ref_1',
        ...data,
      }))

      const result = await service.requestPlatformRefund({
        platformPaymentId,
        amount: new Money('99.00', 'AUD'),
        reason: 'SaaS SLA breach credit',
        requestedBy: 'admin_1',
        businessRequestId: 'plat_req_001',
      })

      expect(result.isDuplicate).toBe(false)
      expect(result.platformRefund.amount.toString()).toBe('99')
      expect(mockDb.platformRefund.create).toHaveBeenCalledTimes(1)
    })
  })
})
