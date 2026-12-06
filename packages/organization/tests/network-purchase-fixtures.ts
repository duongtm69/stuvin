import type { NetworkPurchaseCurrencyPolicy } from '../src/network-pass-purchase.contract'
export const digest = 'a'.repeat(64)
export const currencies: NetworkPurchaseCurrencyPolicy = { recognizedScale: code => new Map([['USD', 2], ['VND', 0], ['KWD', 3]]).get(code) ?? null }
export const scope = { issuerOrganizationId: 'issuer', actorId: 'buyer_user', sessionId: 'session_1' }
export const key = '01234567-89ab-4cde-8123-456789abcdef'
const now = '2030-01-01T00:01:00.000Z'
function price() {
  return { currency: 'USD', scale: 2, listedAmount: '100.0000', netAmount: '100.0000', taxAmount: '10.0000', totalAmount: '110.0000',
    tax: { policyId: 'tax_policy', policyVersion: 1, mode: 'EXCLUSIVE', jurisdiction: 'Declared fixture jurisdiction', reason: 'STUVIN explicit fixture tax treatment', rounding: 'HALF_UP',
      components: [{ id: 'vat', baseAmount: '100.0000', rateBasisPoints: 1000, amount: '10.0000', basis: { kind: 'NET_AMOUNT' } }] } }
}
export function quote() {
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
export function command() { return { schemaVersion: 1, operation: 'PURCHASE', commandKey: key, confirmed: true, expectedScope: { ...scope }, quoteId: 'quote_1', expectedQuoteHash: digest, acceptedTermsHash: digest } }
export function receipt() {
  return { schemaVersion: 1, commandId: 'command_1', commandKey: key, actorId: 'buyer_user', issuerOrganizationId: 'issuer', quoteHash: digest, snapshot: quote(),
    invoice: { id: 'invoice_1', organizationId: 'issuer', customerProfileId: 'issuer_buyer', amount: '110.0000', currency: 'USD', status: 'PENDING' },
    checkoutSessionId: 'checkout_1', status: 'PENDING_PAYMENT', recordedAt: now, paymentVerified: false, holderActivated: false }
}
