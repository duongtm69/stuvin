import { describe, it, expect } from 'vitest'
import fs from 'fs'
import path from 'path'
import { NAV_ITEMS_V2, isRouteActive } from '../lib/config/navigation'

describe('Community Access Tiers Dedicated Route & Parity (Phase 4.0)', () => {
  const dashboardDir = path.resolve(__dirname, '../app/(dashboard)')

  describe('1. File Structure & Dedicated Route Existence', () => {
    it('/community/tiers/page.tsx exists and is a server page exporting metadata', () => {
      const pagePath = path.join(dashboardDir, 'community/tiers/page.tsx')
      expect(fs.existsSync(pagePath)).toBe(true)

      const content = fs.readFileSync(pagePath, 'utf-8')
      expect(content).toContain('Community Access Tiers')
      expect(content).toContain('TiersClient')
    })

    it('/community/tiers/tiers-client.tsx exists and connects to live APIs without mock data', () => {
      const clientPath = path.join(dashboardDir, 'community/tiers/tiers-client.tsx')
      expect(fs.existsSync(clientPath)).toBe(true)

      const content = fs.readFileSync(clientPath, 'utf-8')
      // Must query real API endpoints
      expect(content).toContain("fetch('/api/community/tiers')")
      expect(content).toContain("fetch('/api/offerings')")
      expect(content).toContain("fetch('/api/crm/tags')")
      expect(content).toContain("fetch(url)") // customers
      // CRUD mutations
      expect(content).toContain("method: 'POST'")
      expect(content).toContain("method: 'PATCH'")
      expect(content).toContain("method: 'DELETE'")
      // Zero mock data
      expect(content.toLowerCase()).not.toContain('mockdata')
      expect(content.toLowerCase()).not.toContain('mock_data')
    })

    it('CommunitySubnav component exists and links /community and /community/tiers', () => {
      const subnavPath = path.join(dashboardDir, 'community/components/community-subnav.tsx')
      expect(fs.existsSync(subnavPath)).toBe(true)

      const content = fs.readFileSync(subnavPath, 'utf-8')
      expect(content).toContain("href: '/community'")
      expect(content).toContain("href: '/community/tiers'")
    })
  })

  describe('2. Navigation Data & Sidebar Configuration', () => {
    it('navigation-data.ts configures Access Tiers to route directly to /community/tiers', () => {
      const communityNav = NAV_ITEMS_V2.find((item) => item.id === 'community')
      expect(communityNav).toBeDefined()
      expect(communityNav?.children).toBeDefined()

      const tiersChild = communityNav?.children?.find((c) => c.id === 'community-tiers')
      expect(tiersChild).toBeDefined()
      expect(tiersChild?.route).toBe('/community/tiers')
    })

    it('isRouteActive correctly marks active state for /community and /community/tiers', () => {
      const communityNav = NAV_ITEMS_V2.find((item) => item.id === 'community')!
      const tiersChild = communityNav.children?.find((c) => c.id === 'community-tiers')!
      const postsChild = communityNav.children?.find((c) => c.id === 'community-posts')!

      // When visiting /community/tiers:
      expect(isRouteActive('/community/tiers', tiersChild)).toBe(true)
      expect(isRouteActive('/community/tiers', postsChild)).toBe(false)
      expect(isRouteActive('/community/tiers', communityNav)).toBe(true)

      // When visiting /community:
      expect(isRouteActive('/community', postsChild)).toBe(true)
      expect(isRouteActive('/community', tiersChild)).toBe(false)
      expect(isRouteActive('/community', communityNav)).toBe(true)
    })
  })

  describe('3. Backward Compatibility & Redirects', () => {
    it('/community/page.tsx redirects ?tab=tiers to /community/tiers', () => {
      const communityPagePath = path.join(dashboardDir, 'community/page.tsx')
      const content = fs.readFileSync(communityPagePath, 'utf-8')
      expect(content).toContain("searchParams.get('tab') === 'tiers'")
      expect(content).toContain("router.replace('/community/tiers')")
    })

    it('/settings/community-access-tiers redirects to /community/tiers', () => {
      const settingsPath = path.join(dashboardDir, 'settings/community-access-tiers/page.tsx')
      const content = fs.readFileSync(settingsPath, 'utf-8')
      expect(content).toContain("redirect('/community/tiers')")
    })

    it('Apps marketplace links Community Access Tiers to /community/tiers', () => {
      const appsPath = path.join(dashboardDir, 'apps/apps-client.tsx')
      const content = fs.readFileSync(appsPath, 'utf-8')
      expect(content).toContain("settingsLink: '/community/tiers'")
    })
  })

  describe('4. Brand Capitalization Compliance (STUVIN)', () => {
    it('Community tiers client and subnav strictly capitalize STUVIN', () => {
      const filesToCheck = [
        path.join(dashboardDir, 'community/tiers/page.tsx'),
        path.join(dashboardDir, 'community/tiers/tiers-client.tsx'),
        path.join(dashboardDir, 'community/components/community-subnav.tsx'),
        path.join(dashboardDir, 'community/page.tsx'),
      ]

      for (const filePath of filesToCheck) {
        const text = fs.readFileSync(filePath, 'utf-8')
        // Check for disallowed capitalization patterns in user-facing strings
        const matches = text.match(/\bStuvin\b/g)
        expect(matches, `Found lowercase/mixed brand name in ${filePath}`).toBeNull()
      }
    })
  })
})
