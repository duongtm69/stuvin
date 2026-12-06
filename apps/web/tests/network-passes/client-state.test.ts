import { describe, expect, it } from 'vitest'
import { canReleaseRejectedCommand, commandReceipt, moneyLabel, readPending, readTerms, scopeHeaders, storageKey, type PendingCommand } from '../../components/network-passes/client-state'

const scope = { organizationId: 'studio-one', actorId: 'actor-one' }
const pending: PendingCommand = { version: 1, scope, endpoint: '/api/networks/passes', operation: 'CREATE_PASS', label: 'STUVIN create pass', body: { commandKey: '1234567890abcdef', confirmed: true, name: 'STUVIN pass', price: '999999999999999.1234' } }
const receipt = { commandId: 'command-one', commandKey: pending.body.commandKey, ...scope, issuerOrganizationId: scope.organizationId, operation: 'CREATE_PASS', passId: 'pass-one', version: 1, status: 'ACTIVE', checkoutAvailable: false }

describe('Network pass request recovery boundaries', () => {
  it('retains the exact decimal, key and body across reload for the same studio and actor', () => {
    expect(readPending(JSON.stringify(pending), scope)).toEqual(pending)
    expect(readPending(JSON.stringify(pending), scope).body.price).toBe('999999999999999.1234')
    expect(scopeHeaders(scope)).toEqual({ 'x-network-pass-workspace': 'studio-one', 'x-network-pass-actor': 'actor-one' })
  })
  it('never restores an old body into a different studio or signed-in actor', () => {
    for (const other of [{ ...scope, organizationId: 'studio-two' }, { ...scope, actorId: 'actor-two' }]) {
      expect(storageKey(other)).not.toBe(storageKey(scope))
      expect(() => readPending(JSON.stringify(pending), other)).toThrow('NETWORK_PENDING_INVALID')
    }
  })
  it('fails closed for malformed storage, missing confirmation and off-domain endpoints', () => {
    expect(() => readPending('{', scope)).toThrow()
    for (const value of [{ ...pending, endpoint: 'https://example.invalid/write' }, { ...pending, version: 2 }, { ...pending, body: { ...pending.body, confirmed: false } }]) {
      expect(() => readPending(JSON.stringify(value), scope)).toThrow('NETWORK_PENDING_INVALID')
    }
  })
  it('clears an uncertain request only after a receipt matches key, actor, studio and operation', () => {
    expect(commandReceipt(receipt, pending).commandId).toBe('command-one')
    for (const changed of [{ actorId: 'actor-two' }, { organizationId: 'studio-two' }, { commandKey: 'other-key' }, { operation: 'INVITE' }, { checkoutAvailable: true }]) {
      expect(() => commandReceipt({ ...receipt, ...changed }, pending)).toThrow('NETWORK_RECEIPT_INVALID')
    }
  })
  it('keeps a lost-response request even when a later replay is rejected', () => {
    for (const status of [400, 401, 403, 404, 409, 422, 429, 500, 503]) expect(canReleaseRejectedCommand(status, true)).toBe(false)
    expect(canReleaseRejectedCommand(409, false, 'NETWORK_PASS_VERSION_CONFLICT')).toBe(true)
    expect(canReleaseRejectedCommand(409, false, 'NETWORK_PASS_CONTEXT_CHANGED')).toBe(false)
    expect(canReleaseRejectedCommand(409, false, 'NETWORK_PASS_COMMAND_CONFLICT')).toBe(false)
    expect(canReleaseRejectedCommand(422, false)).toBe(true)
    expect(canReleaseRejectedCommand(503, false)).toBe(false)
  })
  it('does not treat a receipt for different pass, partner or terms as a successful invitation', () => {
    const invite: PendingCommand = { ...pending, operation: 'INVITE', endpoint: '/api/networks/passes/pass-one/agreements', body: { ...pending.body, partnerOrganizationId: 'studio-two', expectedVersion: 0, termsHash: 'a'.repeat(64) } }
    const result = { ...receipt, operation: 'INVITE', partnerOrganizationId: 'studio-two', agreementId: 'agreement-one', termsHash: 'a'.repeat(64), status: 'INVITED' }
    expect(commandReceipt(result, invite).passId).toBe('pass-one')
    for (const changed of [{ passId: 'pass-two' }, { partnerOrganizationId: 'studio-three' }, { termsHash: 'b'.repeat(64) }, { version: 2 }]) expect(() => commandReceipt({ ...result, ...changed }, invite)).toThrow('NETWORK_RECEIPT_INVALID')
  })
  it('binds a replayed decision to the original agreement and expected version', () => {
    const decision: PendingCommand = { ...pending, operation: 'REVOKE', endpoint: '/api/networks/passes/pass-one/agreements/agreement-one', body: { ...pending.body, operation: 'REVOKE', expectedVersion: 2, termsHash: 'a'.repeat(64) } }
    const result = { ...receipt, operation: 'REVOKE', agreementId: 'agreement-one', termsHash: 'a'.repeat(64), status: 'REVOKED', version: 3 }
    expect(commandReceipt(result, decision).version).toBe(3)
    expect(() => commandReceipt({ ...result, agreementId: 'agreement-two' }, decision)).toThrow('NETWORK_RECEIPT_INVALID')
    expect(() => commandReceipt({ ...result, status: 'ACCEPTED' }, decision)).toThrow('NETWORK_RECEIPT_INVALID')
  })
})

describe('Network pass money and terms display', () => {
  it('formats large values and four decimal places without a floating point conversion', () => {
    expect(moneyLabel('999999999999999.1234', 'BHD', 'en')).toBe('999,999,999,999,999.1234 BHD')
    expect(moneyLabel('123456.0000', 'VND', 'vi')).toBe('123.456 VND')
    expect(moneyLabel('12.3400', 'USD', 'en')).toBe('12.34 USD')
  })
  it('requires the complete server terms and never infers sale availability or configured credits', () => {
    const terms = { schemaVersion: 1, passId: 'pass-one', passVersion: 1, issuerOrganizationId: scope.organizationId, partnerOrganizationId: 'studio-two', name: 'STUVIN pass', description: null, price: '200000.0000', currency: 'VND', validDays: 30, credits: null, revenueModel: 'ISSUER_RECEIVES_ALL', partnerSettlement: 'EXTERNAL_BETWEEN_STUDIOS', checkoutAvailable: false, eligibility: 'NOT_CONFIGURED' }
    expect(readTerms(terms)).toEqual(terms)
    expect(readTerms({ ...terms, checkoutAvailable: true })).toBeNull()
    expect(readTerms({ ...terms, price: 200000 })).toBeNull()
    expect(readTerms({ ...terms, credits: 0 })).toBeNull()
    expect(readTerms({})).toBeNull()
  })
})
