import { describe, it, expect, vi, beforeEach } from 'vitest'
import { Money } from '../src/money.ts'
import { PaymentAttemptService } from '../src/payment-attempt.service.ts'

describe('Payment Semantics & Attempt State Machine (R1-4, R1-5, R1-16)', () => {
  let mockDb: any
  let service: PaymentAttemptService

  beforeEach(() => {
    mockDb = {
      paymentAttempt: {
        findUnique: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
      },
    }
    service = new PaymentAttemptService(mockDb)
  })

  it('initializes a payment attempt in PENDING state with deterministic idempotency', async () => {
    mockDb.paymentAttempt.findUnique.mockResolvedValue(null)
    mockDb.paymentAttempt.create.mockImplementation(async ({ data }: any) => ({
      id: 'att_123',
      ...data,
    }))

    const result = await service.createAttempt({
      invoiceId: 'inv_abc',
      provider: 'STRIPE',
      amount: new Money('99.00', 'AUD'),
      attemptNumber: 1,
    })

    expect(result.isDuplicate).toBe(false)
    expect(result.attempt.status).toBe('PENDING')
    expect(result.attempt.idempotencyKey).toBe('payment-attempt:inv_abc:1')
    expect(mockDb.paymentAttempt.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'PENDING',
          idempotencyKey: 'payment-attempt:inv_abc:1',
          currency: 'AUD',
        }),
      }),
    )
  })

  it('returns existing attempt idempotently on duplicate creation', async () => {
    mockDb.paymentAttempt.findUnique.mockResolvedValue({
      id: 'att_existing',
      idempotencyKey: 'payment-attempt:inv_abc:1',
      status: 'PROCESSING',
    })

    const result = await service.createAttempt({
      invoiceId: 'inv_abc',
      provider: 'STRIPE',
      amount: new Money('99.00', 'AUD'),
      attemptNumber: 1,
    })

    expect(result.isDuplicate).toBe(true)
    expect(result.attempt.id).toBe('att_existing')
    expect(mockDb.paymentAttempt.create).not.toHaveBeenCalled()
  })

  it('INVARIANT: Gateway timeout or network disconnect transitions attempt to UNKNOWN, NOT FAILED', async () => {
    mockDb.paymentAttempt.update.mockImplementation(async ({ data }: any) => data)

    const result = await service.executeWithAttempt('att_123', async () => {
      // Simulate socket hang up / gateway timeout
      throw new Error('ETIMEDOUT: Connection to payment gateway timed out after 30000ms')
    })

    expect(result.status).toBe('UNKNOWN')
    expect(result.error).toContain('ETIMEDOUT')

    // Verified that attempt was recorded as UNKNOWN
    expect(mockDb.paymentAttempt.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'att_123' },
        data: expect.objectContaining({
          status: 'UNKNOWN',
          errorCode: 'GATEWAY_TIMEOUT',
        }),
      }),
    )
  })

  it('transitions to FAILED on explicit business declination (e.g. card declined)', async () => {
    mockDb.paymentAttempt.update.mockImplementation(async ({ data }: any) => data)

    const result = await service.executeWithAttempt('att_123', async () => {
      throw new Error('The card was declined: insufficient_funds')
    })

    expect(result.status).toBe('FAILED')
    expect(mockDb.paymentAttempt.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'att_123' },
        data: expect.objectContaining({
          status: 'FAILED',
          errorCode: 'GATEWAY_DECLINED',
        }),
      }),
    )
  })

  it('transitions to SUCCEEDED on successful gateway confirmation', async () => {
    mockDb.paymentAttempt.update.mockImplementation(async ({ data }: any) => data)

    const result = await service.executeWithAttempt('att_123', async () => {
      return {
        externalAttemptId: 'ch_stripe_success_123',
        result: { receiptUrl: 'https://stripe.com/receipt/123' },
      }
    })

    expect(result.status).toBe('SUCCEEDED')
    expect(result.result?.receiptUrl).toBe('https://stripe.com/receipt/123')
    expect(mockDb.paymentAttempt.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'att_123' },
        data: expect.objectContaining({
          status: 'SUCCEEDED',
          externalAttemptId: 'ch_stripe_success_123',
        }),
      }),
    )
  })
})
