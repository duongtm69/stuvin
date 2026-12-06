import { createHmac, randomBytes } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkoutStatusCopy, parsePublicCheckoutReceipt, parsePublicCheckoutStatus } from '../lib/public-checkout-receipt'
import { CheckoutStatusConfigurationError, checkoutStatusSigningKey, signCheckoutStatus, verifyCheckoutStatus } from '../lib/public-checkout-status-token'

describe('Public checkout receipt protocol and capability boundaries', () => {
  afterEach(() => vi.unstubAllEnvs())
  const key = randomBytes(32), now = Date.now()
  const claims = { organizationId: 'fixture_org', customerProfileId: 'fixture_customer', invoiceId: 'fixture_invoice', classSessionId: 'fixture_occurrence' }
  const access = signCheckoutStatus(claims, key, now)
  const wire = { invoiceId: claims.invoiceId, paymentCode: 'STV23456789AB', amount: 100000, currency: 'VND', status: 'PENDING', qrUrl: 'https://img.vietqr.io/image/MB-fixture-compact2.png', bankInfo: { bankCode: 'MB', bankAccount: 'fixture-account', accountName: 'STUVIN fixture' }, statusToken: access.token, statusTokenExpiresAt: access.expiresAt, fulfillment: { status: 'AWAITING_PAYMENT', canPay: true, holdExpiresAt: new Date(now + 600000).toISOString() } }
  it('requires explicit fulfillment rather than interpreting PAID as a confirmed seat', () => {
    expect(parsePublicCheckoutReceipt({ ...wire, status: 'PAID', fulfillment: undefined }, now)).toBeNull()
    expect(parsePublicCheckoutReceipt({ ...wire, status: 'PAID', fulfillment: { status: 'PROCESSING', canPay: false, holdExpiresAt: null } }, now)?.fulfillment.status).toBe('PROCESSING')
    expect(checkoutStatusCopy('PROCESSING', true).title).not.toBe(checkoutStatusCopy('CONFIRMED', true).title)
    expect(checkoutStatusCopy('REVIEW_REQUIRED', false).title).not.toBe(checkoutStatusCopy('CONFIRMED', false).title)
  })
  it('rejects unknown states, contradictory money/seat states and malformed values', () => {
    for (const fulfillment of [{ status: 'CONFIRMED', canPay: true, holdExpiresAt: null }, { status: 'UNKNOWN', canPay: false, holdExpiresAt: null }, { status: { toString: null }, canPay: false, holdExpiresAt: null }]) {
      expect(parsePublicCheckoutReceipt({ ...wire, fulfillment }, now)).toBeNull()
    }
    for (const value of [null, [], {}, { ...wire, amount: Infinity }, { ...wire, currency: 'vnd' }]) expect(parsePublicCheckoutReceipt(value, now)).toBeNull()
  })
  it('keeps only minimal receipt fields and rejects an expired browser receipt', () => {
    const parsed = parsePublicCheckoutReceipt({ ...wire, customer: { email: 'fixture@example.invalid' }, identityVerification: { claimToken: 'private-claim' } }, now)
    expect(parsed).not.toBeNull()
    expect(JSON.stringify(parsed)).not.toContain('fixture@example.invalid')
    expect(JSON.stringify(parsed)).not.toContain('private-claim')
    expect(parsePublicCheckoutReceipt(wire, now + 7200001)).toBeNull()
  })
  it('refreshes bank and reference details from the server rather than trusting browser storage', () => {
    const server = { success: true, invoice: { id: claims.invoiceId, status: 'PENDING', currency: 'VND', amountExact: '100000' }, fulfillment: wire.fulfillment,
      paymentInstructions: { paymentCode: 'STVABCDEFGHJK', qrUrl: 'https://img.vietqr.io/image/MB-authoritative-compact2.png', bankInfo: { bankCode: 'MB', bankAccount: 'authoritative', accountName: 'STUVIN actual studio' } } }
    const result = parsePublicCheckoutStatus(server, wire)
    expect(result?.bankInfo?.bankAccount).toBe('authoritative')
    expect(result?.paymentCode).toBe(server.paymentInstructions.paymentCode)
    for (const invoice of [{ ...server.invoice, id: 'other' }, { ...server.invoice, currency: 'USD' }, { ...server.invoice, amountExact: '99999' }]) expect(parsePublicCheckoutStatus({ ...server, invoice }, wire)).toBeNull()
    expect(parsePublicCheckoutStatus({ ...server, paymentInstructions: undefined }, wire)).toBeNull()
  })
  it('verifies authentic bounded capabilities and rejects tampering, expiry and another purpose', () => {
    expect(verifyCheckoutStatus(access.token, key, now)).toMatchObject(claims)
    expect(verifyCheckoutStatus(access.token, key, now + 7200000)).toBeNull()
    expect(verifyCheckoutStatus(access.token, randomBytes(32), now)).toBeNull()
    const [payload] = access.token.split('.')
    const altered = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload!, 'base64url').toString('utf8')), purpose: 'PROFILE_CLAIM' })).toString('base64url')
    const otherPurpose = altered + '.' + createHmac('sha256', key).update(altered).digest('base64url')
    expect(verifyCheckoutStatus(otherPurpose, key, now)).toBeNull()
    for (const malformed of [null, '', [], 'x'.repeat(4097), access.token.replace('.', '..')]) expect(verifyCheckoutStatus(malformed, key, now)).toBeNull()
  })
  it('requires a configured secret and derives a separate key for this capability purpose', () => {
    vi.stubEnv('BETTER_AUTH_SECRET', 'short')
    expect(() => checkoutStatusSigningKey()).toThrow(CheckoutStatusConfigurationError)
    const secret = randomBytes(32).toString('hex')
    vi.stubEnv('BETTER_AUTH_SECRET', secret)
    const derived = checkoutStatusSigningKey()
    expect(derived.equals(Buffer.from(secret))).toBe(false)
    expect(verifyCheckoutStatus(signCheckoutStatus(claims, derived, now).token, derived, now)).not.toBeNull()
  })
})
