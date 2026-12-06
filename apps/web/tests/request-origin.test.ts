import { describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { hasSameRequestOrigin } from '../lib/request-origin'

function request(origin: string | null, host?: string, forwarded?: string, url = 'http://localhost:4000/api/finance/invoices') {
  return new NextRequest(url, { headers: { ...(origin === null ? {} : { origin }), ...(host === undefined ? {} : { host }), ...(forwarded === undefined ? {} : { 'x-forwarded-host': forwarded }) } })
}
describe('Actual request origin for tenant-hosted financial commands', () => {
  it('uses the tenant Host rather than the internal Next.js origin', () => {
    expect(hasSameRequestOrigin(request('http://studio-a.localhost:4000', 'studio-a.localhost:4000'))).toBe(true)
    expect(hasSameRequestOrigin(request('https://studio-a.example.invalid', 'studio-a.example.invalid', undefined, 'https://localhost:4000/api/finance/invoices'))).toBe(true)
  })
  it('retains direct-route support when Host is unavailable', () => {
    expect(hasSameRequestOrigin(request('http://localhost:4000'))).toBe(true)
    expect(hasSameRequestOrigin(request('http://localhost:4001'))).toBe(false)
  })
  it('rejects cross-studio, wrong port, wrong protocol and internal-origin substitution', () => {
    for (const origin of ['http://studio-b.localhost:4000', 'http://studio-a.localhost:4001', 'https://studio-a.localhost:4000', 'http://localhost:4000'])
      expect(hasSameRequestOrigin(request(origin, 'studio-a.localhost:4000'))).toBe(false)
  })
  it('does not trust forwarded host to override the actual Host', () => {
    expect(hasSameRequestOrigin(request('https://evil.invalid', 'studio-a.example.invalid', 'evil.invalid', 'https://localhost/api/finance/invoices'))).toBe(false)
    expect(hasSameRequestOrigin(request('http://studio-a.localhost:4000', 'studio-a.localhost:4000', 'evil.invalid'))).toBe(true)
  })
  it('rejects absent, opaque, multiple and non-origin input', () => {
    for (const origin of [null, 'null', 'stuvin://', 'http://studio-a.localhost:4000/', 'http://studio-a.localhost:4000/path', 'http://studio-a.localhost:4000 https://evil.invalid'])
      expect(hasSameRequestOrigin(request(origin, 'studio-a.localhost:4000'))).toBe(false)
  })
  it('rejects ambiguous Host authorities', () => {
    for (const host of ['', 'studio-a.localhost:4000,evil.invalid', 'user@studio-a.localhost:4000', 'studio-a.localhost:4000/path', 'studio-a.localhost:4000?x', 'studio-a.localhost:4000#x', 'studio-a.localhost:4000\\evil.invalid', 'studio-a.localhost:bad'])
      expect(hasSameRequestOrigin(request('http://studio-a.localhost:4000', host))).toBe(false)
  })
})
