/** Pure DTO fixtures only: no database, auth, provider, HTTP or purchase execution proof. */
import { describe, it, expect } from 'vitest'
import { assertNetworkPurchaseAdmission, assertNetworkPurchaseScope, assertNetworkPurchaseReceiptIntent, networkPurchaseIntent, parseNetworkPurchaseCommand,
  parseNetworkPurchaseQuoteRequest, readNetworkPurchasePrice, readNetworkPurchaseReceipt, readNetworkPurchaseSnapshot,
  readNetworkPurchaseBody, NETWORK_PURCHASE_MAX_BODY_BYTES, networkPurchaseExpectedHeaders, readNetworkPurchaseExpectedHeaders,
  type NetworkPurchaseCurrencyPolicy } from '../src/network-pass-purchase.contract'

const digest = 'a'.repeat(64), otherDigest = 'b'.repeat(64)
const currencies: NetworkPurchaseCurrencyPolicy = { recognizedScale: code => new Map([['USD', 2], ['VND', 0], ['KWD', 3]]).get(code) ?? null }
const scope = { issuerOrganizationId: 'issuer', actorId: 'buyer_user', sessionId: 'session_1' }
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
function command() { return { schemaVersion: 1, operation: 'PURCHASE', commandKey: key, confirmed: true, expectedScope: { ...scope }, quoteId: 'quote_1', expectedQuoteHash: digest, acceptedTermsHash: digest } }
function receipt() {
  return { schemaVersion: 1, commandId: 'command_1', commandKey: key, actorId: 'buyer_user', issuerOrganizationId: 'issuer', quoteHash: digest, snapshot: quote(),
    invoice: { id: 'invoice_1', organizationId: 'issuer', customerProfileId: 'issuer_buyer', amount: '110.0000', currency: 'USD', status: 'PENDING' },
    checkoutSessionId: 'checkout_1', status: 'PENDING_PAYMENT', recordedAt: now, paymentVerified: false, holderActivated: false }
}
describe('STUVIN C3 wire assertions and durable snapshot source proposal', () => {
  it('uses the same mandatory issuer/buyer/session header names on both sides of the wire', () => {
    const headers = new Headers(networkPurchaseExpectedHeaders(scope))
    expect(readNetworkPurchaseExpectedHeaders(headers)).toEqual(scope)
    headers.delete('x-stuvin-expected-session-id')
    expect(() => readNetworkPurchaseExpectedHeaders(headers)).toThrow()
  })
  it('rejects symbol and hidden unknown fields rather than silently dropping them', () => {
    const value = command()
    Object.defineProperty(value, 'injected', { value: 'foreign', enumerable: false })
    expect(() => parseNetworkPurchaseCommand(value)).toThrow()
    expect(() => parseNetworkPurchaseCommand({ ...command(), [Symbol('injected')]: true })).toThrow()
  })
  it('parses buyer quote intent while preserving the capability only in the request', () => {
    const parsed = parseNetworkPurchaseQuoteRequest({ schemaVersion: 1, expectedScope: scope, shareToken: 'A'.repeat(43), buyerCustomerProfileId: 'issuer_buyer', beneficiaryCustomerProfileId: 'issuer_beneficiary' })
    expect(parsed.expectedScope).toEqual(scope)
    expect(parsed.beneficiaryCustomerProfileId).toBe('issuer_beneficiary')
    expect(JSON.stringify(networkPurchaseIntent(parseNetworkPurchaseCommand(command())))).not.toContain('shareToken')
  })
  it.each(['amount', 'sellerOrganizationId', 'sourceOrganizationId', 'paymentVerified', 'holderId'])('rejects client-injected %s in a purchase command', name => {
    expect(() => parseNetworkPurchaseCommand({ ...command(), [name]: 'injected' })).toThrow()
  })
  it('requires exact confirmation, UUID key and complete asserted scope', () => {
    for (const value of [{ ...command(), confirmed: false }, { ...command(), commandKey: key.toUpperCase() }, { ...command(), expectedScope: { issuerOrganizationId: 'issuer', actorId: 'buyer_user' } }]) expect(() => parseNetworkPurchaseCommand(value)).toThrow()
  })
  it('changes only transport context when renewing a session or request key', () => {
    const a = parseNetworkPurchaseCommand(command()), b = parseNetworkPurchaseCommand({ ...command(), commandKey: '11234567-89ab-4cde-8123-456789abcdef', expectedScope: { ...scope, sessionId: 'session_2' } })
    expect(networkPurchaseIntent(a)).toEqual(networkPurchaseIntent(b))
    expect(networkPurchaseIntent(a)).not.toHaveProperty('expectedScope')
    expect(networkPurchaseIntent(a)).not.toHaveProperty('commandKey')
  })
  it.each(['issuerOrganizationId', 'actorId', 'sessionId'] as const)('rejects current %s context drift', field => {
    expect(() => assertNetworkPurchaseScope({ ...scope, [field]: 'different' }, scope)).toThrow()
  })
  it('validates a partner purchase snapshot and multiline terms', () => {
    const parsed = readNetworkPurchaseSnapshot(quote(), currencies)
    expect(parsed.source.organizationId).not.toBe(parsed.pass.issuerOrganizationId)
    expect(parsed.buyer.customerProfileId).not.toBe(parsed.buyer.beneficiaryCustomerProfileId)
    expect(parsed.terms.body).toContain('\n')
    expect(parsed.benefits.validity.duration).toEqual({ kind: 'ELAPSED_HOURS', hours: 720 })
  })
  it('requires an issuer-local binding only when the source is the issuer', () => {
    const value = quote(); value.source.organizationId = 'issuer'
    expect(() => readNetworkPurchaseSnapshot(value, currencies)).toThrow()
    value.source.binding = { kind: 'ISSUER_LOCAL', passVersion: 1 }
    expect(readNetworkPurchaseSnapshot(value, currencies).source.binding.kind).toBe('ISSUER_LOCAL')
  })
  it.each(['buyerTenant', 'passVersion', 'termsMissing', 'policyMissing', 'creditsChanged', 'priceChanged', 'currencyChanged'])('rejects %s snapshot drift', change => {
    const value = quote()
    if (change === 'buyerTenant') value.buyer.organizationId = 'source_partner'
    if (change === 'passVersion') value.source.binding.passVersion = 2
    if (change === 'termsMissing') value.terms.body = ''
    if (change === 'policyMissing') value.commercialPolicy.id = ''
    if (change === 'creditsChanged') value.benefits.credits.count = 11
    if (change === 'priceChanged') value.pass.price = '99.0000'
    if (change === 'currencyChanged') value.pass.currency = 'VND'
    expect(() => readNetworkPurchaseSnapshot(value, currencies)).toThrow()
  })
  it('does not infer an unlimited entitlement from nullable pass credits', () => {
    const value = quote(); value.pass.credits = null
    expect(() => readNetworkPurchaseSnapshot(value, currencies)).toThrow()
    value.benefits.credits = { kind: 'UNLIMITED' }
    expect(readNetworkPurchaseSnapshot(value, currencies).benefits.credits).toEqual({ kind: 'UNLIMITED' })
    value.pass.credits = 10
    expect(() => readNetworkPurchaseSnapshot(value, currencies)).toThrow()
  })
  it('requires an explicit validity start event, duration and deadline semantics', () => {
    const value = quote(); value.benefits.validity.duration = { kind: 'CALENDAR_DAYS', days: 30, timezone: 'America/New_York', endRule: 'SAME_LOCAL_TIME', gap: 'SHIFT_FORWARD', fold: 'EARLIER' }
    expect(readNetworkPurchaseSnapshot(value, currencies).benefits.validity.duration.kind).toBe('CALENDAR_DAYS')
    value.benefits.validity.duration.timezone = '+07:00'
    expect(() => readNetworkPurchaseSnapshot(value, currencies)).toThrow()
    value.benefits.validity.duration = { kind: 'ELAPSED_HOURS', hours: 719 }
    expect(() => readNetworkPurchaseSnapshot(value, currencies)).toThrow()
    value.benefits.validity.duration.hours = 720; value.benefits.validity.activationDeadline = { days: 5, anchor: 'PAYMENT_VERIFIED' }
    expect(() => readNetworkPurchaseSnapshot(value, currencies)).toThrow()
    value.benefits.validity.startEvent = 'FIRST_USE'
    expect(readNetworkPurchaseSnapshot(value, currencies).benefits.validity.activationDeadline).toEqual({ days: 5, anchor: 'PAYMENT_VERIFIED' })
  })
  it.each(['ZZZ', 'usd', 'USD '])('rejects unsupported or noncanonical currency %s', currency => {
    expect(() => readNetworkPurchasePrice({ ...price(), currency }, currencies)).toThrow()
  })
  it('rejects missing tax treatment and a hidden tax total', () => {
    const value = price()
    expect(() => readNetworkPurchasePrice({ ...value, tax: null }, currencies)).toThrow()
    expect(() => readNetworkPurchasePrice({ ...value, taxAmount: '0.0000' }, currencies)).toThrow()
    expect(() => readNetworkPurchasePrice({ ...value, totalAmount: '109.9900' }, currencies)).toThrow()
  })
  it('uses exact half-up arithmetic in declared currency minor units', () => {
    const value = price(); Object.assign(value, { listedAmount: '0.0500', netAmount: '0.0500', taxAmount: '0.0100', totalAmount: '0.0600' })
    value.tax.components = [{ id: 'vat', baseAmount: '0.0500', rateBasisPoints: 1000, amount: '0.0100', basis: { kind: 'NET_AMOUNT' } }]
    expect(readNetworkPurchasePrice(value, currencies).taxAmount).toBe('0.0100')
    value.tax.components[0]!.amount = '0.0000'
    expect(() => readNetworkPurchasePrice(value, currencies)).toThrow()
  })
  it('supports inclusive tax and canonical component ordering without Number conversion', () => {
    const value = price(); value.tax.mode = 'INCLUSIVE'; value.listedAmount = '110.0000'
    value.tax.components = [{ id: 'z', baseAmount: '100.0000', rateBasisPoints: 500, amount: '5.0000', basis: { kind: 'NET_AMOUNT' } }, { id: 'a', baseAmount: '100.0000', rateBasisPoints: 500, amount: '5.0000', basis: { kind: 'NET_AMOUNT' } }]
    expect(readNetworkPurchasePrice(value, currencies).tax.components.map(component => component.id)).toEqual(['a', 'z'])
    value.tax.components[1]!.id = 'z'
    expect(() => readNetworkPurchasePrice(value, currencies)).toThrow()
  })
  it('accepts a large amount beyond safe Number minor units without losing a cent', () => {
    const value = price(); Object.assign(value, { listedAmount: '999999999999999.9900', netAmount: '999999999999999.9900', totalAmount: '999999999999999.9900', taxAmount: '0.0000' })
    value.tax.mode = 'NO_TAX'; value.tax.components = []
    expect(readNetworkPurchasePrice(value, currencies).totalAmount).toBe('999999999999999.9900')
  })
  it('requires currency precision at each price and tax component boundary', () => {
    const value = price(); value.netAmount = '100.0001'
    expect(() => readNetworkPurchasePrice(value, currencies)).toThrow()
    Object.assign(value, { currency: 'VND', scale: 0, netAmount: '100.0000' })
    expect(readNetworkPurchasePrice(value, currencies).scale).toBe(0)
    value.tax.components[0]!.baseAmount = '100.1000'
    expect(() => readNetworkPurchasePrice(value, currencies)).toThrow()
    Object.assign(value, { currency: 'KWD', scale: 3 }); value.tax.components[0]!.baseAmount = '100.0000'
    expect(readNetworkPurchasePrice(value, currencies).scale).toBe(3)
  })
  it('accepts explicit zero-price no-tax terms without declaring payment or activation', () => {
    const value = quote(); value.pass.price = '0.0000'; Object.assign(value.price, { listedAmount: '0.0000', netAmount: '0.0000', taxAmount: '0.0000', totalAmount: '0.0000' }); value.price.tax.mode = 'EXEMPT'; value.price.tax.components = []
    expect(readNetworkPurchaseSnapshot(value, currencies).price.totalAmount).toBe('0.0000')
  })
  it.each(['issuedBefore', 'atExpiry', 'wrongHash', 'wrongTerms', 'wrongBuyer', 'wrongIssuer'])('rejects %s at purchase admission', change => {
    const value = readNetworkPurchaseSnapshot(quote(), currencies), input = parseNetworkPurchaseCommand(command())
    let clock = now, verified = digest
    if (change === 'issuedBefore') clock = '2029-12-31T23:59:59.999Z'
    if (change === 'atExpiry') clock = value.expiresAt
    if (change === 'wrongHash') verified = otherDigest
    if (change === 'wrongTerms') input.acceptedTermsHash = otherDigest
    if (change === 'wrongBuyer') value.buyer.actorId = 'another_user'
    if (change === 'wrongIssuer') value.pass.issuerOrganizationId = 'source_partner'
    expect(() => assertNetworkPurchaseAdmission(scope, input, value, verified, clock)).toThrow()
  })
  it('accepts admission only with matching current context and verified quote hash', () => {
    expect(() => assertNetworkPurchaseAdmission(scope, parseNetworkPurchaseCommand(command()), readNetworkPurchaseSnapshot(quote(), currencies), digest, now)).not.toThrow()
  })
  it.each(['invalidCalendar', 'timezoneOffset', 'noExpiry', 'reversed', 'unbounded'])('rejects %s quote times', change => {
    const value = quote()
    if (change === 'invalidCalendar') value.issuedAt = '2030-02-30T00:00:00.000Z'
    if (change === 'timezoneOffset') value.issuedAt = '2030-01-01T00:00:00.000+00:00'
    if (change === 'noExpiry') value.expiresAt = ''
    if (change === 'reversed') value.expiresAt = '2029-01-01T00:00:00.000Z'
    if (change === 'unbounded') value.expiresAt = '2030-01-03T00:00:00.000Z'
    expect(() => readNetworkPurchaseSnapshot(value, currencies)).toThrow()
  })
  it('keeps LF and tab terms byte-for-byte while rejecting CR and control injection', () => {
    const value = quote(); value.terms.body = 'STUVIN terms\n\tSecond paragraph.'
    expect(readNetworkPurchaseSnapshot(value, currencies).terms.body).toBe(value.terms.body)
    for (const character of ['\r', String.fromCharCode(0), String.fromCharCode(127)]) {
      value.terms.body = 'STUVIN terms' + character
      expect(() => readNetworkPurchaseSnapshot(value, currencies)).toThrow()
    }
  })
  it('reads an immutable pending receipt without inventing payment or holder proof', () => {
    const parsed = readNetworkPurchaseReceipt(receipt(), currencies)
    expect(parsed.invoice.organizationId).toBe('issuer'); expect(parsed.paymentVerified).toBe(false); expect(parsed.holderActivated).toBe(false)
  })
  it('distinguishes zero-price pending activation from a positive pending collection', () => {
    const value = receipt(); value.snapshot.pass.price = '0.0000'
    Object.assign(value.snapshot.price, { listedAmount: '0.0000', netAmount: '0.0000', taxAmount: '0.0000', totalAmount: '0.0000' })
    value.snapshot.price.tax.mode = 'NO_TAX'; value.snapshot.price.tax.components = []; value.invoice.amount = '0.0000'
    expect(() => readNetworkPurchaseReceipt(value, currencies)).toThrow()
    value.status = 'AWAITING_ACTIVATION'
    const parsed = readNetworkPurchaseReceipt(value, currencies)
    expect(parsed.status).toBe('AWAITING_ACTIVATION'); expect(parsed.paymentVerified).toBe(false); expect(parsed.holderActivated).toBe(false)
    const positive = receipt(); positive.status = 'AWAITING_ACTIVATION'
    expect(() => readNetworkPurchaseReceipt(positive, currencies)).toThrow()
  })
  it('accepts the full valid int4 pass version without truncation', () => {
    const value = quote(); value.pass.version = 2_147_483_647; value.source.binding.passVersion = 2_147_483_647
    expect(readNetworkPurchaseSnapshot(value, currencies).pass.version).toBe(2_147_483_647)
  })
  it('correlates a recovered receipt to the original actor, issuer, quote and command before journal clearing', () => {
    const parsed = readNetworkPurchaseReceipt(receipt(), currencies), input = parseNetworkPurchaseCommand(command())
    expect(() => assertNetworkPurchaseReceiptIntent(scope, input, parsed)).not.toThrow()
    for (const field of ['commandKey', 'quoteHash', 'actorId', 'issuerOrganizationId'] as const) {
      expect(() => assertNetworkPurchaseReceiptIntent(scope, input, { ...parsed, [field]: 'different' })).toThrow()
    }
    const changed = structuredClone(parsed); changed.snapshot.quoteId = 'quote_other'
    expect(() => assertNetworkPurchaseReceiptIntent(scope, input, changed)).toThrow()
    changed.snapshot.quoteId = input.quoteId; changed.snapshot.terms.hash = otherDigest
    expect(() => assertNetworkPurchaseReceiptIntent(scope, input, changed)).toThrow()
    // A historical exact result can be recovered after its admission window; no new purchase is admitted here.
    expect(() => assertNetworkPurchaseReceiptIntent({ ...scope, sessionId: 'renewed' }, { ...input, expectedScope: { ...scope, sessionId: 'renewed' } }, parsed)).not.toThrow()
  })
  it('rejects an unrelated simple-tax base and binds explicit policy bases to their commercial policy hash', () => {
    const value = quote()
    Object.assign(value.price, { taxAmount: '1.0000', totalAmount: '101.0000' })
    Object.assign(value.price.tax.components[0]!, { baseAmount: '10.0000', amount: '1.0000' })
    expect(() => readNetworkPurchaseSnapshot(value, currencies)).toThrow()
    Object.assign(value.price.tax.components[0]!, { basis: { kind: 'POLICY_BASE', policyHash: digest, rule: 'Declared partial taxable base in actual policy; source parser does not establish this policy.' } })
    expect(readNetworkPurchaseSnapshot(value, currencies).price.taxAmount).toBe('1.0000')
    value.commercialPolicy.hash = otherDigest
    expect(() => readNetworkPurchaseSnapshot(value, currencies)).toThrow()
  })
  it.each(['invoiceTenant', 'invoiceBuyer', 'invoiceAmount', 'invoiceCurrency', 'paid', 'active', 'receiptActor', 'recordedAfterExpiry'])('rejects %s receipt contradiction', change => {
    const value = receipt()
    if (change === 'invoiceTenant') value.invoice.organizationId = 'source_partner'
    if (change === 'invoiceBuyer') value.invoice.customerProfileId = 'foreign_buyer'
    if (change === 'invoiceAmount') value.invoice.amount = '100.0000'
    if (change === 'invoiceCurrency') value.invoice.currency = 'VND'
    if (change === 'paid') value.paymentVerified = true
    if (change === 'active') value.holderActivated = true
    if (change === 'receiptActor') value.actorId = 'another_user'
    if (change === 'recordedAfterExpiry') value.recordedAt = value.snapshot.expiresAt
    expect(() => readNetworkPurchaseReceipt(value, currencies)).toThrow()
  })
})

describe('STUVIN C3 bounded request stream fixture checks', () => {
  const headers = () => new Headers({ 'content-type': 'application/json; charset="utf-8"', 'content-length': '1' })
  function request(chunks: Uint8Array<ArrayBuffer>[], onCancel: () => void = () => undefined) {
    let index = 0
    return { headers: headers(), body: new ReadableStream<Uint8Array<ArrayBuffer>>({
      pull(controller) { if (index < chunks.length) controller.enqueue(chunks[index++]!); else controller.close() },
      cancel: onCancel,
    }) }
  }
  it('decodes multibyte JSON split across stream chunks', async () => {
    const raw = new TextEncoder().encode(JSON.stringify({ message: 'STUVIN tiếng Việt' }))
    const decoded = await readNetworkPurchaseBody(request(Array.from(raw, byte => Uint8Array.of(byte))))
    expect(decoded).toEqual({ message: 'STUVIN tiếng Việt' })
  })
  it('accepts an exact byte cap and rejects a larger body despite a forged content length', async () => {
    const exact = '"' + 'a'.repeat(NETWORK_PURCHASE_MAX_BODY_BYTES - 2) + '"'
    expect(await readNetworkPurchaseBody(request([new TextEncoder().encode(exact)]))).toBe('a'.repeat(NETWORK_PURCHASE_MAX_BODY_BYTES - 2))
    let cancelled = false
    const over = { headers: headers(), body: new ReadableStream<Uint8Array<ArrayBuffer>>({
      start(controller) { controller.enqueue(new Uint8Array(NETWORK_PURCHASE_MAX_BODY_BYTES + 1)) },
      cancel() { cancelled = true },
    }) }
    await expect(readNetworkPurchaseBody(over)).rejects.toMatchObject({ status: 413 })
    expect(cancelled).toBe(true); expect(over.body.locked).toBe(false)
  })
  it.each(['text/plain', 'application/json; charset=latin1', 'application/json; boundary=other'])('rejects %s before consuming the body', async contentType => {
    const value = request([new TextEncoder().encode('{}')]); value.headers.set('content-type', contentType)
    await expect(readNetworkPurchaseBody(value)).rejects.toMatchObject({ status: 415 })
    expect(value.body.locked).toBe(false)
  })
  it('rejects malformed UTF-8 and JSON and releases the reader', async () => {
    for (const bytes of [Uint8Array.of(0xc3, 0x28), new TextEncoder().encode('{broken')]) {
      const value = request([bytes]); await expect(readNetworkPurchaseBody(value)).rejects.toThrow(); expect(value.body.locked).toBe(false)
    }
    await expect(readNetworkPurchaseBody({ headers: headers(), body: null })).rejects.toThrow()
  })
})
