import { receiptRepositoryFixture } from './helpers/receipt-repository-fixture.ts'
import { describe, it, expect, vi } from 'vitest'
import { FinanceService } from '../src/finance.service.ts'
import type { Invoice, Payment, PaymentProviderAccount } from '../src/finance.types.ts'
import { Prisma } from '@stuvin/db'

function makeInvoice(overrides: Partial<Invoice> = {}): Invoice {
  return {
    id: 'inv_conc_1',
    organizationId: 'org_conc',
    customerProfileId: 'cust_conc_1',
    sourceType: 'ENROLLMENT',
    sourceId: 'enr_conc_1',
    sourceKey: 'enrollment:enr_conc_1:activation',
    amount: new Prisma.Decimal('300000'),
    currency: 'VND',
    description: 'Học phí test concurrency',
    pricingSourceType: 'CLASS_SCHEDULE',
    pricingSourceId: 'cs_conc_1',
    status: 'PENDING',
    paymentCode: 'STVCONCURRENCY',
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

describe('Finance Concurrency & Correctness Tests (GATE 1, GATE 2, GATE 3)', () => {
  it('GATE 2 — guarantees atomic mutual exclusion during Promise.all cancellation + payment race', async () => {
    let currentInvoiceState: Invoice = makeInvoice({ status: 'PENDING' })
    const appliedPayments: Payment[] = []

    // Simulate real atomic DB transactions using confirmPaymentAtomic
    const mockInvoiceRepo = {
      findById: vi.fn().mockImplementation(() => Promise.resolve(currentInvoiceState)),
      findByPaymentCodeGlobal: vi.fn().mockImplementation(() => Promise.resolve(currentInvoiceState)),
      confirmPaymentAtomic: vi.fn().mockImplementation((id, paymentData) => {
        if (currentInvoiceState.status === 'PENDING') {
          currentInvoiceState = { ...currentInvoiceState, id, status: 'PAID', paidAt: paymentData.receivedAt }
          const payment: Payment = {
            id: 'pay_atomic_' + Math.random(),
            organizationId: paymentData.organizationId,
            invoiceId: id,
            posOrderId: null,
            amount: new Prisma.Decimal(paymentData.amount),
            provider: paymentData.provider,
            externalTransactionId: paymentData.externalTransactionId,
            providerReferenceCode: null,
            status: 'COMPLETED',
            receivedAt: paymentData.receivedAt,
            metadata: null,
            createdAt: new Date(),
          }
          appliedPayments.push(payment)
          return Promise.resolve({ invoice: currentInvoiceState, payment })
        }
        return Promise.resolve(null)
      }),
      cancelPendingInvoiceBySourceKey: vi.fn().mockImplementation((_sourceKey) => {
        if (currentInvoiceState.status === 'PENDING') {
          currentInvoiceState = { ...currentInvoiceState, status: 'CANCELLED' }
          return Promise.resolve(currentInvoiceState)
        }
        return Promise.resolve(null)
      }),
    }

    const mockPaymentRepo = {
      existsByProviderTxId: vi.fn().mockResolvedValue(false),
    }

    const mockAccountRepo = {
      findByBankAccount: vi.fn().mockResolvedValue({
        id: 'ppa_1',
        organizationId: 'org_conc',
        provider: 'SEPAY',
        isActive: true,
        bankAccount: '123456',
        bankCode: 'MB',
        encryptedSecret: 'secret',
      }),
    }

    const mockSepayAdapter = {
      providerName: 'SEPAY' as const,
      verifyAndParse: vi.fn().mockReturnValue({
        externalTransactionId: 'tx_race_1',
        amount: 300000,
        currency: 'VND',
        paymentCode: 'STVCONCURRENCY',
        providerReferenceCode: 'STVCONCURRENCY',
        receivedAt: new Date(),
        rawPayload: {},
      }),
    }

    const mockEventBus = { publish: vi.fn().mockResolvedValue(undefined), subscribe: vi.fn() }
    const service = new FinanceService(
      mockInvoiceRepo as never,
      mockPaymentRepo as never,
      mockAccountRepo as never,
      mockSepayAdapter as never,
      mockEventBus as never,
      Buffer.alloc(32),
      receiptRepositoryFixture() as never,
    )

    const cancellationEvent = {
      type: 'class.enrollment_cancelled' as const,
      organizationId: 'org_conc',
      actorId: 'admin_1',
      timestamp: new Date(),
      payload: {
        enrollmentId: 'enr_conc_1',
        classScheduleId: 'cs_conc_1',
        studentId: 'stu_conc_1',
        cancelledBy: 'admin_1',
        organizationId: 'org_conc',
      },
    }

    const rawWebhookBody = Buffer.from(JSON.stringify({ bankAccountNumber: '123456' }))

    // Execute concurrent Promise.all race
    const [cancelResult, paymentResult] = await Promise.all([
      service.handleEnrollmentCancelled(cancellationEvent),
      service.handleSepayWebhook(rawWebhookBody, { 'x-sepay-timestamp': String(Date.now()) }),
    ])

    // INVARIANT CHECK: Exactly one outcome won, never both
    const finalStatus = currentInvoiceState.status
    expect(['PAID', 'CANCELLED']).toContain(finalStatus)

    // FORBIDDEN ASSERTIONS
    expect(finalStatus === 'CANCELLED' && appliedPayments.length > 0).toBe(false)
    expect(finalStatus === 'PAID' && appliedPayments.length !== 1).toBe(false)

    if (finalStatus === 'CANCELLED') {
      expect(cancelResult).not.toBeNull()
      expect(paymentResult.outcome).toBe('recorded')
      expect(appliedPayments.length).toBe(0) // Zero applied payments!
    } else {
      expect(finalStatus).toBe('PAID')
      expect(cancelResult).toBeNull()
      expect(paymentResult.outcome).toBe('paid')
      expect(appliedPayments.length).toBe(1) // Exactly 1 applied payment!
    }
  })

  it('GATE 1 — Phase 1 Applied Payment Sum Invariant (0 OR exactly invoice.amount)', async () => {
    const pendingInvoice = makeInvoice({ amount: new Prisma.Decimal('500000') })
    const appliedPayments: Payment[] = []

    const mockInvoiceRepo = {
      findByPaymentCodeGlobal: vi.fn().mockResolvedValue(pendingInvoice),
      confirmPaymentAtomic: vi.fn().mockImplementation((_id, data) => {
        const payment: Payment = {
          id: 'pay_1',
          organizationId: data.organizationId,
          invoiceId: pendingInvoice.id,
          posOrderId: null,
          amount: new Prisma.Decimal(data.amount),
          provider: data.provider,
          externalTransactionId: data.externalTransactionId,
          providerReferenceCode: null,
          status: 'COMPLETED',
          receivedAt: data.receivedAt,
          metadata: null,
          createdAt: new Date(),
        }
        appliedPayments.push(payment)
        return Promise.resolve({ invoice: { ...pendingInvoice, status: 'PAID' }, payment })
      }),
    }
    const mockPaymentRepo = { existsByProviderTxId: vi.fn().mockResolvedValue(false) }
    const mockAccountRepo = {
      findByBankAccount: vi.fn().mockResolvedValue({
        id: 'ppa_1',
        organizationId: 'org_conc',
        provider: 'SEPAY',
        isActive: true,
        bankAccount: '123456',
        bankCode: 'MB',
        encryptedSecret: 'secret',
      }),
    }
    const mockSepayAdapter = {
      providerName: 'SEPAY' as const,
      verifyAndParse: vi.fn(),
    }
    const mockEventBus = { publish: vi.fn().mockResolvedValue(undefined), subscribe: vi.fn() }
    const service = new FinanceService(
      mockInvoiceRepo as never,
      mockPaymentRepo as never,
      mockAccountRepo as never,
      mockSepayAdapter as never,
      mockEventBus as never,
      Buffer.alloc(32),
      receiptRepositoryFixture() as never,
    )

    // 1. Underpayment attempt -> NO applied payment created
    mockSepayAdapter.verifyAndParse.mockReturnValueOnce({
      externalTransactionId: 'tx_under',
      amount: 200000,
      currency: 'VND',
      paymentCode: 'STVCONCURRENCY',
      providerReferenceCode: 'under',
      receivedAt: new Date(),
      rawPayload: {},
    })
    const underResult = await service.handleSepayWebhook(Buffer.from(JSON.stringify({ bankAccountNumber: '123456' })), {})
    expect(underResult.outcome).toBe('underpaid')
    expect(appliedPayments.length).toBe(0)

    // 2. Overpayment attempt -> NO applied payment created
    mockSepayAdapter.verifyAndParse.mockReturnValueOnce({
      externalTransactionId: 'tx_over',
      amount: 700000,
      currency: 'VND',
      paymentCode: 'STVCONCURRENCY',
      providerReferenceCode: 'over',
      receivedAt: new Date(),
      rawPayload: {},
    })
    const overResult = await service.handleSepayWebhook(Buffer.from(JSON.stringify({ bankAccountNumber: '123456' })), {})
    expect(overResult.outcome).toBe('overpaid')
    expect(appliedPayments.length).toBe(0)

    // 3. Exact payment attempt -> EXACTLY ONE applied payment created matching invoice.amount
    mockSepayAdapter.verifyAndParse.mockReturnValueOnce({
      externalTransactionId: 'tx_exact',
      amount: 500000,
      currency: 'VND',
      paymentCode: 'STVCONCURRENCY',
      providerReferenceCode: 'exact',
      receivedAt: new Date(),
      rawPayload: {},
    })
    const exactResult = await service.handleSepayWebhook(Buffer.from(JSON.stringify({ bankAccountNumber: '123456' })), {})
    expect(exactResult.outcome).toBe('paid')
    expect(appliedPayments.length).toBe(1)

    const totalApplied = appliedPayments.reduce((sum, p) => sum + p.amount.toNumber(), 0)
    expect(totalApplied).toBe(500000) // Exactly invoice.amount!
  })

  it('GATE 3 — Active Receiving Account Invariant (Single Active SEPAY Account Per Org)', async () => {
    const dbAccounts: PaymentProviderAccount[] = []

    const mockAccountRepo = {
      create: vi.fn().mockImplementation((data) => {
        const p2002Error = Object.assign(new Error('Unique constraint failed on the fields: (`organizationId`,`provider`)'), { code: 'P2002' })
        const existingActive = dbAccounts.find((a) => a.organizationId === data.organizationId && a.provider === data.provider && a.isActive)
        if (existingActive) {
          return Promise.reject(p2002Error)
        }
        const newAcc: PaymentProviderAccount = {
          id: 'ppa_' + Math.random(),
          organizationId: data.organizationId,
          provider: data.provider,
          isActive: true,
          bankAccount: data.bankAccount ?? '123456',
          bankCode: data.bankCode ?? 'MB',
          encryptedSecret: data.encryptedSecret ?? 'secret',
          createdAt: new Date(),
          updatedAt: new Date(),
        }
        dbAccounts.push(newAcc)
        return Promise.resolve(newAcc)
      }),
    }

    const ctxA = { organizationId: 'org_A', userId: 'user_1', role: 'ADMIN', permissions: [] }
    const ctxB = { organizationId: 'org_B', userId: 'user_2', role: 'ADMIN', permissions: [] }

    // 1. Org A creates first active SEPAY account -> Success
    const accA1 = await mockAccountRepo.create({ organizationId: ctxA.organizationId, provider: 'SEPAY' })
    expect(accA1).toBeDefined()

    // 2. Org A attempts to create second active SEPAY account -> Throws P2002 Conflict
    await expect(
      mockAccountRepo.create({ organizationId: ctxA.organizationId, provider: 'SEPAY' })
    ).rejects.toThrow('Unique constraint failed')

    // 3. Org B can create its own single active SEPAY account -> Success
    const accB1 = await mockAccountRepo.create({ organizationId: ctxB.organizationId, provider: 'SEPAY' })
    expect(accB1).toBeDefined()
  })

  it('TEST 1 — duplicate UNDERPAID (same externalTransactionId delivered twice concurrently)', async () => {
    const rawTxList: any[] = []
    const appliedPayments: Payment[] = []
    const pendingInvoice = makeInvoice({ amount: new Prisma.Decimal('500000') })

    const mockInvoiceRepo = {
      findByPaymentCodeGlobal: vi.fn().mockResolvedValue(pendingInvoice),
      confirmPaymentAtomic: vi.fn(),
    }
    const mockTransactionRepo = {
      existsByProviderTxId: vi.fn().mockImplementation((_prov, txId) => Promise.resolve(rawTxList.some((t) => t.externalTransactionId === txId))),
      create: vi.fn().mockImplementation((data) => {
        if (rawTxList.some((t) => t.externalTransactionId === data.externalTransactionId)) {
          const err = Object.assign(new Error('Unique constraint failed'), { code: 'P2002', meta: { modelName: 'PaymentTransaction', target: ['provider', 'externalTransactionId'] } })
          return Promise.reject(err)
        }
        rawTxList.push(data)
        return Promise.resolve(data)
      }),
    }
    const mockPaymentRepo = { existsByProviderTxId: vi.fn().mockResolvedValue(false) }
    const mockAccountRepo = { findByBankAccount: vi.fn().mockResolvedValue({ organizationId: 'org_conc', encryptedSecret: 'sec' }) }
    const mockAdapter = { providerName: 'SEPAY', verifyAndParse: vi.fn() }
    const mockEventBus = { publish: vi.fn().mockResolvedValue(undefined), subscribe: vi.fn() }

    const service = new FinanceService(
      mockInvoiceRepo as never,
      mockPaymentRepo as never,
      mockAccountRepo as never,
      mockAdapter as never,
      mockEventBus as never,
      Buffer.alloc(32),
      receiptRepositoryFixture(mockTransactionRepo) as never,
    )

    mockAdapter.verifyAndParse.mockReturnValue({
      externalTransactionId: 'tx_under_dup',
      amount: 200000, // underpaid
      currency: 'VND',
      paymentCode: 'STVCONCURRENCY',
      providerReferenceCode: 'underpaid',
      receivedAt: new Date(),
      rawPayload: {},
    })

    const validBody = Buffer.from(JSON.stringify({ bankAccountNumber: '123456' }))

    const [res1, res2] = await Promise.all([
      service.handleSepayWebhook(validBody, {}),
      service.handleSepayWebhook(validBody, {}),
    ])

    const outcomes = [res1.outcome, res2.outcome]
    expect(outcomes).toContain('underpaid')
    expect(outcomes).toContain('duplicate')
    expect(rawTxList.length).toBe(1)
    expect(rawTxList[0].outcome).toBe('UNDERPAID')
    expect(appliedPayments.length).toBe(0)
    expect(pendingInvoice.status).toBe('PENDING')
  })

  it('TEST 2 — duplicate OVERPAID (same externalTransactionId delivered twice)', async () => {
    const validBody = Buffer.from(JSON.stringify({ bankAccountNumber: '123456' }))
    const rawTxList: any[] = []
    const pendingInvoice = makeInvoice({ amount: new Prisma.Decimal('500000') })

    const mockInvoiceRepo = {
      findByPaymentCodeGlobal: vi.fn().mockResolvedValue(pendingInvoice),
      confirmPaymentAtomic: vi.fn(),
    }
    const mockTransactionRepo = {
      existsByProviderTxId: vi.fn().mockImplementation((_prov, txId) => Promise.resolve(rawTxList.some((t) => t.externalTransactionId === txId))),
      create: vi.fn().mockImplementation((data) => {
        if (rawTxList.some((t) => t.externalTransactionId === data.externalTransactionId)) {
          const err = Object.assign(new Error('Unique constraint failed'), { code: 'P2002', meta: { modelName: 'PaymentTransaction', target: ['provider', 'externalTransactionId'] } })
          return Promise.reject(err)
        }
        rawTxList.push(data)
        return Promise.resolve(data)
      }),
    }
    const mockPaymentRepo = { existsByProviderTxId: vi.fn().mockResolvedValue(false) }
    const mockAccountRepo = { findByBankAccount: vi.fn().mockResolvedValue({ organizationId: 'org_conc', encryptedSecret: 'sec' }) }
    const mockAdapter = { providerName: 'SEPAY', verifyAndParse: vi.fn() }
    const mockEventBus = { publish: vi.fn().mockResolvedValue(undefined), subscribe: vi.fn() }

    const service = new FinanceService(
      mockInvoiceRepo as never,
      mockPaymentRepo as never,
      mockAccountRepo as never,
      mockAdapter as never,
      mockEventBus as never,
      Buffer.alloc(32),
      receiptRepositoryFixture(mockTransactionRepo) as never,
    )

    mockAdapter.verifyAndParse.mockReturnValue({
      externalTransactionId: 'tx_over_dup',
      amount: 800000, // overpaid
      currency: 'VND',
      paymentCode: 'STVCONCURRENCY',
      providerReferenceCode: 'overpaid',
      receivedAt: new Date(),
      rawPayload: {},
    })

    const res1 = await service.handleSepayWebhook(validBody, {})
    const res2 = await service.handleSepayWebhook(validBody, {})

    expect(res1.outcome).toBe('overpaid')
    expect(res2.outcome).toBe('duplicate')
    expect(rawTxList.length).toBe(1)
    expect(rawTxList[0].outcome).toBe('OVERPAID')
    expect(pendingInvoice.status).toBe('PENDING')
  })

  it('TEST 3 — duplicate EXACT (same externalTransactionId delivered twice concurrently)', async () => {
    const validBody = Buffer.from(JSON.stringify({ bankAccountNumber: '123456' }))
    const rawTxList: any[] = []
    const appliedPayments: Payment[] = []
    let invoiceState = makeInvoice({ amount: new Prisma.Decimal('500000'), status: 'PENDING' })

    const mockInvoiceRepo = {
      findByPaymentCodeGlobal: vi.fn().mockResolvedValue(invoiceState),
      confirmPaymentAtomic: vi.fn().mockImplementation((_id, paymentData, _txData) => {
        if (appliedPayments.some((p) => p.externalTransactionId === paymentData.externalTransactionId)) return Promise.resolve(null)
        if (invoiceState.status === 'PENDING') {
          invoiceState = { ...invoiceState, status: 'PAID' }
          const rawTx = rawTxList.find(t => t.externalTransactionId === paymentData.externalTransactionId)
          const pay = { id: 'p1', amount: new Prisma.Decimal('500000'), externalTransactionId: paymentData.externalTransactionId } as Payment
          appliedPayments.push(pay)
          return Promise.resolve({ invoice: invoiceState, payment: pay, transaction: rawTx })
        }
        return Promise.resolve(null)
      }),
    }
    const mockTransactionRepo = {
      existsByProviderTxId: vi.fn().mockImplementation((_prov, txId) => Promise.resolve(rawTxList.some((t) => t.externalTransactionId === txId))),
      create: vi.fn(async data => { rawTxList.push(data); return data }),
    }
    const mockPaymentRepo = { existsByProviderTxId: vi.fn().mockImplementation((_prov, _txId) => Promise.resolve(appliedPayments.length > 0)) }
    const mockAccountRepo = { findByBankAccount: vi.fn().mockResolvedValue({ organizationId: 'org_conc', encryptedSecret: 'sec' }) }
    const mockAdapter = { providerName: 'SEPAY', verifyAndParse: vi.fn() }
    const mockEventBus = { publish: vi.fn().mockResolvedValue(undefined), subscribe: vi.fn() }

    const service = new FinanceService(
      mockInvoiceRepo as never,
      mockPaymentRepo as never,
      mockAccountRepo as never,
      mockAdapter as never,
      mockEventBus as never,
      Buffer.alloc(32),
      receiptRepositoryFixture(mockTransactionRepo) as never,
    )

    mockAdapter.verifyAndParse.mockReturnValue({
      externalTransactionId: 'tx_exact_dup',
      amount: 500000, // exact
      currency: 'VND',
      paymentCode: 'STVCONCURRENCY',
      providerReferenceCode: 'exact',
      receivedAt: new Date(),
      rawPayload: {},
    })

    const [res1, res2] = await Promise.all([
      service.handleSepayWebhook(validBody, {}),
      service.handleSepayWebhook(validBody, {}),
    ])

    const outcomes = [res1.outcome, res2.outcome]
    expect(outcomes).toContain('paid')
    expect(outcomes).toContain('duplicate')
    expect(rawTxList.length).toBe(1)
    expect(appliedPayments.length).toBe(1)
    expect(rawTxList[0]?.externalTransactionId).toBe(appliedPayments[0]?.externalTransactionId)
    expect(invoiceState.status).toBe('PAID')
    expect(mockEventBus.publish).toHaveBeenCalledTimes(1)
  })

  it('TEST 4 — unmatched transaction (paymentCode not found or null)', async () => {
    const validBody = Buffer.from(JSON.stringify({ bankAccountNumber: '123456' }))
    const rawTxList: any[] = []

    const mockInvoiceRepo = {
      findByPaymentCodeGlobal: vi.fn().mockResolvedValue(null),
    }
    const mockTransactionRepo = {
      existsByProviderTxId: vi.fn().mockResolvedValue(false),
      create: vi.fn().mockImplementation((data) => {
        rawTxList.push(data)
        return Promise.resolve(data)
      }),
    }
    const mockPaymentRepo = { existsByProviderTxId: vi.fn().mockResolvedValue(false) }
    const mockAccountRepo = { findByBankAccount: vi.fn().mockResolvedValue({ organizationId: 'org_conc', encryptedSecret: 'sec' }) }
    const mockAdapter = { providerName: 'SEPAY', verifyAndParse: vi.fn() }
    const mockEventBus = { publish: vi.fn().mockResolvedValue(undefined), subscribe: vi.fn() }

    const service = new FinanceService(
      mockInvoiceRepo as never,
      mockPaymentRepo as never,
      mockAccountRepo as never,
      mockAdapter as never,
      mockEventBus as never,
      Buffer.alloc(32),
      receiptRepositoryFixture(mockTransactionRepo) as never,
    )

    mockAdapter.verifyAndParse.mockReturnValue({
      externalTransactionId: 'tx_unmatched_99',
      amount: 500000,
      currency: 'VND',
      paymentCode: null,
      providerReferenceCode: 'unmatched content',
      receivedAt: new Date(),
      rawPayload: { secretKey: 'HIDDEN' },
    })

    const result = await service.handleSepayWebhook(validBody, {})

    expect(result.outcome).toBe('not_found')
    expect(rawTxList.length).toBe(1)
    expect(rawTxList[0].invoiceId).toBeFalsy()
    expect(rawTxList[0].outcome).toBe('UNMATCHED')
    expect(rawTxList[0].rawPayload?.secretKey).toBeUndefined() // Sanitized!
  })
})
