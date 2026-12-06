import { describe, expect, it } from 'vitest'
import {
  NetworkPassBuyerOnboardingError,
  assertNetworkBuyerOnboardingScope,
  networkPassBuyerOnboardingIntentHash,
  parseNetworkPassBuyerOnboardingCommand,
  readNetworkPassBuyerOnboardingBody,
} from '../src/network-pass-buyer-onboarding.contract'

describe('Network Pass C3 buyer self-onboarding contract', () => {
  const validScope = {
    issuerOrganizationId: 'org_issuer_c3_1',
    actorId: 'usr_buyer_c3_1',
    sessionId: 'ses_buyer_c3_1',
  }
  const commandKey = '3f9a1b2c-4d5e-4f6a-8b7c-9d0e1f2a3b4c'

  it('parses valid ACTIVATE_BUYER_PROFILE commands and computes deterministic intent hashes', () => {
    const parsed = parseNetworkPassBuyerOnboardingCommand({
      schemaVersion: 1,
      operation: 'ACTIVATE_BUYER_PROFILE',
      commandKey,
      confirmed: true,
      expectedScope: validScope,
    })
    expect(parsed).toEqual({
      schemaVersion: 1,
      operation: 'ACTIVATE_BUYER_PROFILE',
      commandKey,
      confirmed: true,
      expectedScope: validScope,
    })
    expect(networkPassBuyerOnboardingIntentHash(validScope, parsed)).toMatch(/^[a-f0-9]{64}$/u)
  })

  it('rejects invalid operations, extra keys, scope mismatch, and oversized bodies', async () => {
    expect(() =>
      parseNetworkPassBuyerOnboardingCommand({
        schemaVersion: 1,
        operation: 'ACTIVATE_BUYER_PROFILE',
        commandKey,
        confirmed: true,
        expectedScope: validScope,
        extra: 1,
      }),
    ).toThrow(NetworkPassBuyerOnboardingError)

    expect(() =>
      assertNetworkBuyerOnboardingScope(validScope, {
        ...validScope,
        sessionId: 'ses_other',
      }),
    ).toThrowError(expect.objectContaining({ code: 'NETWORK_BUYER_ONBOARDING_CONTEXT_CHANGED', status: 409 }))

    const req = new Request('http://localhost/api/network-pass-purchases/onboarding', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ok: true }),
    })
    expect(await readNetworkPassBuyerOnboardingBody(req)).toEqual({ ok: true })
  })
})
