/** Pure selector query/result/error fixtures only. No DB, service, HTTP or onboarding execution proof. */
import { describe, expect, it } from 'vitest'
import { parseNetworkPurchasePartyQuery, readNetworkPurchasePartyQuery, readNetworkPurchasePartyOptions, networkPurchasePartyPage, networkPurchasePartyDatabaseError } from '../src/network-pass-purchase-parties.contract'
const query = { after: null, limit: 2 }
describe('STUVIN bounded exact issuer-party selector queries', () => {
  it('uses explicit defaults and permits an empty first-page cursor', () => {
    expect(parseNetworkPurchasePartyQuery(new URLSearchParams())).toEqual({ after: null, limit: 25 })
    expect(parseNetworkPurchasePartyQuery(new URLSearchParams('after=&limit=50'))).toEqual({ after: null, limit: 50 })
    expect(parseNetworkPurchasePartyQuery(new URLSearchParams('after=profile_A-2&limit=1'))).toEqual({ after: 'profile_A-2', limit: 1 })
  })
  it.each(['limit=0', 'limit=51', 'limit=025', 'limit=1.0', 'limit=-1', 'limit=1e1', 'limit=', 'limit=999999999999999999999999999999'])('rejects invalid limits %s', raw => {
    expect(() => parseNetworkPurchasePartyQuery(new URLSearchParams(raw))).toThrow()
  })
  it.each(['after=a&after=b', 'after=&after=', 'limit=1&limit=2', 'limit=1&%6cimit=2'])('rejects duplicate keys %s', raw => {
    expect(() => parseNetworkPurchasePartyQuery(new URLSearchParams(raw))).toThrow()
  })
  it.each(['organizationId=other', 'email=a%40example.invalid', 'buyerId=foreign', 'search=private', 'shareToken=secret'])('rejects authority and enumeration parameters %s', raw => {
    expect(() => parseNetworkPurchasePartyQuery(new URLSearchParams(raw))).toThrow()
  })
  it.each(['a b', '../foreign', 'profile/foreign', 'hồ_sơ', 'a\n', 'a'.repeat(201)])('rejects noncanonical cursors %#', after => {
    expect(() => parseNetworkPurchasePartyQuery(new URLSearchParams({ after }))).toThrow()
  })
  it('revalidates programmatic service query shape and limit without widening it', () => {
    expect(readNetworkPurchasePartyQuery(query)).toEqual(query)
    for (const raw of [{ ...query, limit: 2.1 }, { ...query, limit: 0 }, { ...query, limit: 51 }, { ...query, organizationId: 'other' }]) expect(() => readNetworkPurchasePartyQuery(raw)).toThrow()
  })
})
describe('STUVIN deterministic minimal selector projections', () => {
  it('retains ASCII C-order IDs and minimal actual names', () => {
    expect(readNetworkPurchasePartyOptions([{ id: 'A', name: 'STUVIN payer' }, { id: 'a', name: 'STUVIN beneficiary' }], query)).toEqual([{ id: 'A', name: 'STUVIN payer' }, { id: 'a', name: 'STUVIN beneficiary' }])
  })
  it.each([
    [{ id: 'a', name: 'STUVIN profile' }, { id: 'a', name: 'STUVIN duplicate' }],
    [{ id: 'b', name: 'STUVIN profile' }, { id: 'a', name: 'STUVIN reversed' }],
    [{ id: 'a', name: 'STUVIN profile', email: 'private@example.invalid' }],
    [{ id: 'a', name: 'STUVIN profile', organizationId: 'other' }],
    [{ id: 'a', name: '' }], [{ id: 'a', name: '   ' }], [{ id: 'a', name: 'a\nprivate' }], [{ id: 'a', name: 'a'.repeat(501) }],
  ].map(rows => ({ rows })))('rejects duplicate/order/PII/invalid-name projection %#', ({ rows }) => {
    expect(() => readNetworkPurchasePartyOptions(rows, query)).toThrow(expect.objectContaining({ code: 'NETWORK_PURCHASE_PARTY_RESULT_INVALID', status: 503 }))
  })
  it('rejects rows on or before the requested cursor and any unbounded result', () => {
    expect(() => readNetworkPurchasePartyOptions([{ id: 'a', name: 'STUVIN profile' }], { after: 'a', limit: 2 })).toThrow()
    expect(() => readNetworkPurchasePartyOptions([{ id: 'a', name: 'STUVIN profile' }], { after: 'b', limit: 2 })).toThrow()
    expect(() => readNetworkPurchasePartyOptions(['a', 'b', 'c', 'd'].map(id => ({ id, name: 'STUVIN profile' })), query)).toThrow()
  })
  it('uses the last displayed ID as the next cursor and never silently truncates the final page', () => {
    const options = ['a', 'b', 'c'].map(id => ({ id, name: 'STUVIN profile' }))
    expect(networkPurchasePartyPage(readNetworkPurchasePartyOptions(options, query), query)).toEqual({ items: options.slice(0, 2), nextAfter: 'b' })
    expect(networkPurchasePartyPage(readNetworkPurchasePartyOptions(options.slice(0, 2), query), query)).toEqual({ items: options.slice(0, 2), nextAfter: null })
    expect(networkPurchasePartyPage([], query)).toEqual({ items: [], nextAfter: null })
  })
  it.each(['NETWORK_PURCHASE_BUYER_UNAVAILABLE', 'NETWORK_PURCHASE_BENEFICIARY_UNAVAILABLE', 'NETWORK_PURCHASE_BENEFICIARY_UNAUTHORIZED', 'NETWORK_PURCHASE_PORTAL_UNAVAILABLE', 'NETWORK_PURCHASE_ISSUER_UNAVAILABLE'])('keeps inaccessible-party tags opaque: %s', tag => {
    expect(() => networkPurchasePartyDatabaseError({ meta: { code: '42501', message: tag } })).toThrow(expect.objectContaining({ code: 'NETWORK_PURCHASE_PARTY_UNAVAILABLE', status: 403 }))
  })
  it('separates actual session expiry from opaque uncertain database failures', () => {
    expect(() => networkPurchasePartyDatabaseError({ meta: { code: '42501', message: 'NETWORK_PURCHASE_SESSION_UNAVAILABLE' } })).toThrow(expect.objectContaining({ code: 'NETWORK_PURCHASE_PARTY_SESSION_UNAVAILABLE', status: 401 }))
    for (const error of [{ meta: { code: '55P03', message: 'private SQL' } }, new Error('private credential'), { meta: { code: '23503', message: 'private profile' } }]) expect(() => networkPurchasePartyDatabaseError(error)).toThrow(expect.objectContaining({ code: 'NETWORK_PURCHASE_PARTY_UNAVAILABLE', status: 503 }))
  })
})
