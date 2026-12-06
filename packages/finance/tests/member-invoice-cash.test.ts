import { describe, expect, it } from 'vitest'
import { Prisma } from '@prisma/client'
import {
  projectMemberInvoiceCash,
  type MemberCashPayment,
  type MemberCashRefund,
} from '../src/member-invoice-cash.ts'

// Declared ledger examples test arithmetic only; no database or provider double.
const decimal = (value: string) => new Prisma.Decimal(value)
const capture = (overrides: Partial<MemberCashPayment> = {}): MemberCashPayment => ({
  id: 'capture', organizationId: 'studio', invoiceId: 'invoice', amount: decimal('100'),
  provider: 'STRIPE', status: 'COMPLETED', externalTransactionId: 'acct:pi_capture',
  metadata: { stripeAccountId: 'acct', providerPaymentIntentId: 'pi_capture' }, ...overrides,
})
const refund = (overrides: Partial<MemberCashRefund> = {}): MemberCashRefund => ({
  id: 'refund', organizationId: 'studio', paymentId: 'capture', amount: decimal('40'),
  currency: 'USD', status: 'SUCCEEDED', provider: 'STRIPE', providerRefundId: 're_partial',
  metadata: { stripeAccountId: 'acct' }, ...overrides,
})
const legacyAdjustment = (overrides: Partial<MemberCashPayment> = {}): MemberCashPayment => capture({
  id: 'legacy-negative', amount: decimal('-40'), externalTransactionId: 'acct:refund:re_partial',
  metadata: { refundId: 'refund', originalPaymentId: 'capture', stripeAccountId: 'acct', currency: 'USD' },
  ...overrides,
})
const project = (payments: MemberCashPayment[] = [capture()], refunds: MemberCashRefund[] = [], currency = 'USD') =>
  projectMemberInvoiceCash({ organizationId: 'studio', invoiceId: 'invoice', currency, payments, refunds })
const amounts = (value: ReturnType<typeof project>) => ({
  captured: value.captured.toString(), refunded: value.refunded.toString(), reserved: value.reserved.toString(),
  net: value.net.toString(), available: value.availableToReserve.toString(),
})

describe('member invoice cash projection', () => {
  it('requires independently verified journal evidence for a bank application marker', () => {
    const payment = capture({ provider: 'SEPAY', metadata: { kind: 'STUVIN_BANK_APPLICATION_V1' } })
    const unverified = project([payment])
    expect(unverified.requiresReview).toBe(true)
    expect(unverified.captured.toString()).toBe('0')
    expect(unverified.issues).toContainEqual({ code: 'INVALID_BANK_APPLICATION', recordId: payment.id })
    const verified = projectMemberInvoiceCash({ organizationId: 'studio', invoiceId: 'invoice', currency: 'USD',
      payments: [payment], refunds: [], verifiedBankApplicationPaymentIds: [payment.id] })
    expect(verified.requiresReview).toBe(false)
    expect(verified.captured.toString()).toBe('100')
  })
  it('keeps capture gross and subtracts confirmed refunds once', () => {
    const payment = capture()
    const result = project([payment], [refund()])
    expect(amounts(result)).toEqual({ captured: '100', refunded: '40', reserved: '0', net: '60', available: '60' })
    expect(result.requiresReview).toBe(false)
    expect(payment.amount.toString()).toBe('100')
    expect(payment.status).toBe('COMPLETED')
  })

  it('recognizes the exact legacy negative without deducting the refund twice', () => {
    const result = project([capture(), legacyAdjustment()], [refund()])
    expect(result.net.toString()).toBe('60')
    expect(result.recognizedLegacyAdjustments).toEqual(['legacy-negative'])
    expect(result.issues).toEqual([])
  })

  it('keeps pending reservations separate from money already returned', () => {
    const result = project([capture()], [refund(), refund({ id: 'request', amount: decimal('20'), status: 'REQUESTED' }),
      refund({ id: 'processing', amount: decimal('10'), status: 'PROCESSING' }),
      refund({ id: 'failed', amount: decimal('90'), status: 'FAILED' })])
    expect(amounts(result)).toEqual({ captured: '100', refunded: '40', reserved: '30', net: '60', available: '30' })
    expect(result.requiresReview).toBe(false)
  })

  it('supports full refunds across multiple captures', () => {
    const result = project([capture(), capture({ id: 'second', amount: decimal('50') })], [
      refund({ amount: decimal('100') }), refund({ id: 'second-refund', paymentId: 'second', amount: decimal('50'), providerRefundId: 're_second' }),
    ])
    expect(amounts(result)).toEqual({ captured: '150', refunded: '150', reserved: '0', net: '0', available: '0' })
    expect(result.requiresReview).toBe(false)
  })

  it.each([
    ['USD', '0.30', '0.10', '0.2'],
    ['VND', '100000', '40000', '60000'],
    ['KWD', '1.234', '0.123', '1.111'],
    ['USD', '90071992547409.93', '0.01', '90071992547409.92'],
  ])('uses exact %s precision without converting to Number', (currency, paid, returned, expected) => {
    const result = project([capture({ amount: decimal(paid) })], [refund({ amount: decimal(returned), currency })], currency)
    expect(result.net.toString()).toBe(expected)
    expect(result.requiresReview).toBe(false)
  })

  it('does not hide over-refunds by clamping the balance', () => {
    const result = project([capture()], [refund({ amount: decimal('101') })])
    expect(result.net.toString()).toBe('-1')
    expect(result.issues).toContainEqual({ code: 'REFUNDS_EXCEED_CAPTURE', recordId: 'capture' })
    expect(result.requiresReview).toBe(true)
  })

  it('detects overcommitment on one capture even if another capture has spare cash', () => {
    const result = project([capture(), capture({ id: 'other', amount: decimal('200') })], [
      refund(), refund({ id: 'reservation', status: 'REQUESTED', amount: decimal('61') }),
    ])
    expect(result.net.toString()).toBe('260')
    expect(result.issues).toEqual([{ code: 'REFUND_COMMITMENTS_EXCEED_CAPTURE', recordId: 'capture' }])
  })

  it.each([
    { organizationId: 'other-studio' }, { invoiceId: 'other-invoice' }, { invoiceId: null },
  ])('excludes captures bound outside the requested invoice: %j', (binding) => {
    const result = project([capture(binding)])
    expect(result.captured.toString()).toBe('0')
    expect(result.issues).toEqual([{ code: 'PAYMENT_BINDING_MISMATCH', recordId: 'capture' }])
  })

  it.each([
    [{ organizationId: 'other-studio' }, 'REFUND_BINDING_MISMATCH'],
    [{ paymentId: 'unknown' }, 'REFUND_BINDING_MISMATCH'],
    [{ currency: 'EUR' }, 'REFUND_CURRENCY_MISMATCH'],
    [{ provider: 'MANUAL' as const }, 'REFUND_PROVIDER_MISMATCH'],
  ])('excludes an invalid refund binding: %j', (binding, code) => {
    const result = project([capture()], [refund(binding)])
    expect(result.net.toString()).toBe('100')
    expect(result.issues).toEqual([{ code, recordId: 'refund' }])
  })

  it.each(['0', '1.001', 'NaN', 'Infinity'])('requires review for invalid USD capture %s', (value) => {
    const result = project([capture({ amount: decimal(value) })])
    expect(result.captured.toString()).toBe('0')
    expect(result.issues).toEqual([{ code: 'INVALID_PAYMENT_AMOUNT', recordId: 'capture' }])
  })

  it.each(['0', '-1', '0.001', 'NaN', 'Infinity'])('requires review for invalid USD refund %s', (value) => {
    const result = project([capture()], [refund({ amount: decimal(value) })])
    expect(result.refunded.toString()).toBe('0')
    expect(result.issues).toEqual([{ code: 'INVALID_REFUND_AMOUNT', recordId: 'refund' }])
  })

  it.each(['usd', ' USD', 'US', '12!'])('requires review instead of silently changing invoice currency %s', (currency) => {
    const result = project([capture()], [], currency)
    expect(result.issues).toEqual([{ code: 'INVALID_INVOICE_CURRENCY', recordId: 'invoice' }])
    expect(result.captured.toString()).toBe('0')
  })

  it('does not double-count duplicate row IDs', () => {
    const result = project([capture(), capture()], [refund(), refund()])
    expect(result.net.toString()).toBe('60')
    expect(result.issues.map(row => row.code)).toEqual(['DUPLICATE_PAYMENT', 'DUPLICATE_REFUND'])
  })

  it('requires review for distinct rows claiming the same provider refund', () => {
    const result = project([capture()], [refund(), refund({ id: 'duplicate-proof' })])
    expect(result.issues).toEqual([{ code: 'DUPLICATE_PROVIDER_REFUND', recordId: 'duplicate-proof' }])
    // Preserve the persisted claims for reconciliation instead of silently hiding a row.
    expect(result.refunded.toString()).toBe('80')
  })

  it('keeps connected Stripe accounts separate when checking refund identities', () => {
    const result = project([capture(), capture({ id: 'other-account', metadata: { stripeAccountId: 'other' } })], [
      refund(), refund({ id: 'other-refund', paymentId: 'other-account', metadata: { stripeAccountId: 'other' } }),
    ])
    expect(result.requiresReview).toBe(false)
    expect(result.net.toString()).toBe('120')
  })

  it.each([
    { externalTransactionId: 'another-account:refund:re_partial' },
    { amount: decimal('-39') },
    { status: 'REFUNDED' as const },
    { provider: 'MANUAL' as const },
    { metadata: { refundId: 'refund', originalPaymentId: 'other', stripeAccountId: 'acct', currency: 'USD' } },
    { metadata: { refundId: 'refund', originalPaymentId: 'capture', stripeAccountId: 'acct', currency: 'EUR' } },
    { metadata: null },
  ])('flags an unproven legacy correction: %j', (override) => {
    const result = project([capture(), legacyAdjustment(override)], [refund()])
    expect(result.net.toString()).toBe('60')
    expect(result.recognizedLegacyAdjustments).toEqual([])
    expect(result.issues).toEqual([{ code: 'UNMATCHED_LEGACY_NEGATIVE_PAYMENT', recordId: 'legacy-negative' }])
  })

  it('requires a succeeded matching refund before recognizing a negative payment', () => {
    const result = project([capture(), legacyAdjustment()], [refund({ status: 'PROCESSING' })])
    expect(result.net.toString()).toBe('100')
    expect(result.issues).toEqual([{ code: 'UNMATCHED_LEGACY_NEGATIVE_PAYMENT', recordId: 'legacy-negative' }])
  })

  it('requires both the capture and refund to belong to the same Stripe account', () => {
    const result = project([capture({ metadata: { stripeAccountId: 'other' } }), legacyAdjustment()], [refund()])
    expect(result.issues[0]?.code).toBe('UNMATCHED_LEGACY_NEGATIVE_PAYMENT')
  })

  it('flags two negative payments linked to one refund', () => {
    const result = project([capture(), legacyAdjustment(), legacyAdjustment({ id: 'duplicate-negative' })], [refund()])
    expect(result.net.toString()).toBe('60')
    expect(result.recognizedLegacyAdjustments).toEqual(['legacy-negative'])
    expect(result.issues).toEqual([{ code: 'DUPLICATE_LEGACY_REFUND_ADJUSTMENT', recordId: 'duplicate-negative' }])
  })

  it('keeps a legacy REFUNDED capture gross but requires a complete structured refund', () => {
    const result = project([capture({ status: 'REFUNDED' })], [refund()])
    expect(result.net.toString()).toBe('60')
    expect(result.issues).toEqual([{ code: 'LEGACY_CAPTURE_REFUNDED_MISMATCH', recordId: 'capture' }])
    expect(project([capture({ status: 'REFUNDED' })], [refund({ amount: decimal('100') })]).requiresReview).toBe(false)
  })

  it('rejects missing tenant/invoice scope before reading ledger examples', () => {
    expect(() => projectMemberInvoiceCash({ organizationId: ' ', invoiceId: 'invoice', currency: 'USD', payments: [], refunds: [] }))
      .toThrow('An invoice and studio are required')
    expect(() => projectMemberInvoiceCash({ organizationId: 'studio', invoiceId: '', currency: 'USD', payments: [], refunds: [] }))
      .toThrow('An invoice and studio are required')
  })
})
