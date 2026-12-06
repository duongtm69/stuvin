import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { NextRequest } from 'next/server'
import { GET as getManifest } from '../app/manifest.webmanifest/route'
import { PrismaClient } from '@stuvin/db'
import * as fs from 'fs'
import * as path from 'path'

const ADMIN_DB_URL =
  process.env.DATABASE_URL ||
  'postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev'

describe('Mục 19: Mobile Experience & Branded App PWA (Real Database & UI Layout)', () => {
  let adminClient: PrismaClient
  const orgId = 'org_pwa_mobile_test_1'

  beforeAll(async () => {
    adminClient = new PrismaClient({
      datasources: { db: { url: ADMIN_DB_URL } },
    })

    await adminClient.organization.upsert({
      where: { id: orgId },
      create: {
        id: orgId,
        name: 'STUVIN Yoga & Pilates Studio',
        slug: 'stuvin-yoga-mobile',
        settings: {
          brand: { primaryColor: '#2DD4BF' },
          themeColor: '#2DD4BF',
        },
      },
      update: {
        name: 'STUVIN Yoga & Pilates Studio',
        slug: 'stuvin-yoga-mobile',
        settings: {
          brand: { primaryColor: '#2DD4BF' },
          themeColor: '#2DD4BF',
        },
      },
    })
  })

  afterAll(async () => {
    await adminClient.$disconnect()
  })

  it('19.1: generates dynamic studio branded PWA Web App Manifest', async () => {
    const req = new NextRequest(`http://stuvin-yoga-mobile.localhost:4000/manifest.webmanifest`, {
      headers: {
        'x-tenant-id': orgId,
        'x-org-id': orgId,
        'x-org-slug': 'stuvin-yoga-mobile',
        'x-org-name': encodeURIComponent('STUVIN Yoga & Pilates Studio'),
      },
    })

    const res = await getManifest(req)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('application/manifest+json')

    const manifest = await res.json()
    expect(manifest.id).toBe(`stuvin-pwa-${orgId}`)
    expect(manifest.name).toContain('STUVIN Yoga & Pilates Studio')
    expect(manifest.start_url).toBe('/portal')
    expect(manifest.display).toBe('standalone')
    expect(manifest.orientation).toBe('portrait-primary')
    expect(manifest.theme_color).toBe('#2DD4BF')
    expect(manifest.icons.length).toBeGreaterThanOrEqual(4)
  })

  it('19.2: provides /portal entry point redirecting to student customer experience (/customer/feed)', () => {
    const portalPagePath = path.resolve(__dirname, '../app/portal/page.tsx')
    expect(fs.existsSync(portalPagePath)).toBe(true)

    const portalContent = fs.readFileSync(portalPagePath, 'utf8')
    expect(portalContent).toContain("redirect('/customer/feed')")
  })

  it('19.3: customer layout hides aside on mobile and renders Mobile Bottom Navigation Bar', () => {
    const layoutPath = path.resolve(__dirname, '../app/customer/layout.tsx')
    const layoutContent = fs.readFileSync(layoutPath, 'utf8')

    // Sidebar aside hidden on mobile (< 768px)
    expect(layoutContent).toContain('className="hidden md:flex flex-col"')

    // Mobile header with studio / STUVIN brand
    expect(layoutContent).toContain('className="flex md:hidden items-center gap-2.5"')

    // Mobile Bottom Navigation Bar fixed at bottom
    expect(layoutContent).toContain('aria-label="Mobile Navigation"')
    expect(layoutContent).toContain('className="md:hidden fixed bottom-0 left-0 right-0 z-40')

    // Key mobile customer tabs present
    expect(layoutContent).toContain('/customer/feed')
    expect(layoutContent).toContain('/customer/classes')
    expect(layoutContent).toContain('/customer/courses')
    expect(layoutContent).toContain('/customer/inbox')
    expect(layoutContent).toContain('/customer/profile')

    // Mobile inbox unread counter badge
    expect(layoutContent).toContain('item.badge !== undefined && item.badge > 0')

    // Content bottom padding prevents overlap with bottom bar on mobile
    expect(layoutContent).toContain('pb-20 md:pb-6')
  })

  it('19.4: enforces strict STUVIN brand capitalization rule across layout and manifests', () => {
    const layoutPath = path.resolve(__dirname, '../app/customer/layout.tsx')
    const layoutContent = fs.readFileSync(layoutPath, 'utf8')

    // Forbidden lower/title case brand names
    const forbiddenMatches = layoutContent.match(/["'>\s]Stuvin["'<\s]/g)
    expect(forbiddenMatches).toBeNull()

    // Must contain capitalized brand STUVIN
    expect(layoutContent).toContain('STUVIN')
  })
})
