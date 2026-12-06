/** Pure SQL-result DTO fixtures; no DB, business-service, auth or HTTP response is mocked/executed. */
import { describe, expect, it } from 'vitest'
import { networkPurchaseCurrencyPolicy } from '../src/network-pass-purchase-currency'
import { NetworkPassPurchaseError, networkPurchaseIntent, parseNetworkPurchaseCommand, parseNetworkPurchaseQuoteRequest } from '../src/network-pass-purchase.contract'
import { networkPurchaseDatabaseError, readNetworkPurchaseQuoteEnvelope, readNetworkPurchaseExecutionEnvelope, readNetworkPurchaseRecoveryEnvelope } from '../src/network-pass-purchase-protocol'
import { command, currencies, digest, key, quote, receipt, scope } from './network-purchase-fixtures'

const request = () => parseNetworkPurchaseQuoteRequest({ schemaVersion: 1, expectedScope: scope, shareToken: 'A'.repeat(43), buyerCustomerProfileId: 'issuer_buyer', beneficiaryCustomerProfileId: 'issuer_beneficiary' })
const execution = () => ({ receipt: receipt(), replayed: false, intent: networkPurchaseIntent(parseNetworkPurchaseCommand(command())) })
describe('STUVIN C3 pinned financial currency recognition', () => {
  it('uses pinned transaction precision and rejects unsupported codes', () => {
    const actual = networkPurchaseCurrencyPolicy()
    expect(actual.recognizedScale('USD')).toBe(2); expect(actual.recognizedScale('VND')).toBe(0); expect(actual.recognizedScale('KWD')).toBe(3)
    expect(actual.recognizedScale('ZZZ')).toBe(null); expect(actual.recognizedScale('usd')).toBe(null)
    expect(actual.recognizedScale('USD ')).toBe(null)
    expect(actual.recognizedScale('USD')).toBe(2)
  })
  it.each([['COP', 2], ['HUF', 2], ['IDR', 2], ['IQD', 3], ['MGA', 2], ['CLF', 4]] as const)('preserves financial minor units for %s independently of display rounding', (code, scale) => {
    expect(networkPurchaseCurrencyPolicy().recognizedScale(code)).toBe(scale)
  })
  it('rejects entries without a numeric minor unit and withdrawn codes for new registry-version-one quotes', () => {
    expect(networkPurchaseCurrencyPolicy().recognizedScale('XAU')).toBe(null)
    expect(networkPurchaseCurrencyPolicy().recognizedScale('BGN')).toBe(null)
  })
})
describe('STUVIN C3 quote SQL-result correlation', () => {
  it('accepts only the issued quote for the actual issuer, actor, buyer and beneficiary', () => {
    const result = readNetworkPurchaseQuoteEnvelope({ snapshot: quote(), quoteHash: digest }, scope, request(), 'quote_1', currencies)
    expect(result.quoteHash).toBe(digest); expect(result.snapshot.buyer.organizationId).toBe('issuer')
  })
  it.each(['quote', 'actor', 'issuer', 'buyer', 'beneficiary', 'hash', 'extra'])('rejects %s contradiction with an opaque result error', field => {
    const value = { snapshot: quote(), quoteHash: digest }
    if (field === 'quote') value.snapshot.quoteId = 'other_quote'
    if (field === 'actor') value.snapshot.buyer.actorId = 'other_actor'
    if (field === 'issuer') value.snapshot.buyer.organizationId = 'source_partner'
    if (field === 'buyer') value.snapshot.buyer.customerProfileId = 'other_buyer'
    if (field === 'beneficiary') value.snapshot.buyer.beneficiaryCustomerProfileId = 'other_beneficiary'
    if (field === 'hash') value.quoteHash = 'invalid'
    if (field === 'extra') Object.assign(value, { token: 'private' })
    expect(() => readNetworkPurchaseQuoteEnvelope(value, scope, request(), 'quote_1', currencies)).toThrowError(expect.objectContaining({ code: 'NETWORK_PURCHASE_RESULT_INVALID', status: 503 }))
  })
})
describe('STUVIN C3 purchase and recovery SQL-result correlation', () => {
  it('accepts an exact pending result and a replay without re-admitting its quote', () => {
    const pending = parseNetworkPurchaseCommand(command())
    expect(readNetworkPurchaseExecutionEnvelope(execution(), scope, pending, currencies).replayed).toBe(false)
    expect(readNetworkPurchaseExecutionEnvelope({ ...execution(), replayed: true }, scope, pending, currencies).replayed).toBe(true)
  })
  it.each(['intent', 'key', 'quoteHash', 'quoteId', 'terms', 'actor', 'issuer', 'replayed', 'extra'])('rejects %s result drift', field => {
    const value = execution()
    if (field === 'intent') value.intent.expectedQuoteHash = 'b'.repeat(64)
    if (field === 'key') value.receipt.commandKey = '11234567-89ab-4cde-8123-456789abcdef'
    if (field === 'quoteHash') value.receipt.quoteHash = 'b'.repeat(64)
    if (field === 'quoteId') value.receipt.snapshot.quoteId = 'other_quote'
    if (field === 'terms') value.receipt.snapshot.terms.hash = 'b'.repeat(64)
    if (field === 'actor') value.receipt.actorId = 'other_actor'
    if (field === 'issuer') value.receipt.issuerOrganizationId = 'source_partner'
    if (field === 'replayed') Object.assign(value, { replayed: 'true' })
    if (field === 'extra') Object.assign(value.intent, { paymentVerified: true })
    expect(() => readNetworkPurchaseExecutionEnvelope(value, scope, parseNetworkPurchaseCommand(command()), currencies)).toThrow()
  })
  it('binds UNKNOWN recovery to the requested key and rejects ambiguous envelopes', () => {
    expect(readNetworkPurchaseRecoveryEnvelope({ state: 'UNKNOWN', commandKey: key }, scope, key, currencies)).toEqual({ state: 'UNKNOWN', commandKey: key })
    expect(() => readNetworkPurchaseRecoveryEnvelope({ state: 'UNKNOWN', commandKey: '11234567-89ab-4cde-8123-456789abcdef' }, scope, key, currencies)).toThrow()
    expect(() => readNetworkPurchaseRecoveryEnvelope({ state: 'UNKNOWN', commandKey: key, receipt: receipt() }, scope, key, currencies)).toThrow()
  })
  it('returns a historical receipt for the same actor after session renewal without admission expiry checks', () => {
    const result = readNetworkPurchaseRecoveryEnvelope({ state: 'RECORDED', receipt: receipt() }, { ...scope, sessionId: 'new_session' }, key, currencies)
    expect(result.state).toBe('RECORDED')
  })
  it.each(['actorId', 'issuerOrganizationId'] as const)('rejects another recovery %s', field => {
    expect(() => readNetworkPurchaseRecoveryEnvelope({ state: 'RECORDED', receipt: receipt() }, { ...scope, [field]: 'other' }, key, currencies)).toThrow()
  })
})
describe('STUVIN C3 bounded SQL error protocol', () => {
  it.each(['55P03', '40P01'])('keeps %s uncertain and does not print database details', code => {
    let received: unknown
    try { networkPurchaseDatabaseError({ code: 'P2010', meta: { code, message: 'private SQL and capability NETWORK_PURCHASE_CUSTOMER_UNAVAILABLE' } }) } catch (error) {
      received = error
    }
    expect(received).toMatchObject({ code: 'NETWORK_PURCHASE_UNAVAILABLE', status: 503 }); expect(String(received)).not.toContain('private SQL')
  })
  it.each(['P2028', 'P2034'])('maps Prisma %s to an uncertain response', code => {
    expect(() => networkPurchaseDatabaseError({ code })).toThrowError(expect.objectContaining({ status: 503 }))
  })
  it('maps only fixed expected tags with a controlled PostgreSQL constraint/permission state', () => {
    expect(() => networkPurchaseDatabaseError({ meta: { code: '23514', message: 'ERROR: NETWORK_PURCHASE_QUOTE_EXPIRED' } })).toThrowError(expect.objectContaining({ code: 'NETWORK_PURCHASE_QUOTE_EXPIRED', status: 409 }))
    expect(() => networkPurchaseDatabaseError({ meta: { code: '42501', message: 'ERROR: NETWORK_PURCHASE_SESSION_UNAVAILABLE' } })).toThrowError(expect.objectContaining({ status: 401 }))
    expect(() => networkPurchaseDatabaseError({ meta: { code: '42703', message: 'NETWORK_PURCHASE_QUOTE_EXPIRED' } })).toThrowError(expect.objectContaining({ status: 503 }))
    expect(() => networkPurchaseDatabaseError({ meta: { code: '23514', message: 'NETWORK_PURCHASE_UNKNOWN_INJECTED_TAG' } })).toThrowError(expect.objectContaining({ status: 503 }))
  })
  it.each(['NETWORK_PURCHASE_BUYER_UNAVAILABLE', 'NETWORK_PURCHASE_BENEFICIARY_UNAUTHORIZED', 'NETWORK_PURCHASE_ISSUER_UNAVAILABLE', 'NETWORK_PURCHASE_STUDIO_UNAVAILABLE'])('recognizes actual draft SQL authority tag %s', message => {
    expect(() => networkPurchaseDatabaseError({ meta: { code: '42501', message } })).toThrowError(expect.objectContaining({ code: message, status: 403 }))
  })
  it('preserves a controlled local parser error without replacing its code', () => {
    const error = new NetworkPassPurchaseError()
    let received: unknown
    try { networkPurchaseDatabaseError(error) } catch (value) { received = value }
    expect(received).toBe(error)
  })
})
