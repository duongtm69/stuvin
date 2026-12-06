import { describe, expect, it } from 'vitest'
import { nativeTenantOrigin } from '../src/services/tenant-origin'

describe('Native tenant origin', () => {
  it.each([
    'http://localhost:4000', 'http://127.0.0.1:4000', 'http://10.0.2.2:4000',
    'http://192.168.1.24:4000', 'http://172.17.0.2:4000', 'https://8.8.8.8',
    'http://[::1]:4000', 'http://[fd12:3456::1]:4000', 'https://[2001:db8::1]',
    'http://studio.local:4000', 'http://studio.localhost:4000',
  ])('preserves %s so studio headers can select the tenant', origin => {
    expect(nativeTenantOrigin(origin, 'chosen-studio')).toBe(origin)
  })
  it('uses the selected studio subdomain for DNS endpoints', () => {
    expect(nativeTenantOrigin('https://api.stuvin.com:8443', 'chosen-studio'))
      .toBe('https://chosen-studio.api.stuvin.com:8443')
    expect(nativeTenantOrigin('https://api.stuvin.com')).toBe('https://api.stuvin.com')
    expect(nativeTenantOrigin('https://studio10.example.invalid', 'chosen-studio'))
      .toBe('https://chosen-studio.studio10.example.invalid')
  })
})
