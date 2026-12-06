import { describe, expect, it } from 'vitest'
import { validateEnv } from '../src/config/env'

const production = {
  NODE_ENV: 'production', API_BASE_URL: 'https://api.stuvin.com', AUTH_DOMAIN: 'auth.stuvin.com',
}

describe('Mobile production endpoint validation without DNS or network requests', () => {
  it.each([
    '2130706433', '0x7f000001', '0177.0.0.1', '127.1.2.3', '127.255.255.254',
    '0.1.2.3', '10.2.3.4', '192.168.20.1', '172.16.0.1', '172.31.255.254',
    '100.64.0.1', '100.127.255.254', '169.254.10.1',
    'localhost.', 'studio.localhost', 'workstation.local',
    '[::]', '[::1]', '[fd12:3456:789a::5678]', '[fc00::1234]',
    '[fe80::1234]', '[febf::1234]', '[fec0::1234]', '[ff02::1]',
    '[::ffff:127.0.0.2]', '[::ffff:192.168.1.1]', '[::10.0.0.1]', '[0:0:0:0:0:0:0:1]',
  ])('rejects local or non-public endpoint %s in both API and auth configuration', host => {
    expect(() => validateEnv({ ...production, API_BASE_URL: `https://${host}` })).toThrow(/Fail-Closed/)
    expect(() => validateEnv({ ...production, AUTH_DOMAIN: host })).toThrow(/Fail-Closed/)
  })
  it.each([
    'studio10.example.invalid', 'api172.20.example.invalid', 'api.local.example.invalid',
    '172.15.255.254', '172.32.0.1', '100.63.255.254', '100.128.0.1',
    '169.253.255.254', '192.167.255.254', '8.8.8.8', '[2606:4700:4700::1111]', '[::ffff:8.8.8.8]',
  ])('allows valid hostname or public literal %s without substring false positives', host => {
    expect(validateEnv({ ...production, API_BASE_URL: `https://${host}`, AUTH_DOMAIN: host }).NODE_ENV).toBe('production')
  })
  it('uses the hostname rather than URL path or query when evaluating a private address', () => {
    expect(validateEnv({ ...production, API_BASE_URL: 'https://api.example.invalid/v10.0?next=192.168.1.1' }).NODE_ENV).toBe('production')
  })
  it('rejects an invalid auth host instead of accepting an arbitrary nonempty string', () => {
    expect(() => validateEnv({ ...production, AUTH_DOMAIN: 'not a host' })).toThrow(/Fail-Closed/)
  })
  it('rejects insecure or credential-bearing endpoints without echoing embedded credentials', () => {
    for (const changes of [
      { AUTH_DOMAIN: 'http://auth.example.invalid' },
      { AUTH_DOMAIN: 'https://member:declared-secret@auth.example.invalid' },
      { API_BASE_URL: 'https://member:declared-secret@api.example.invalid' },
      { API_BASE_URL: 'http://member:declared-secret@api.example.invalid' },
    ]) {
      expect(() => validateEnv({ ...production, ...changes })).toThrow(/Fail-Closed/)
      try { validateEnv({ ...production, ...changes }) } catch (error) {
        expect(String(error)).not.toContain('declared-secret')
      }
    }
  })
})
