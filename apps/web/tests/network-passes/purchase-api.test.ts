/** Pure declared DTO and transport assertions; no browser/auth/HTTP/database proof. */
import { describe, expect, it } from 'vitest'
import type { NetworkPurchaseCurrencyPolicy } from '@stuvin/organization/network-pass-purchase-contract'
import { purchaseCommand, purchaseReceipt } from '../../components/network-passes/purchase-api'
import { validatePurchaseClientIntent, type PurchasePending } from '../../components/network-passes/purchase-client-controller'
const digest = 'a'.repeat(64)
const currencies: NetworkPurchaseCurrencyPolicy = { recognizedScale: code => new Map([['USD', 2], ['VND', 0], ['KWD', 3]]).get(code) ?? null }
const scope = { origin: 'https://studio.example.invalid', issuerOrganizationId: 'issuer', actorId: 'buyer_user', sessionId: 'session_1' }
const key = '01234567-89ab-4cde-8123-456789abcdef'
const now = '2030-01-01T00:01:00.000Z'
function price() {
  return { currency: 'USD', scale: 2, listedAmount: '100.0000', netAmount: '100.0000', taxAmount: '10.0000', totalAmount: '110.0000',
    tax: { policyId: 'tax_policy', policyVersion: 1, mode: 'EXCLUSIVE', jurisdiction: 'Declared fixture jurisdiction', reason: 'STUVIN explicit fixture tax treatment', rounding: 'HALF_UP',
      components: [{ id: 'vat', baseAmount: '100.0000', rateBasisPoints: 1000, amount: '10.0000', basis: { kind: 'NET_AMOUNT' } }] } }
}
function quote() {
  return { schemaVersion: 1, quoteId: 'quote_1', pass: { id: 'pass_1', version: 1, issuerOrganizationId: 'issuer', name: 'STUVIN declared pass', price: '100.0000', currency: 'USD', validDays: 30, credits: 10 as number | null },
    source: { organizationId: 'source_partner', linkId: 'link_1', linkVersion: 1, configId: 'config_1', configVersion: 1, scopeHash: digest, catalogEvidenceHash: digest,
      binding: { kind: 'PARTNER', passVersion: 1, agreementId: 'agreement_1', agreementVersion: 2, termsHash: digest } as Record<string, unknown> },
    commercialPolicy: { id: 'commercial_policy', version: 1, hash: digest },
    buyer: { actorId: 'buyer_user', organizationId: 'issuer', customerProfileId: 'issuer_buyer', beneficiaryCustomerProfileId: 'issuer_beneficiary' },
    terms: { id: 'terms_1', version: 1, hash: digest, body: 'STUVIN purchase terms\nExplicit second paragraph.' }, price: price(),
    benefits: { credits: { kind: 'LIMITED', count: 10 } as Record<string, unknown>,
      validity: { startEvent: 'PAYMENT_VERIFIED', activationDeadline: null as { days: number; anchor: string } | null, duration: { kind: 'ELAPSED_HOURS', hours: 720 } as Record<string, unknown> } },
    issuedAt: '2030-01-01T00:00:00.000Z', expiresAt: '2030-01-01T00:05:00.000Z' }
}
function receipt() {
  return { schemaVersion: 1, commandId: 'command_1', commandKey: key, actorId: 'buyer_user', issuerOrganizationId: 'issuer', quoteHash: digest, snapshot: quote(),
    invoice: { id: 'invoice_1', organizationId: 'issuer', customerProfileId: 'issuer_buyer', amount: '110.0000', currency: 'USD', status: 'PENDING' },
    checkoutSessionId: 'checkout_1', status: 'PENDING_PAYMENT', recordedAt: now, paymentVerified: false, holderActivated: false }
}

function pending(): PurchasePending {
  return { schemaVersion: 1, owner: { origin: scope.origin, issuerOrganizationId: scope.issuerOrganizationId, actorId: scope.actorId }, commandKey: key,
    intent: { schemaVersion: 1, operation: 'PURCHASE', quoteId: 'quote_1', expectedQuoteHash: digest, acceptedTermsHash: digest }, canonicalIntent: 'declared-test-only', localIntentHash: digest }
}
describe('STUVIN C3 actual wire receipt and transport binding', () => {
  it('accepts execution or historical recovery with a renewed transport session', () => {
    const renewed = { ...scope, sessionId: 'session_renewed' }
    expect(purchaseCommand(pending(), renewed)).toMatchObject({ commandKey: key, quoteId: 'quote_1', expectedScope: { issuerOrganizationId: 'issuer', actorId: 'buyer_user', sessionId: 'session_renewed' } })
    expect(purchaseReceipt({ receipt: receipt(), replayed: false }, pending(), renewed, currencies)).toEqual(receipt())
    expect(purchaseReceipt({ state: 'RECORDED', receipt: receipt() }, pending(), renewed, currencies)).toEqual(receipt())
  })
  it.each(['origin', 'issuerOrganizationId', 'actorId'] as const)('rejects different %s owner before building a replay', field => {
    expect(() => purchaseCommand(pending(), { ...scope, [field]: 'foreign' })).toThrow()
  })
  it.each(['commandKey', 'actorId', 'issuerOrganizationId', 'quoteHash', 'terms'] as const)('rejects %s mismatch before a journal may clear', field => {
    const value = receipt()
    if (field === 'terms') value.snapshot.terms.hash = 'b'.repeat(64)
    else value[field] = field === 'quoteHash' ? 'b'.repeat(64) : 'foreign'
    expect(() => purchaseReceipt({ state: 'RECORDED', receipt: value }, pending(), scope, currencies)).toThrow()
  })
  it('keeps UNKNOWN and malformed success responses unresolved', () => {
    for (const raw of [{ state: 'UNKNOWN', commandKey: key }, { receipt: receipt(), replayed: 'yes' }, { state: 'RECORDED', receipt: receipt(), extra: true }]) expect(() => purchaseReceipt(raw, pending(), scope, currencies)).toThrow()
  })
  it('rejects a business intent carrying transport fields or the source share token', () => {
    for (const extra of [{ expectedScope: scope }, { shareToken: 'secret' }, { commandKey: key }]) expect(() => validatePurchaseClientIntent({ ...pending().intent, ...extra }, scope)).toThrow()
  })
})
