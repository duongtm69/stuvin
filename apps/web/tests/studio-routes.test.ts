import { describe, it, expect } from 'vitest'
import { NAV_ITEMS_V2, isRouteActive } from '../lib/config/navigation'
import * as sharedUI from '../components/ui/shared'
import fs from 'fs'
import path from 'path'

describe('STUVIN Studio Route & UI Smoke Tests (STUVIN-UX-002)', () => {
  const appDir = path.resolve(__dirname, '../app/(dashboard)')

  describe('1. Shared UI Design System Primitives', () => {
    it('should export all required shared UI primitives', () => {
      expect(sharedUI.PageHeader).toBeDefined()
      expect(sharedUI.EmptyState).toBeDefined()
      expect(sharedUI.LoadingSkeleton).toBeDefined()
      expect(sharedUI.ErrorState).toBeDefined()
      expect(sharedUI.PermissionGate).toBeDefined()
      expect(sharedUI.AvatarInitials).toBeDefined()
      expect(sharedUI.FilterBar).toBeDefined()
      expect(sharedUI.SearchInput).toBeDefined()
      expect(sharedUI.SelectFilter).toBeDefined()
      expect(sharedUI.SpecialtyTagInput).toBeDefined()
    })
  })

  describe('2. Navigation Destinations & Page Existence', () => {

    it('all top-level routes have physical page.tsx files or valid query routes', () => {
      const topLevelRoutes = [
        'onboarding',
        'dashboard',
        'inbox',
        'pos',
        'classes',
        'appointments',
        'customers',
        'memberships',
        'team',
        'marketing',
        'community',
        'analytics',
        'finance',
        'financials',
        'apps',
        'settings',
      ]

      for (const route of topLevelRoutes) {
        const pagePath = path.join(appDir, route, 'page.tsx')
        expect(fs.existsSync(pagePath), `Page file missing for route /${route}`).toBe(true)
      }
    })

    it('/apps page exists and is not calling notFound()', () => {
      const appsPagePath = path.join(appDir, 'apps/page.tsx')
      const content = fs.readFileSync(appsPagePath, 'utf-8')
      expect(content).not.toContain('notFound()')
      expect(content).toContain('Apps & Integrations')
    })

    it('/team page exists and provides tabs (Instructors, Staff, Tasks)', () => {
      const teamPagePath = path.join(appDir, 'team/page.tsx')
      const content = fs.readFileSync(teamPagePath, 'utf-8')
      expect(content).toContain('Instructors')
      expect(content).toContain('Staff')
      expect(content).toContain('Tasks')
    })

    it('/marketing hub page uses STUVIN design tokens', () => {
      const marketingPagePath = path.join(appDir, 'marketing/page.tsx')
      const content = fs.readFileSync(marketingPagePath, 'utf-8')
      expect(content).toContain('var(--color-surface)')
      expect(content).toContain('var(--color-border)')
    })
  })

  describe('3. Settings Categories & Tabs Coverage', () => {
    const settingsPath = path.join(appDir, 'settings/page.tsx')
    const content = fs.readFileSync(settingsPath, 'utf-8')

    it('settings page implements all 12 categories with content', () => {
      const expectedTabs = [
        'account',
        'locations',
        'team',
        'customers',
        'offerings',
        'payments',
        'taxes',
        'policies',
        'waivers',
        'embeds',
        'messaging',
        'developer',
      ]

      for (const tab of expectedTabs) {
        expect(content).toContain(`currentTab === '${tab}'`)
      }
    })

    it('settings page has updated production title (not draft Shell V2)', () => {
      expect(content).not.toContain('Settings Shell V2')
      expect(content).toContain('Settings')
    })
  })

  describe('4. Active Route Matching Accuracy', () => {
    it('accurately identifies active state for sub-routes and parent menus', () => {
      const dashboardItem = NAV_ITEMS_V2.find((i) => i.id === 'dashboard')!
      const communityItem = NAV_ITEMS_V2.find((i) => i.id === 'community')!
      const marketingItem = NAV_ITEMS_V2.find((i) => i.id === 'marketing')!
      const settingsItem = NAV_ITEMS_V2.find((i) => i.id === 'settings')!

      expect(isRouteActive('/dashboard', dashboardItem)).toBe(true)
      expect(isRouteActive('/community', communityItem)).toBe(true)
      expect(isRouteActive('/community/tiers', communityItem)).toBe(true)
      expect(isRouteActive('/marketing/leads', marketingItem)).toBe(true)
      expect(isRouteActive('/marketing/campaigns', marketingItem)).toBe(true)
      expect(isRouteActive('/marketing/revenue', marketingItem)).toBe(true)
      expect(isRouteActive('/marketing/retention', marketingItem)).toBe(true)
      expect(isRouteActive('/marketing/webchat', marketingItem)).toBe(true)
      expect(isRouteActive('/marketing/ads', marketingItem)).toBe(true)
      expect(isRouteActive('/marketing/reviews', marketingItem)).toBe(true)
      expect(isRouteActive('/marketing/spotfiller', marketingItem)).toBe(true)
      expect(isRouteActive('/settings?tab=payments', settingsItem)).toBe(true)
    })

    it('/community/tiers dedicated page exists with full production UI', () => {
      const tiersPagePath = path.join(appDir, 'community/tiers/page.tsx')
      const tiersClientPath = path.join(appDir, 'community/tiers/tiers-client.tsx')
      expect(fs.existsSync(tiersPagePath), 'community/tiers/page.tsx must exist').toBe(true)
      expect(fs.existsSync(tiersClientPath), 'community/tiers/tiers-client.tsx must exist').toBe(true)

      const clientContent = fs.readFileSync(tiersClientPath, 'utf-8')
      expect(clientContent).toContain('/api/community/tiers')
      expect(clientContent).not.toContain('mock')
    })
  })
})
