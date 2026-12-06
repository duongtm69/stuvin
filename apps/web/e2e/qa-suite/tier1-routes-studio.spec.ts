import { test, expect } from '@playwright/test'
import { SEEDED_IDS, STUDIOS, studioUrl } from './helpers/env'
import { assertPageHealthy, attachRuntimeGuards, safeGoto } from './helpers/assertions'
import { createAuthenticatedWebContext } from './helpers/auth'
import {
  SETTINGS_SUBPAGES,
  SETTINGS_TABS,
  STUDIO_MENU_GROUPS,
  SUBSYSTEM_B_STUDIO_ROUTES,
} from './helpers/route-manifest'

test.describe('Tier 1 — Subsystem B: Studio Host Dashboard (95 routes, 14 menu groups, 16+ Settings sections)', () => {
  test('Route manifest covers all 95 Studio Host routes, 14 menu groups, and Settings sections', () => {
    expect(SUBSYSTEM_B_STUDIO_ROUTES).toHaveLength(95)
    expect(STUDIO_MENU_GROUPS).toHaveLength(14)
    expect(SETTINGS_TABS.length + SETTINGS_SUBPAGES.length).toBeGreaterThanOrEqual(16)
  })

  test('All 95 Studio Host routes render cleanly on Desktop 1440x900 without runtime errors, overflow, or STUVIN violations', async ({
    browser,
  }) => {
    test.setTimeout(600_000)
    const { context, page } = await createAuthenticatedWebContext(browser, 'owner', {
      locale: 'vi',
      studioSlug: STUDIOS.yogaFlow,
      viewport: { width: 1440, height: 900 },
    })

    try {
      const guards = attachRuntimeGuards(page)

      // Discover real dynamic IDs from listing pages so dynamic routes exercise real DB records
      async function firstHrefMatching(listPath: string, re: RegExp): Promise<string | null> {
        await page.goto(studioUrl(STUDIOS.yogaFlow, listPath), { waitUntil: 'domcontentloaded' })
        await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {})
        const hrefs = await page
          .locator('a[href]')
          .evaluateAll((els) => els.map((e) => e.getAttribute('href') || ''))
        return hrefs.find((h) => re.test(h)) || null
      }

      const classHref = await firstHrefMatching('/classes', /^\/classes\/(?!new)[^/?#]+$/)
      const postHref = await firstHrefMatching('/community/posts', /^\/community\/posts\/(?!new)[^/?#]+$/)
      const autoHref = await firstHrefMatching('/marketing/automations', /^\/marketing\/automations\/[^/?#]+$/)
      const campHref = await firstHrefMatching('/marketing/campaigns', /^\/marketing\/campaigns\/[^/?#]+$/)
      const leadHref = await firstHrefMatching('/marketing/leads', /^\/marketing\/leads\/[^/?#]+$/)
      const roleHref = await firstHrefMatching('/team/roles', /^\/team\/roles\/(?!new)[^/?#]+$/)
      const staffHref = await firstHrefMatching('/team/staff-accounts', /^\/team\/staff-accounts\/(?!new)[^/?#]+$/)

      const resolveStudioRoute = (pattern: string): { path: string; allow404?: boolean } => {
        switch (pattern) {
          case '/classes/[id]':
            return { path: classHref || `/classes/${SEEDED_IDS.classScheduleId}` }
          case '/community/posts/[id]':
            return { path: postHref || `/community/posts/${SEEDED_IDS.communityPostId}` }
          case '/customers/[id]':
            return { path: `/customers/${SEEDED_IDS.customerProfileId}` }
          case '/students/[id]':
            return { path: `/students/${SEEDED_IDS.customerProfileId}` }
          case '/teachers/[id]':
            return { path: `/teachers/${SEEDED_IDS.instructorProfileId}` }
          case '/marketing/automations/[id]':
            return { path: autoHref || '/marketing/automations/qa-probe', allow404: !autoHref }
          case '/marketing/campaigns/[id]':
            return { path: campHref || '/marketing/campaigns/qa-probe', allow404: !campHref }
          case '/marketing/leads/[id]':
            return { path: leadHref || `/marketing/leads/${SEEDED_IDS.leadId}` }
          case '/team/roles/[roleId]':
            return { path: roleHref || '/team/roles/qa-probe', allow404: !roleHref }
          case '/team/staff-accounts/[id]':
            return { path: staffHref || '/team/staff-accounts/qa-probe', allow404: !staffHref }
          default:
            return { path: pattern }
        }
      }

      for (const entry of SUBSYSTEM_B_STUDIO_ROUTES) {
        const resolved = resolveStudioRoute(entry.pattern)
        guards.clear()
        const res = await safeGoto(page, studioUrl(STUDIOS.yogaFlow, resolved.path), {
          waitUntil: 'domcontentloaded',
        })
        if (!resolved.allow404 && res) {
          expect(res.status(), `${resolved.path} HTTP status`).toBeLessThan(400)
        }
        await assertPageHealthy(page, {
          label: `Subsystem B ${entry.pattern} -> ${resolved.path}`,
          allow404: resolved.allow404,
        })
        guards.assertClean(`Subsystem B ${entry.pattern}`)
      }
    } finally {
      await context.close()
    }
  })

  test('All 14 Studio Sidebar Menu Groups render and navigate cleanly', async ({ browser }) => {
    test.setTimeout(240_000)
    const { context, page } = await createAuthenticatedWebContext(browser, 'owner', {
      locale: 'en',
      studioSlug: STUDIOS.yogaFlow,
      viewport: { width: 1440, height: 900 },
    })
    try {
      const guards = attachRuntimeGuards(page)

      await page.goto(studioUrl(STUDIOS.yogaFlow, '/dashboard'), { waitUntil: 'domcontentloaded' })
      const sidebar = page.locator('aside').first()
      await expect(sidebar).toBeVisible()

      // Ensure every primary route in the 14 Studio Menu Groups is accessible via sidebar or route
      for (const group of STUDIO_MENU_GROUPS) {
        const navLink = sidebar.locator(`a[href="${group.primaryRoute}"]`).first()
        if ((await navLink.count()) > 0) {
          await expect(navLink, `Sidebar link for group ${group.id}`).toBeVisible()
          await navLink.click()
        } else {
          await page.goto(studioUrl(STUDIOS.yogaFlow, group.primaryRoute), {
            waitUntil: 'domcontentloaded',
          })
        }
        await assertPageHealthy(page, { label: `Menu Group ${group.number}: ${group.id}` })
      }

      guards.assertClean('14 Studio Menu Groups')
    } finally {
      await context.close()
    }
  })

  test('All 15 Settings tabs, 8 Settings subpages, and Settings Hub category links resolve cleanly', async ({
    browser,
  }) => {
    test.setTimeout(300_000)
    const { context, page } = await createAuthenticatedWebContext(browser, 'owner', {
      locale: 'en',
      studioSlug: STUDIOS.yogaFlow,
      viewport: { width: 1440, height: 900 },
    })
    try {
      const guards = attachRuntimeGuards(page)

      // 1. Settings Hub (/settings) links
      await page.goto(studioUrl(STUDIOS.yogaFlow, '/settings'), { waitUntil: 'domcontentloaded' })
      await assertPageHealthy(page, { label: 'Settings Hub' })

      const hubLinks = await page
        .locator('main a[href]')
        .evaluateAll((els) =>
          Array.from(
            new Set(
              els
                .map((el) => el.getAttribute('href') || '')
                .filter((href) => href.startsWith('/'))
            )
          )
        )
      expect(hubLinks.length, 'Settings Hub must render category links').toBeGreaterThanOrEqual(10)

      for (const href of hubLinks) {
        guards.clear()
        await page.goto(studioUrl(STUDIOS.yogaFlow, href), { waitUntil: 'domcontentloaded' })
        await assertPageHealthy(page, { label: `Settings Hub Link -> ${href}` })
        guards.assertClean(`Settings Hub Link ${href}`)
      }

      // 2. All 15 Settings tabs (?tab=...)
      for (const tab of SETTINGS_TABS) {
        guards.clear()
        await page.goto(studioUrl(STUDIOS.yogaFlow, `/settings?tab=${tab}`), {
          waitUntil: 'domcontentloaded',
        })
        await assertPageHealthy(page, { label: `Settings tab=${tab}` })
        guards.assertClean(`Settings tab=${tab}`)
      }

      // 3. All 8 standalone /settings/* subpages
      for (const subpage of SETTINGS_SUBPAGES) {
        guards.clear()
        await page.goto(studioUrl(STUDIOS.yogaFlow, subpage), { waitUntil: 'domcontentloaded' })
        await assertPageHealthy(page, { label: `Settings subpage ${subpage}` })
        guards.assertClean(`Settings subpage ${subpage}`)
      }
    } finally {
      await context.close()
    }
  })
})
