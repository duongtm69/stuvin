import { describe, expect, it } from 'vitest'
import { isNetworkPassC2DefinitiveRejection } from '../src/network-pass-eligibility-disposition'

describe('STUVIN C2 controlled rejection disposition', () => {
  it('allows a controlled initial OCC rejection to become editable', () => {
    expect(isNetworkPassC2DefinitiveRejection(409, { definitiveRejection: true, code: 'NETWORK_PASS_C2_VERSION_CONFLICT' })).toBe(true)
  })
  it('requires the explicit backend disposition as well as the code', () => {
    expect(isNetworkPassC2DefinitiveRejection(409, { code: 'NETWORK_PASS_C2_VERSION_CONFLICT' })).toBe(false)
    expect(isNetworkPassC2DefinitiveRejection(409, { definitiveRejection: 'true', code: 'NETWORK_PASS_C2_VERSION_CONFLICT' })).toBe(false)
  })
  it('never releases command conflict, session or permission ambiguity', () => {
    for (const code of ['NETWORK_PASS_C2_COMMAND_CONFLICT', 'NETWORK_PASS_C2_SESSION_UNAVAILABLE', 'NETWORK_PASS_C2_CONTEXT_REQUIRED', 'NETWORK_PASS_PERMISSION_REQUIRED']) {
      expect(isNetworkPassC2DefinitiveRejection(409, { definitiveRejection: true, code })).toBe(false)
    }
  })
  it('never treats a server failure, successful response or malformed body as a no-commit rejection', () => {
    for (const status of [0, 200, 201, 500, 503]) expect(isNetworkPassC2DefinitiveRejection(status, { definitiveRejection: true, code: 'NETWORK_PASS_C2_INPUT_INVALID' })).toBe(false)
    for (const body of [null, [], 'invalid', { definitiveRejection: true, code: 'OTHER' }]) expect(isNetworkPassC2DefinitiveRejection(400, body)).toBe(false)
  })
})
