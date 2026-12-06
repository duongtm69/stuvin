/** Pure contract/SQL-result DTO and stream fixtures only; no service, database, auth or HTTP execution proof. */
import { describe, expect, it } from 'vitest'
import { networkPurchaseCurrencyPolicy } from '../src/network-pass-purchase-currency'
import { readNetworkPurchasePrice, readNetworkPurchasePolicyPrice } from '../src/network-pass-purchase.contract'
import { NetworkPassPurchasePolicyError, readNetworkPurchasePolicyConfiguration, parseNetworkPurchasePolicyCommand,
  readNetworkPurchasePolicyRow, readNetworkPurchasePolicyRpc, assertNetworkPurchasePolicyCommand,
  readNetworkPurchasePolicyBody, NETWORK_PURCHASE_POLICY_MAX_BODY_BYTES } from '../src/network-pass-purchase-policy.contract'
import { networkPurchasePolicyDatabaseError } from '../src/network-pass-purchase-policy-protocol'
const currencies = networkPurchaseCurrencyPolicy(), digest = 'a'.repeat(64)
const scope = { issuerOrganizationId: 'issuer', actorId: 'staff', sessionId: 'current_session' }
const key = '01234567-89ab-4cde-8123-456789abcdef', policyId = '11234567-89ab-4cde-8123-456789abcdef'
function configuration() {
  return { schemaVersion: 1, passVersion: 1, price: { currency: 'USD', scale: 2, listedAmount: '100.0000', netAmount: '100.0000', taxAmount: '10.0000', totalAmount: '110.0000',
    tax: { policyId: 'declared_tax', policyVersion: 1, mode: 'EXCLUSIVE', jurisdiction: 'Declared fixture jurisdiction', reason: 'STUVIN explicit fixture policy', rounding: 'HALF_UP', components: [
      { id: 'component', baseAmount: '100.0000', rateBasisPoints: 1000, amount: '10.0000', basis: { kind: 'POLICY_BASE', rule: 'STUVIN explicit fixed-pass taxable base' } },
    ] } }, benefits: { credits: { kind: 'LIMITED', count: 10 }, validity: { startEvent: 'FIRST_USE', activationDeadline: { days: 30, anchor: 'PAYMENT_VERIFIED' }, duration: { kind: 'CALENDAR_DAYS', days: 30, timezone: 'Asia/Ho_Chi_Minh', endRule: 'END_OF_LOCAL_DAY', gap: 'SHIFT_FORWARD', fold: 'EARLIER' } } }, terms: { id: 'terms', version: 1, body: 'STUVIN declared fixture terms.\nSecond paragraph.' } }
}
function command() { return { schemaVersion: 1, confirmed: true, commandKey: key, expectedScope: { ...scope }, expectedVersion: 0, configuration: configuration() } }
function row() { return { id: policyId, issuerOrganizationId: scope.issuerOrganizationId, passId: 'pass', passVersion: 1, version: 1, expectedVersion: 0, actorId: scope.actorId, commandKey: key, policyHash: digest, configuration: configuration(), recordedAt: '2030-01-01T00:00:00.000Z', registryVersion: 1, currency: 'USD', currencyScale: 2, policyHashVerified: true, intentHashVerified: true } }
function read(raw: unknown) { return readNetworkPurchasePolicyRow(raw, scope, 'pass', currencies) }
function stream(chunks: Uint8Array<ArrayBuffer>[], type = 'application/json', declaredLength = '1') {
  return { headers: new Headers({ 'content-type': type, 'content-length': declaredLength }), body: new ReadableStream<Uint8Array<ArrayBuffer>>({ start(controller) { for (const chunk of chunks) controller.enqueue(chunk); controller.close() } }) }
}
describe('STUVIN exact raw policy and unchanged snapshot money boundaries', () => {
  it('accepts raw POLICY_BASE without a synthetic hash and keeps snapshot policyHash mandatory', () => {
    const raw = configuration().price
    expect(readNetworkPurchasePolicyPrice(raw, currencies).tax.components[0]?.basis).toEqual(raw.tax.components[0]?.basis)
    expect(() => readNetworkPurchasePrice(raw, currencies)).toThrow()
    const snapshot = structuredClone(raw) as typeof raw & { tax: { components: Array<{ basis: { policyHash?: string } }> } }
    snapshot.tax.components[0]!.basis.policyHash = digest
    expect(readNetworkPurchasePrice(snapshot, currencies).totalAmount).toBe('110.0000')
    expect(() => readNetworkPurchasePolicyPrice(snapshot, currencies)).toThrow()
  })
  it('uses exact bigint arithmetic for amounts beyond Number safe integer range', () => {
    const raw = configuration(); raw.price.listedAmount = raw.price.netAmount = '900719925474099.0000'; raw.price.taxAmount = '0.0000'; raw.price.totalAmount = raw.price.netAmount; raw.price.tax.mode = 'NO_TAX'; raw.price.tax.components = []
    expect(readNetworkPurchasePolicyConfiguration(raw, currencies).price.totalAmount).toBe('900719925474099.0000')
    raw.price.totalAmount = '900719925474099.0100'; expect(() => readNetworkPurchasePolicyConfiguration(raw, currencies)).toThrow()
  })
  it.each([['XYZ', 2], ['USD', 0], ['VND', 2], ['IQD', 2]] as const)('rejects unsupported or wrong currency precision %s/%s', (currency, scale) => {
    const raw = configuration(); raw.price.currency = currency; raw.price.scale = scale; expect(() => readNetworkPurchasePolicyConfiguration(raw, currencies)).toThrow()
  })
  it.each(['rate', 'base', 'amount', 'total', 'extraHash'] as const)('rejects a malformed tax selection: %s', kind => {
    const raw = configuration(), component = raw.price.tax.components[0]!
    if (kind === 'rate') component.rateBasisPoints = 1000.1
    if (kind === 'base') component.baseAmount = '100.0010'
    if (kind === 'amount') component.amount = '9.9900'
    if (kind === 'total') raw.price.totalAmount = '109.9900'
    if (kind === 'extraHash') Object.assign(component.basis, { policyHash: digest })
    expect(() => readNetworkPurchasePolicyConfiguration(raw, currencies)).toThrow()
  })
  it('rejects hashed raw terms and enforces the full 20000 UTF-16-unit body limit', () => {
    const raw = configuration(); raw.terms.body = '😀'.repeat(10000)
    expect(readNetworkPurchasePolicyConfiguration(raw, currencies).terms.body.length).toBe(20000)
    raw.terms.body += 'a'; expect(() => readNetworkPurchasePolicyConfiguration(raw, currencies)).toThrow()
    raw.terms.body = 'STUVIN terms'; Object.assign(raw.terms, { hash: digest }); expect(() => readNetworkPurchasePolicyConfiguration(raw, currencies)).toThrow()
  })
  it.each(['fractionalDays', 'deadlineAnchor', 'zone', 'credits', 'extra'] as const)('retains exact benefits rules: %s', kind => {
    const raw = configuration()
    if (kind === 'fractionalDays') Object.assign(raw.benefits.validity, { duration: { kind: 'ELAPSED_HOURS', hours: 25 } })
    if (kind === 'deadlineAnchor') raw.benefits.validity.activationDeadline.anchor = 'SERVER_NOW'
    if (kind === 'zone') raw.benefits.validity.duration.timezone = '+07:00'
    if (kind === 'credits') raw.benefits.credits.count = 0
    if (kind === 'extra') Object.assign(raw.benefits, { activateNow: true })
    expect(() => readNetworkPurchasePolicyConfiguration(raw, currencies)).toThrow()
  })
  it.each(['unconfirmed', 'negativeVersion', 'overflowVersion', 'extraMoney', 'scopeShape', 'invalidKey'] as const)('rejects invalid confirmed command: %s', kind => {
    const raw = command()
    if (kind === 'unconfirmed') raw.confirmed = false
    if (kind === 'negativeVersion') raw.expectedVersion = -1
    if (kind === 'overflowVersion') raw.expectedVersion = 2147483647
    if (kind === 'extraMoney') Object.assign(raw, { price: '1.0000' })
    if (kind === 'scopeShape') Object.assign(raw.expectedScope, { organizationId: 'issuer' })
    if (kind === 'invalidKey') raw.commandKey = 'generate-a-new-key'
    expect(() => parseNetworkPurchasePolicyCommand(raw, currencies)).toThrow(NetworkPassPurchasePolicyError)
  })
})
describe('STUVIN stored policy result correlation', () => {
  it('correlates original actor/key/intent while allowing a renewed signed session', () => {
    const stored = read(row()), parsed = parseNetworkPurchasePolicyCommand(command(), currencies)
    expect(() => assertNetworkPurchasePolicyCommand(stored, { ...scope, sessionId: 'renewed_session' }, 'pass', parsed)).not.toThrow()
    expect(stored).not.toHaveProperty('sessionId'); expect(stored).not.toHaveProperty('auditId'); expect(stored).not.toHaveProperty('outboxId')
  })
  it.each(['issuer', 'pass', 'passVersion', 'version', 'registry', 'currency', 'precision', 'policyProof', 'intentProof', 'timestamp', 'extra'] as const)('rejects malformed stored evidence: %s', kind => {
    const raw = row()
    if (kind === 'issuer') raw.issuerOrganizationId = 'other'
    if (kind === 'pass') raw.passId = 'other'
    if (kind === 'passVersion') raw.passVersion = 2
    if (kind === 'version') raw.version = 2
    if (kind === 'registry') raw.registryVersion = 2
    if (kind === 'currency') raw.currency = 'EUR'
    if (kind === 'precision') raw.currencyScale = 3
    if (kind === 'policyProof') raw.policyHashVerified = false
    if (kind === 'intentProof') raw.intentHashVerified = false
    if (kind === 'timestamp') raw.recordedAt = 'yesterday'
    if (kind === 'extra') Object.assign(raw, { sessionId: 'old_secret_session' })
    expect(() => read(raw)).toThrow(expect.objectContaining({ code: 'NETWORK_PURCHASE_POLICY_RESULT_INVALID', status: 503 }))
  })
  it.each(['actor', 'key', 'expectedVersion', 'terms'] as const)('rejects a replay returned for changed command: %s', kind => {
    const stored = read(row()), parsed = parseNetworkPurchasePolicyCommand(command(), currencies)
    if (kind === 'actor') stored.actorId = 'other'
    if (kind === 'key') stored.commandKey = policyId
    if (kind === 'expectedVersion') stored.expectedVersion = 1
    if (kind === 'terms') stored.configuration.terms.body = 'STUVIN altered terms'
    expect(() => assertNetworkPurchasePolicyCommand(stored, scope, 'pass', parsed)).toThrow(expect.objectContaining({ code: 'NETWORK_PURCHASE_POLICY_RESULT_INVALID' }))
  })
  it('requires exact policy RPC result fields and real boolean replay', () => {
    const raw = { policyId, version: 1, policyHash: digest, replayed: true }
    expect(readNetworkPurchasePolicyRpc(raw)).toEqual(raw)
    expect(() => readNetworkPurchasePolicyRpc({ ...raw, replayed: 'true' })).toThrow()
    expect(() => readNetworkPurchasePolicyRpc({ ...raw, auditId: 'extra' })).toThrow()
  })
  it.each([['NETWORK_PASS_MEMBERSHIP_UNAVAILABLE', 'NETWORK_PURCHASE_POLICY_PERMISSION_REQUIRED', 403], ['NETWORK_PASS_PERMISSION_REQUIRED', 'NETWORK_PURCHASE_POLICY_PERMISSION_REQUIRED', 403], ['NETWORK_PURCHASE_SESSION_UNAVAILABLE', 'NETWORK_PURCHASE_POLICY_SESSION_UNAVAILABLE', 401], ['NETWORK_PURCHASE_COMMAND_CONFLICT', 'NETWORK_PURCHASE_POLICY_COMMAND_CONFLICT', 409], ['NETWORK_PURCHASE_POLICY_CHANGED', 'NETWORK_PURCHASE_POLICY_CHANGED', 409]] as const)('maps controlled actual SQL tag %s', (tag, code, status) => {
    expect(() => networkPurchasePolicyDatabaseError({ meta: { code: '23514', message: tag } })).toThrow(expect.objectContaining({ code, status }))
  })
  it('keeps lock, constraint and unexpected failures opaque and uncertain', () => {
    for (const error of [{ meta: { code: '55P03', message: 'secret SQL' } }, { meta: { code: '23503', message: 'secret SQL' } }, new Error('private credential')]) {
      expect(() => networkPurchasePolicyDatabaseError(error)).toThrow(expect.objectContaining({ code: 'NETWORK_PURCHASE_POLICY_UNAVAILABLE', status: 503 }))
    }
  })
})
describe('STUVIN policy bounded request stream', () => {
  it('accepts maximum Unicode terms larger than 16KiB and split UTF-8 without trusting Content-Length', async () => {
    const raw = command(); raw.configuration.terms.body = '😀'.repeat(10000)
    const bytes = new TextEncoder().encode(JSON.stringify(raw)), request = stream([bytes.slice(0, 19), bytes.slice(19, 23), bytes.slice(23)])
    expect(bytes.byteLength).toBeGreaterThan(16384); expect(parseNetworkPurchasePolicyCommand(await readNetworkPurchasePolicyBody(request), currencies).configuration.terms.body.length).toBe(20000)
  })
  it('cancels and releases an oversized reader after the actual byte cap', async () => {
    let cancelled = false
    const body = new ReadableStream<Uint8Array<ArrayBuffer>>({ start(controller) { controller.enqueue(new Uint8Array(NETWORK_PURCHASE_POLICY_MAX_BODY_BYTES + 1)) }, cancel() { cancelled = true } })
    await expect(readNetworkPurchasePolicyBody({ headers: new Headers({ 'content-type': 'application/json', 'content-length': '1' }), body })).rejects.toMatchObject({ code: 'NETWORK_PURCHASE_POLICY_BODY_TOO_LARGE', status: 413 })
    expect(cancelled).toBe(true); expect(body.locked).toBe(false)
  })
  it.each(['text/plain', 'application/json; charset=latin1', 'application/json; charset=utf-8; unexpected=yes'])('rejects content type %s', async type => {
    await expect(readNetworkPurchasePolicyBody(stream([new TextEncoder().encode('{}')], type))).rejects.toMatchObject({ status: 415 })
  })
  it.each([new Uint8Array([0xc3, 0x28]), new TextEncoder().encode('{}{}'), new TextEncoder().encode('{')])('rejects invalid UTF-8, trailing JSON and incomplete JSON %#', async bytes => {
    const request = stream([bytes]); await expect(readNetworkPurchasePolicyBody(request)).rejects.toMatchObject({ code: 'NETWORK_PURCHASE_POLICY_INPUT_INVALID' }); expect(request.body.locked).toBe(false)
  })
})
