import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { NextRequest } from 'next/server'
import { GET as getManifest } from '../app/manifest.webmanifest/route'
import { GET as getServiceWorker } from '../app/sw.js/route'
import { PrismaClient } from '@stuvin/db'

const ADMIN_DB_URL =
  process.env.DATABASE_URL ||
  'postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev'

describe('Phase 4.2: PWA & Mobile Web Foundation Unit Tests', () => {
  const org1Id = 'org_pwa_test_studio1'
  const org2Id = 'org_pwa_test_studio2'
  const unknownOrgId = 'org_unknown_9999999'
  let adminClient: PrismaClient

  beforeAll(async () => {
    adminClient = new PrismaClient({
      datasources: { db: { url: ADMIN_DB_URL } },
    })

    await adminClient.organization.upsert({
      where: { id: org1Id },
      create: { id: org1Id, name: 'Studio One Test', slug: 'pwa-studio-1', settings: { themeColor: '#4F46E5' } },
      update: { name: 'Studio One Test', slug: 'pwa-studio-1', settings: { themeColor: '#4F46E5' } },
    })
    await adminClient.organization.upsert({
      where: { id: org2Id },
      create: { id: org2Id, name: 'Studio Two Test', slug: 'pwa-studio-2' },
      update: { name: 'Studio Two Test', slug: 'pwa-studio-2' },
    })
    await adminClient.featureFlag.upsert({
      where: { organizationId_key: { organizationId: org1Id, key: 'feature_pwa_enabled' } },
      create: { organizationId: org1Id, key: 'feature_pwa_enabled', enabled: true },
      update: { enabled: true },
    })
  })

  afterAll(async () => {
    await adminClient.$disconnect()
  })

  describe('Tenant-Aware Web App Manifest', () => {
    it('generates valid standalone PWA manifest for valid active tenant', async () => {
      const req = new NextRequest('http://pwa-studio-1.localhost:4000/manifest.webmanifest', {
        headers: {
          'x-tenant-id': org1Id,
          'x-org-id': org1Id,
          'x-org-name': 'Studio One Test',
          'x-org-slug': 'pwa-studio-1',
        },
      })

      const res = await getManifest(req)
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toContain('application/manifest+json')
      expect(res.headers.get('cache-control')).toContain('no-store')
      expect(res.headers.get('vary')).toContain('X-Tenant-Id')

      const json = await res.json()
      expect(json.id).toBe(`stuvin-pwa-${org1Id}`)
      expect(json.name).toContain('Studio One')
      expect(json.start_url).toBe('/portal')
      expect(json.scope).toBe('/')
      expect(json.display).toBe('standalone')
      expect(json.theme_color).toBe('#4F46E5')
      expect(json.background_color).toBe('#ffffff')
      expect(Array.isArray(json.icons)).toBe(true)
      expect(json.icons.length).toBeGreaterThanOrEqual(4)

      // Validate safe icon sources
      for (const icon of json.icons) {
        expect(icon.src.startsWith('/')).toBe(true)
        expect(icon.src.includes('http')).toBe(false)
      }
    })

    it('returns generic 404 for unknown tenant with zero metadata leakage', async () => {
      const req = new NextRequest('http://unknown.localhost:4000/manifest.webmanifest', {
        headers: {
          'x-tenant-id': unknownOrgId,
        },
      })

      const res = await getManifest(req)
      expect(res.status).toBe(404)
      const text = await res.text()
      expect(text).toBe('Not Found')
    })

    it('prevents cross-tenant manifest leakage between Tenant A and Tenant B', async () => {
      const reqA = new NextRequest('http://pwa-studio-1.localhost:4000/manifest.webmanifest', {
        headers: {
          'x-tenant-id': org1Id,
          'x-org-id': org1Id,
          'x-org-name': 'Studio One Test',
        },
      })
      const resA = await getManifest(reqA)
      const jsonA = await resA.json()

      const reqB = new NextRequest('http://pwa-studio-2.localhost:4000/manifest.webmanifest', {
        headers: {
          'x-tenant-id': org2Id,
          'x-org-id': org2Id,
          'x-org-name': 'Studio Two Test',
        },
      })
      const resB = await getManifest(reqB)
      const jsonB = await resB.json()

      expect(jsonA.id).not.toBe(jsonB.id)
      expect(jsonA.name).not.toBe(jsonB.name)
      expect(jsonA.id).toBe(`stuvin-pwa-${org1Id}`)
      expect(jsonB.id).toBe(`stuvin-pwa-${org2Id}`)
    })

    it('P0-1: reflect dynamic branding changes on the next manifest request without caching', async () => {
      // Temporarily update organization settings theme color
      await adminClient.organization.update({
        where: { id: org1Id },
        data: {
          settings: { themeColor: '#10B981' },
        },
      })

      const req = new NextRequest('http://pwa-studio-1.localhost:4000/manifest.webmanifest', {
        headers: { 'x-tenant-id': org1Id },
      })
      const res = await getManifest(req)
      const json = await res.json()

      expect(json.theme_color).toBe('#10B981')

      // Revert back
      await adminClient.organization.update({
        where: { id: org1Id },
        data: {
          settings: { themeColor: '#4F46E5' },
        },
      })
    })
  })

  describe('Service Worker Script & Cache Security Policy', () => {
    it('serves active service worker with correct MIME, no-store headers, and default-deny policy', async () => {
      const req = new NextRequest('http://studio1.localhost:4000/sw.js', {
        headers: { 'x-tenant-id': org1Id },
      })
      const res = await getServiceWorker(req)
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toContain('application/javascript')
      expect(res.headers.get('service-worker-allowed')).toBe('/')
      expect(res.headers.get('cache-control')).toContain('no-store')

      const script = await res.text()
      expect(script).toContain('stuvin-pwa-v1.0.0-assets')
      expect(script).toContain('/offline')

      // P0-1: Manifest is NOT precached
      expect(script).not.toMatch(/PRECACHE_ASSETS\s*=\s*\[[^\]]*'\/manifest\.webmanifest'/)
      expect(script).toContain("pathname === '/manifest.webmanifest'") // Explicitly bypassed to network-only

      // P0-2: Cache ownership namespace check
      expect(script).toContain("name.startsWith('stuvin-pwa-')")
    })

    it('enforces strict cache denylist and non-GET bypass in service worker source', async () => {
      const req = new NextRequest('http://studio1.localhost:4000/sw.js', {
        headers: { 'x-tenant-id': org1Id },
      })
      const res = await getServiceWorker(req)
      const script = await res.text()

      // Non-GET rejection without respondWith or queuing
      expect(script).toContain("request.method !== 'GET'")

      // Sensitive denylists
      expect(script).toContain("pathname.startsWith('/api/')")
      expect(script).toContain("pathname.startsWith('/dashboard')")
      expect(script).toContain("pathname.startsWith('/customers')")
      expect(script).toContain("pathname.startsWith('/students')")
      expect(script).toContain("pathname.startsWith('/finance')")
      expect(script).toContain("pathname.startsWith('/payroll')")
      expect(script).toContain("pathname.startsWith('/pos')")
      expect(script).toContain("pathname.startsWith('/inbox')")
      expect(script).toContain("pathname.startsWith('/media')")
      expect(script).toContain("pathname.startsWith('/portal/checkout')")
      expect(script).toContain("pathname.includes('/media/stream/')")

      // Obsolete cache purging strictly within stuvin-pwa- namespace
      expect(script).toContain('caches.delete(name)')
      expect(script).toContain('self.skipWaiting()')
      expect(script).toContain('self.clients.claim()')
    })

    it('P0-3: serves self-unregistering kill switch when feature_pwa_enabled is false', async () => {
      // Request for an org with PWA feature disabled
      const disabledOrgId = 'org_disabled_pwa_test'
      const req = new NextRequest('http://disabled.localhost:4000/sw.js', {
        headers: { 'x-tenant-id': disabledOrgId },
      })
      const res = await getServiceWorker(req)
      expect(res.status).toBe(200)
      const script = await res.text()

      expect(script).toContain('KILL SWITCH ACTIVE')
      expect(script).toContain('self.registration.unregister()')
      expect(script).toContain("k.startsWith('stuvin-pwa-')")
    })
  })
})
