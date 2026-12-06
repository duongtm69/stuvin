import { describe, expect, it } from 'vitest'
import { c2ExpectedHeaders } from '@/components/network-passes/c2-client-controller'
import { readNetworkPassC2ExpectedHeaders } from '@stuvin/organization/network-pass-eligibility-http'
import { assertNetworkPassC2ExpectedScope } from '@stuvin/organization/network-pass-eligibility-contract'

// Actual browser adapter -> server header reader -> signed-context assertion.
// Pure wire fixtures only: no HTTP, login, database or tenant-ownership proof.
describe('STUVIN C2 browser/server expected-context boundary', () => {
  const scope = { origin: 'https://studio.example.invalid', organizationId: 'studio', actorId: 'actor', sessionId: 'renewed-session' }
  it('passes the exact renewed session context from the browser adapter to the server assertion', () => {
    const received = readNetworkPassC2ExpectedHeaders(new Headers(c2ExpectedHeaders(scope)))
    expect(() => assertNetworkPassC2ExpectedScope(scope, received)).not.toThrow()
    expect(() => assertNetworkPassC2ExpectedScope({ ...scope, actorId: 'other' }, received)).toThrow()
  })
  it.each(['x-stuvin-expected-organization-id', 'x-stuvin-expected-user-id', 'x-stuvin-expected-session-id'])('rejects a missing %s without adopting ambient context', name => {
    const headers = new Headers(c2ExpectedHeaders(scope)); headers.delete(name)
    expect(() => readNetworkPassC2ExpectedHeaders(headers)).toThrow('studio')
  })
})
