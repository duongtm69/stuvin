import { receiptRepositoryFixture } from './helpers/receipt-repository-fixture.ts'
/**
 * finance.service.test.ts — Unit tests for FinanceService
 *
 * Tests business logic in isolation (mocked DB and adapters).
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { Invoice, Payment, PaymentProviderAccount } from '../src/finance.types.ts'
import { FinanceService } from '../src/finance.service.ts'
import { WebhookSecurityError } from '../src/finance.types.ts'
import { Prisma } from '@stuvin/db'
import { Money } from '../src/money.ts'

// ---- Helpers ----

function makeInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: 'inv_1',
    organizationId: 'org_A',
    customerProfileId: 'cust_1',
    sourceType: 'ENROLLMENT',
    sourceId: 'enr_1',
    sourceKey: 'enrollment:enr_1:activation',
    amount: new Prisma.Decimal('500000'),
    currency: 'VND',
    description: 'Học phí lớp Yoga',
    pricingSourceType: 'CLASS_SCHEDULE',
    pricingSourceId: 'cs_1',
    status: 'PENDING',
    paymentCode: 'STV7M3XPQR2A',
    dueAt: null,
    issuedAt: new Date(),
    paidAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    discountId: null,
    discountAmount: null,
    ...overrides,
  }
}

function makeAccount(overrides: Partial<PaymentProviderAccount> = {}): PaymentProviderAccount {
  return {
    id: 'ppa_1',
    organizationId: 'org_A',
    provider: 'SEPAY',
    isActive: true,
    bankAccount: '12345678',
    bankCode: 'MB',
    encryptedSecret: 'encrypted_secret',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  }
}

function makeMockInvoiceRepo(initialInvoice: Invoice | null = null) {
  let currentInv = initialInvoice
  return {
    findById: vi.fn().mockImplementation(() => Promise.resolve(currentInv ?? makeInvoice())),
    findByPaymentCode: vi.fn().mockImplementation(() => Promise.resolve(currentInv ?? makeInvoice())),
    findByPaymentCodeGlobal: vi.fn().mockImplementation(() => Promise.resolve(currentInv ?? makeInvoice())),
    findBySourceKey: vi.fn().mockImplementation(() => Promise.resolve(currentInv)),
    createWithPaymentCode: vi.fn().mockResolvedValue(makeInvoice()),
    updateStatus: vi.fn().mockImplementation((_id, status, paidAt) =>
      Promise.resolve(makeInvoice({ status, paidAt }))
    ),
    updateStatusAtomic: vi.fn().mockImplementation((id, fromStatus, toStatus, paidAt) => {
      const inv = currentInv ?? makeInvoice({ status: fromStatus })
      if (inv.status === fromStatus) {
        currentInv = makeInvoice({ ...inv, id, status: toStatus, paidAt })
        return Promise.resolve(currentInv)
      }
      return Promise.resolve(null)
    }),
    confirmPaymentAtomic: vi.fn().mockImplementation((id, paymentData) => {
      const inv = currentInv ?? makeInvoice({ status: 'PENDING' })
      if (inv.status === 'PENDING') {
        currentInv = makeInvoice({ ...inv, id, status: 'PAID', paidAt: paymentData.receivedAt })
        const payment: Payment = {
          id: 'pay_mock_1',
          organizationId: paymentData.organizationId,
          invoiceId: id,
          posOrderId: null,
          amount: new Prisma.Decimal(paymentData.amount),
          provider: paymentData.provider,
          externalTransactionId: paymentData.externalTransactionId,
          providerReferenceCode: paymentData.providerReferenceCode ?? null,
          status: 'COMPLETED',
          receivedAt: paymentData.receivedAt,
          metadata: paymentData.metadata ?? null,
          createdAt: new Date(),
        }
        return Promise.resolve({ invoice: currentInv, payment })
      }
      return Promise.resolve(null)
    }),
    cancelPendingInvoiceBySourceKey: vi.fn().mockImplementation(() => {
      const inv = currentInv
      if (inv && inv.status === 'PENDING') {
        currentInv = makeInvoice({ ...inv, status: 'CANCELLED' })
        return Promise.resolve(currentInv)
      }
      return Promise.resolve(null)
    }),
    findUnreconciledSourceKeys: vi.fn().mockResolvedValue([]),
  }
}

function makeMockPaymentRepo(exists = false) {
  return {
    existsByProviderTxId: vi.fn().mockResolvedValue(exists),
    findById: vi.fn().mockResolvedValue(null),
    findByInvoiceId: vi.fn().mockResolvedValue([]),
    create: vi.fn().mockImplementation((data) => Promise.resolve({
      id: 'pay_1',
      organizationId: data.organizationId,
      invoiceId: data.invoiceId,
      amount: new Prisma.Decimal(data.amount),
      provider: data.provider,
      externalTransactionId: data.externalTransactionId,
      providerReferenceCode: data.providerReferenceCode ?? null,
      status: 'COMPLETED',
      receivedAt: data.receivedAt,
      metadata: data.metadata ?? null,
      createdAt: new Date(),
    } as Payment)),
    updateStatus: vi.fn().mockResolvedValue(null),
  }
}

function makeMockAccountRepo(account: PaymentProviderAccount | null = makeAccount()) {
  return {
    findByBankAccount: vi.fn().mockResolvedValue(account),
    findByOrganization: vi.fn().mockResolvedValue(account),
  }
}

const ctx = { organizationId: 'org_A', userId: 'usr_1', role: 'ADMIN', permissions: [] }

// ---- Test Suite ----

describe('FinanceService', () => {
  let invoiceRepo: ReturnType<typeof makeMockInvoiceRepo>
  let paymentRepo: ReturnType<typeof makeMockPaymentRepo>
  let accountRepo: ReturnType<typeof makeMockAccountRepo>
  let mockSepayAdapter: { providerName: 'SEPAY'; verifyAndParse: ReturnType<typeof vi.fn> }
  let mockEventBus: { publish: ReturnType<typeof vi.fn>; subscribe: ReturnType<typeof vi.fn> }
  let encryptionKey: Buffer
  let service: FinanceService

  beforeEach(() => {
    invoiceRepo = makeMockInvoiceRepo()
    paymentRepo = makeMockPaymentRepo()
    accountRepo = makeMockAccountRepo()
    mockSepayAdapter = { providerName: 'SEPAY', verifyAndParse: vi.fn() }
    mockEventBus = { publish: vi.fn().mockResolvedValue(undefined), subscribe: vi.fn() }
    encryptionKey = Buffer.alloc(32) // test key (zero-filled)
    service = new FinanceService(
      invoiceRepo as never,
      paymentRepo as never,
      accountRepo as never,
      mockSepayAdapter as never,
      mockEventBus as never,
      encryptionKey,
      receiptRepositoryFixture() as never,
    )
  })

  // ---- Test 1: createInvoice from enrollment ----
  it('creates Invoice PENDING when enrollment activated with fee', async () => {
    const event = {
      type: 'class.enrollment_activated' as const,
      organizationId: 'org_A',
      actorId: 'stu_1',
      timestamp: new Date(),
      payload: {
        enrollmentId: 'enr_1',
        classScheduleId: 'cs_1',
        studentId: 'stu_1',
        organizationId: 'org_A',
        activatedAt: new Date(),
        activationReason: 'DIRECT_ENROLLMENT' as const,
        pricing: {
          amount: '500000.0000',
          currency: 'VND',
          description: 'Học phí lớp Yoga',
          pricingSourceType: 'CLASS_SCHEDULE' as const,
          pricingSourceId: 'cs_1',
        },
      },
    }
    const result = await service.handleEnrollmentActivated(event)
    expect(result).not.toBeNull()
    expect(invoiceRepo.createWithPaymentCode).toHaveBeenCalledOnce()
    expect(mockEventBus.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'finance.invoice_created' })
    )
  })

  // ---- Test 2: idempotency — same enrollment twice ----
  it('returns existing Invoice when sourceKey already exists (idempotent)', async () => {
    const existing = makeInvoice()
    invoiceRepo.findBySourceKey.mockResolvedValue(existing)
    const event = {
      type: 'class.enrollment_activated' as const,
      organizationId: 'org_A',
      actorId: 'stu_1',
      timestamp: new Date(),
      payload: {
        enrollmentId: 'enr_1',
        classScheduleId: 'cs_1',
        studentId: 'stu_1',
        organizationId: 'org_A',
        activatedAt: new Date(),
        activationReason: 'DIRECT_ENROLLMENT' as const,
        pricing: {
          amount: '500000.0000',
          currency: 'VND',
          description: 'Học phí lớp Yoga',
          pricingSourceType: 'CLASS_SCHEDULE' as const,
          pricingSourceId: 'cs_1',
        },
      },
    }
    const result = await service.handleEnrollmentActivated(event)
    expect(result?.id).toBe(existing.id)
    expect(invoiceRepo.createWithPaymentCode).not.toHaveBeenCalled()
  })

  // ---- Test 3: no pricing → skip invoice ----
  it('returns null and skips invoice when pricing is null', async () => {
    const event = {
      type: 'class.enrollment_activated' as const,
      organizationId: 'org_A',
      actorId: 'stu_1',
      timestamp: new Date(),
      payload: {
        enrollmentId: 'enr_1',
        classScheduleId: 'cs_1',
        studentId: 'stu_1',
        organizationId: 'org_A',
        activatedAt: new Date(),
        activationReason: 'DIRECT_ENROLLMENT' as const,
        pricing: null,
      },
    }
    const result = await service.handleEnrollmentActivated(event)
    expect(result).toBeNull()
    expect(invoiceRepo.createWithPaymentCode).not.toHaveBeenCalled()
  })

  // ---- Test 4: valid Sepay webhook → Invoice PAID ----
  it('marks Invoice PAID on valid Sepay webhook', async () => {
    const pendingInvoice = makeInvoice()
    invoiceRepo.findByPaymentCodeGlobal.mockResolvedValue(pendingInvoice)
    mockSepayAdapter.verifyAndParse.mockReturnValue({
      externalTransactionId: 'tx_001',
      amount: 500000,
      currency: 'VND',
      paymentCode: 'STV7M3XPQR2A',
      providerReferenceCode: 'STV7M3XPQR2A thanh toan hoc phi',
      receivedAt: new Date(),
      rawPayload: {},
    })
    const rawBody = Buffer.from(JSON.stringify({ bankAccountNumber: '12345678' }))
    const result = await service.handleSepayWebhook(rawBody, { 'x-sepay-timestamp': String(Date.now()) })
    expect(result.outcome).toBe('paid')
    expect(invoiceRepo.confirmPaymentAtomic).toHaveBeenCalledWith(pendingInvoice.id, expect.objectContaining({ provider: 'SEPAY', amount: new Prisma.Decimal('500000') }), expect.anything())
    expect(mockEventBus.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'finance.payment_received' })
    )
  })

  // ---- Test 5: duplicate webhook → idempotent ----
  it('returns duplicate outcome when same externalTransactionId seen again', async () => {
    service = new FinanceService(invoiceRepo as never, paymentRepo as never, accountRepo as never, mockSepayAdapter as never, mockEventBus as never, encryptionKey, receiptRepositoryFixture() as never)
    mockSepayAdapter.verifyAndParse.mockReturnValue({
      externalTransactionId: 'tx_001',
      amount: 500000,
      currency: 'VND',
      paymentCode: 'STV7M3XPQR2A',
      providerReferenceCode: 'content',
      receivedAt: new Date(),
      rawPayload: {},
    })
    const rawBody = Buffer.from(JSON.stringify({ bankAccountNumber: '12345678' }))
    expect((await service.handleSepayWebhook(rawBody, { 'x-sepay-timestamp': String(Date.now()) })).outcome).toBe('paid')
    const result = await service.handleSepayWebhook(rawBody, { 'x-sepay-timestamp': String(Date.now()) })
    expect(result.outcome).toBe('duplicate')
    expect(mockEventBus.publish).toHaveBeenCalledTimes(1)
    expect(invoiceRepo.confirmPaymentAtomic).toHaveBeenCalledTimes(2)
  })

  // ---- Test 6: invalid signature → throw WebhookSecurityError ----
  it('throws WebhookSecurityError when signature is invalid', async () => {
    mockSepayAdapter.verifyAndParse.mockImplementation(() => {
      throw new WebhookSecurityError('Invalid signature')
    })
    const rawBody = Buffer.from(JSON.stringify({ bankAccountNumber: '12345678' }))
    await expect(
      service.handleSepayWebhook(rawBody, { 'x-sepay-timestamp': String(Date.now()) })
    ).rejects.toThrow(WebhookSecurityError)
    expect(invoiceRepo.confirmPaymentAtomic).not.toHaveBeenCalled()
  })

  // ---- Test 7: paymentCode not found → quiet return ----
  it('returns not_found when paymentCode does not match any invoice', async () => {
    invoiceRepo.findByPaymentCodeGlobal.mockResolvedValue(null)
    mockSepayAdapter.verifyAndParse.mockReturnValue({
      externalTransactionId: 'tx_999',
      amount: 500000,
      currency: 'VND',
      paymentCode: 'STVUNKNOWNXYZ',
      providerReferenceCode: 'STVUNKNOWNXYZ',
      receivedAt: new Date(),
      rawPayload: {},
    })
    const rawBody = Buffer.from(JSON.stringify({ bankAccountNumber: '12345678' }))
    const result = await service.handleSepayWebhook(rawBody, { 'x-sepay-timestamp': String(Date.now()) })
    expect(result.outcome).toBe('not_found')
  })

  // ---- Test 8: underpaid → outcome underpaid, Invoice stays PENDING, NO applied Payment created ----
  it('returns underpaid outcome and creates NO applied Payment when amount is less than invoice amount', async () => {
    const pendingInvoice = makeInvoice() // amount = 500000
    invoiceRepo.findByPaymentCodeGlobal.mockResolvedValue(pendingInvoice)
    mockSepayAdapter.verifyAndParse.mockReturnValue({
      externalTransactionId: 'tx_partial',
      amount: 100000, // less than 500000
      currency: 'VND',
      paymentCode: 'STV7M3XPQR2A',
      providerReferenceCode: 'STV7M3XPQR2A partial',
      receivedAt: new Date(),
      rawPayload: {},
    })
    const rawBody = Buffer.from(JSON.stringify({ bankAccountNumber: '12345678' }))
    const result = await service.handleSepayWebhook(rawBody, { 'x-sepay-timestamp': String(Date.now()) })
    expect(result.outcome).toBe('underpaid')
    expect(invoiceRepo.confirmPaymentAtomic).not.toHaveBeenCalled() // No applied Payment created
  })

  // ---- Test 9: manual confirm ----
  it('marks Invoice PAID and creates MANUAL Payment on confirmPaymentManual', async () => {
    const pendingInvoice = makeInvoice()
    invoiceRepo.findById.mockResolvedValue(pendingInvoice)
    const result = await service.confirmPaymentManual(ctx, pendingInvoice.id, 'Admin confirmed')
    expect(result.invoice.status).toBe('PAID')
    expect(result.payment.provider).toBe('MANUAL')
  })

  // ---- Test 10: refund ----
  it('rejects the legacy refund shape without creating money, rewriting capture or publishing a success event', async () => {
    const paidInvoice = makeInvoice({ status: 'PAID', paidAt: new Date() })
    const originalPayment: Payment = {
      id: 'pay_1',
      organizationId: 'org_A',
      invoiceId: paidInvoice.id,
      posOrderId: null,
      amount: new Prisma.Decimal('500000'),
      provider: 'MANUAL',
      externalTransactionId: 'manual_1',
      providerReferenceCode: null,
      status: 'COMPLETED',
      receivedAt: new Date(),
      metadata: null,
      createdAt: new Date(),
    }
    paymentRepo.findById.mockResolvedValue(originalPayment)
    invoiceRepo.findById.mockResolvedValue(paidInvoice)
    await expect(service.processRefund(ctx, originalPayment.id, 'Customer cancelled'))
      .rejects.toMatchObject({ code: 'REFUND_COMMAND_REQUIRED' })
    expect(paymentRepo.create).not.toHaveBeenCalled()
    expect(paymentRepo.updateStatus).not.toHaveBeenCalled()
    expect(invoiceRepo.updateStatus).not.toHaveBeenCalled()
    expect(mockEventBus.publish).not.toHaveBeenCalled()
    expect(originalPayment.amount.toString()).toBe('500000')
    expect(paidInvoice.status).toBe('PAID')
  })

  it('requires refund permission and a reason before opening a financial transaction', async () => {
    const input = { paymentId: 'pay_1', businessRequestId: 'declared-request-1', amount: new Money('25', 'USD'), reason: 'Customer refund requested' }
    await expect(service.requestRefund(ctx, input)).rejects.toMatchObject({ code: 'REFUND_PERMISSION_DENIED' })
    await expect(service.requestRefund({ ...ctx, permissions: ['finance.refund'] }, { ...input, reason: ' ' }))
      .rejects.toMatchObject({ code: 'INVALID_REFUND_REQUEST' })
    expect(paymentRepo.create).not.toHaveBeenCalled()
    expect(invoiceRepo.updateStatus).not.toHaveBeenCalled()
  })

  // ---- Test 11: free enrollment → Invoice PAID immediately ----
  it('creates Invoice and marks PAID immediately for free enrollment (amount=0)', async () => {
    const freeInvoice = makeInvoice({ amount: new Prisma.Decimal('0') })
    invoiceRepo.createWithPaymentCode.mockResolvedValue(freeInvoice)
    const event = {
      type: 'class.enrollment_activated' as const,
      organizationId: 'org_A',
      actorId: 'stu_1',
      timestamp: new Date(),
      payload: {
        enrollmentId: 'enr_1',
        classScheduleId: 'cs_1',
        studentId: 'stu_1',
        organizationId: 'org_A',
        activatedAt: new Date(),
        activationReason: 'DIRECT_ENROLLMENT' as const,
        pricing: {
          amount: '0.0000',
          currency: 'VND',
          description: 'Học phí lớp Yoga (miễn phí)',
          pricingSourceType: 'CLASS_SCHEDULE' as const,
          pricingSourceId: 'cs_1',
        },
      },
    }
    await service.handleEnrollmentActivated(event)
    expect(invoiceRepo.updateStatus).toHaveBeenCalledWith(freeInvoice.id, 'PAID', expect.any(Date))
  })

  // ---- Test 12: cancellation PENDING -> CANCELLED ----
  it('cancels PENDING invoice on handleEnrollmentCancelled', async () => {
    const pendingInvoice = makeInvoice({ status: 'PENDING' })
    invoiceRepo = makeMockInvoiceRepo(pendingInvoice)
    service = new FinanceService(invoiceRepo as never, paymentRepo as never, accountRepo as never, mockSepayAdapter as never, mockEventBus as never, encryptionKey, receiptRepositoryFixture() as never)

    const event = {
      type: 'class.enrollment_cancelled' as const,
      organizationId: 'org_A',
      actorId: 'admin_1',
      timestamp: new Date(),
      payload: {
        enrollmentId: 'enr_1',
        classScheduleId: 'cs_1',
        studentId: 'stu_1',
        cancelledBy: 'admin_1',
        organizationId: 'org_A',
      },
    }
    const result = await service.handleEnrollmentCancelled(event)
    expect(result?.status).toBe('CANCELLED')
    expect(mockEventBus.publish).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'finance.invoice_cancelled' })
    )
  })

  // ---- Test 13: cancellation of PAID is no-op ----
  it('does not cancel PAID invoice on handleEnrollmentCancelled (no-op)', async () => {
    const paidInvoice = makeInvoice({ status: 'PAID' })
    invoiceRepo = makeMockInvoiceRepo(paidInvoice)
    service = new FinanceService(invoiceRepo as never, paymentRepo as never, accountRepo as never, mockSepayAdapter as never, mockEventBus as never, encryptionKey, receiptRepositoryFixture() as never)

    const event = {
      type: 'class.enrollment_cancelled' as const,
      organizationId: 'org_A',
      actorId: 'admin_1',
      timestamp: new Date(),
      payload: {
        enrollmentId: 'enr_1',
        classScheduleId: 'cs_1',
        studentId: 'stu_1',
        cancelledBy: 'admin_1',
        organizationId: 'org_A',
      },
    }
    const result = await service.handleEnrollmentCancelled(event)
    expect(result).toBeNull()
    expect(mockEventBus.publish).not.toHaveBeenCalledWith(
      expect.objectContaining({ type: 'finance.invoice_cancelled' })
    )
  })

  // ---- Test 14: overpaid -> outcome overpaid, invoice stays PENDING ----
  it('returns overpaid outcome when amount exceeds invoice amount', async () => {
    const pendingInvoice = makeInvoice() // amount = 500000
    invoiceRepo.findByPaymentCodeGlobal.mockResolvedValue(pendingInvoice)
    mockSepayAdapter.verifyAndParse.mockReturnValue({
      externalTransactionId: 'tx_overpaid',
      amount: 600000,
      currency: 'VND',
      paymentCode: 'STV7M3XPQR2A',
      providerReferenceCode: 'overpaid',
      receivedAt: new Date(),
      rawPayload: {},
    })
    const rawBody = Buffer.from(JSON.stringify({ bankAccountNumber: '12345678' }))
    const result = await service.handleSepayWebhook(rawBody, { 'x-sepay-timestamp': String(Date.now()) })
    expect(result.outcome).toBe('overpaid')
    expect(invoiceRepo.confirmPaymentAtomic).not.toHaveBeenCalled()
  })

  // ---- Test 15: cancelled invoice rejects manual payment ----
  it('rejects manual payment confirmation on CANCELLED invoice', async () => {
    const cancelledInvoice = makeInvoice({ status: 'CANCELLED' })
    invoiceRepo.findById.mockResolvedValue(cancelledInvoice)
    await expect(
      service.confirmPaymentManual(ctx, cancelledInvoice.id, 'Note')
    ).rejects.toThrow('Invoice is not in PENDING state')
  })

  // ---- Test 16: missing explicit currency throws error ----
  it('throws error when verified payment lacks explicit currency', async () => {
    mockSepayAdapter.verifyAndParse.mockReturnValue({
      externalTransactionId: 'tx_no_curr',
      amount: 500000,
      currency: '', // missing explicit currency
      paymentCode: 'STV7M3XPQR2A',
      providerReferenceCode: 'test',
      receivedAt: new Date(),
      rawPayload: {},
    })
    const rawBody = Buffer.from(JSON.stringify({ bankAccountNumber: '12345678' }))
    await expect(
      service.handleSepayWebhook(rawBody, { 'x-sepay-timestamp': String(Date.now()) })
    ).rejects.toThrow('missing explicit provider currency')
  })
})
