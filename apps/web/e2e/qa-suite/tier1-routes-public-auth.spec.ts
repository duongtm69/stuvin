import { test, expect } from '@playwright/test'
import {
  PERSONAS,
  SEEDED_IDS,
  STUDIOS,
  installLocalhostOnlyRouteGuard,
  studioUrl,
  webUrl,
} from './helpers/env'
import {
  assertPageHealthy,
  attachRuntimeGuards,
  preseedLocale,
  safeGoto,
} from './helpers/assertions'
import { loginViaWebUi } from './helpers/auth'
import { SUBSYSTEM_A_PUBLIC_AUTH_ROUTES } from './helpers/route-manifest'

test.describe('Tier 1 — Subsystem A: Public Marketing, Blog, Auth & Booking (38 routes)', () => {
  test('Route manifest covers all 38 Subsystem A routes', () => {
    expect(SUBSYSTEM_A_PUBLIC_AUTH_ROUTES).toHaveLength(38)
  })

  test('All 38 Public & Auth routes render cleanly without runtime errors, overflow, or STUVIN brand violations', async ({
    browser,
  }) => {
    test.setTimeout(300_000)
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    try {
      await installLocalhostOnlyRouteGuard(context)
      await preseedLocale(context, 'vi')
      const page = await context.newPage()

      // Allow expected 404 only for synthetic placeholder preview/share tokens if none exist yet
      const guards = attachRuntimeGuards(page, {
        allowedApiErrorStatuses: [
          { urlPattern: '/api/public/network-passes/share/', statuses: [404] },
        ],
      })

      // Discover real live dynamic slugs/IDs from listing pages
      await page.goto(webUrl('/blog'), { waitUntil: 'domcontentloaded' })
      const discoveredBlogHref = await page
        .locator('a[href^="/blog/"]:not([href*="/category/"]):not([href*="/tag/"]):not([href*="/preview/"])')
        .first()
        .getAttribute('href', { timeout: 1500 })
        .catch(() => null)
      const discoveredCatHref = await page
        .locator('a[href^="/blog/category/"]')
        .first()
        .getAttribute('href', { timeout: 1500 })
        .catch(() => null)
      const discoveredTagHref = await page
        .locator('a[href^="/blog/tag/"]')
        .first()
        .getAttribute('href', { timeout: 1500 })
        .catch(() => null)

      await page.goto(webUrl('/features'), { waitUntil: 'domcontentloaded' })
      const discoveredFeatureHref = await page
        .locator('a[href^="/features/"]')
        .first()
        .getAttribute('href', { timeout: 1500 })
        .catch(() => null)

      const resolveRoute = (pattern: string): { path: string; allow404?: boolean } => {
        switch (pattern) {
          case '/blog/[slug]':
            return { path: discoveredBlogHref || `/blog/${SEEDED_IDS.blogPostSlug}` }
          case '/blog/category/[slug]':
            return { path: discoveredCatHref || '/blog/category/quan-tri-studio', allow404: !discoveredCatHref }
          case '/blog/tag/[slug]':
            return { path: discoveredTagHref || '/blog/tag/yoga', allow404: !discoveredTagHref }
          case '/blog/preview/[token]':
            return { path: '/blog/preview/qa-preview-probe', allow404: true }
          case '/book/[sessionId]':
            return { path: `/book/${SEEDED_IDS.upcomingSessionIds[0]}`, allow404: true }
          case '/features/[slug]':
            return { path: discoveredFeatureHref || `/features/${SEEDED_IDS.featureSlug}` }
          case '/forms/[formId]':
            return { path: `/forms/${SEEDED_IDS.intakeFormId}` }
          case '/network-passes/share/[token]':
            return { path: '/network-passes/share/qa-share-probe', allow404: true }
          case '/studios/[slug]':
            return { path: `/studios/${SEEDED_IDS.marketingStudioSlug}` }
          case '/u/[slug]':
            return { path: `/u/${STUDIOS.yogaFlow}` }
          case '/webchat/embed/[slug]':
            return { path: `/webchat/embed/${STUDIOS.yogaFlow}` }
          default:
            return { path: pattern }
        }
      }

      for (const entry of SUBSYSTEM_A_PUBLIC_AUTH_ROUTES) {
        const resolved = resolveRoute(entry.pattern)
        guards.clear()
        const res = await safeGoto(page, webUrl(resolved.path), { waitUntil: 'domcontentloaded' })
        if (!resolved.allow404 && res) {
          expect(res.status(), `${resolved.path} HTTP status`).toBeLessThan(400)
        }
        await assertPageHealthy(page, {
          label: `Subsystem A ${entry.pattern} -> ${resolved.path}`,
          allow404: resolved.allow404,
        })
        guards.assertClean(`Subsystem A ${entry.pattern}`)
      }
    } finally {
      await context.close()
    }
  })

  test('Public Navbar Mega Menu, Pricing cycle toggle, FAQ accordion, and Studios directory are interactive', async ({
    browser,
  }) => {
    test.setTimeout(180_000)
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    try {
      await installLocalhostOnlyRouteGuard(context)
      await preseedLocale(context, 'en')
      const page = await context.newPage()
      const guards = attachRuntimeGuards(page)

      await page.goto(webUrl('/'), { waitUntil: 'domcontentloaded' })
      await assertPageHealthy(page, { label: 'Public Home' })

      // Click Mega Menu buttons directly (verifies keyboard/click support, not hover-only)
      const madeForBtn = page.locator('nav button').filter({ hasText: /Made for|Giải pháp/i }).first()
      await expect(madeForBtn).toBeVisible()
      await madeForBtn.click()
      await expect(
        page.locator('a[href*="/studios/"]').first()
      ).toBeVisible({ timeout: 5000 })

      const featuresBtn = page.locator('nav button').filter({ hasText: /Features|Tính năng/i }).first()
      await expect(featuresBtn).toBeVisible()
      await featuresBtn.click()
      await expect(
        page.locator('a[href*="/features"]').first()
      ).toBeVisible({ timeout: 5000 })

      // Pricing billing toggle & FAQ interaction
      await page.goto(webUrl('/pricing'), { waitUntil: 'domcontentloaded' })
      await assertPageHealthy(page, { label: 'Public Pricing' })
      const monthlyBtn = page.locator('button').filter({ hasText: /Monthly billing/i }).first()
      const annualBtn = page.locator('button').filter({ hasText: /Annual billing/i }).first()
      await expect(monthlyBtn).toBeVisible()
      await expect(page.locator('body')).toContainText('$13')
      await monthlyBtn.click()
      await expect(page.locator('body')).toContainText('$16')
      await expect(page.locator('body')).toContainText(/Flexible monthly billing/i)
      await annualBtn.click()
      await expect(page.locator('body')).toContainText('$13')

      const faqBtn = page
        .locator('button')
        .filter({ hasText: /Is the Free plan time-limited/i })
        .first()
      await expect(faqBtn).toBeVisible()
      await faqBtn.click()
      await expect(page.locator('body')).toContainText(/\$0 free forever/i)

      // Studios directory click-through to a studio solution page
      await page.goto(webUrl('/studios'), { waitUntil: 'domcontentloaded' })
      await assertPageHealthy(page, { label: 'Public Studios Directory' })
      const studioLinks = page.locator('main a[href^="/studios/"]')
      expect(await studioLinks.count()).toBeGreaterThanOrEqual(10)
      const yogaStudioCard = page
        .locator(`main a[href="/studios/${SEEDED_IDS.marketingStudioSlug}"]`)
        .first()
      await expect(yogaStudioCard).toBeVisible()
      await Promise.all([
        page.waitForURL((u) => u.pathname === `/studios/${SEEDED_IDS.marketingStudioSlug}`, {
          timeout: 15000,
        }),
        yogaStudioCard.click(),
      ])
      await assertPageHealthy(page, { label: `Studio Solution ${SEEDED_IDS.marketingStudioSlug}` })

      guards.assertClean('Public interactive controls')
    } finally {
      await context.close()
    }
  })

  test('Opaque-box Auth UI: Studio Owner login + subdomain session-handoff & Multi-Role Workspace Selector', async ({
    browser,
  }) => {
    test.setTimeout(180_000)
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const multiContext = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    try {
      await installLocalhostOnlyRouteGuard(context)
      await preseedLocale(context, 'vi')
      const page = await context.newPage()
      const guards = attachRuntimeGuards(page)

      // 1. Subdomain /login redirects to centralized root /login without redirect loop
      await page.goto(studioUrl(STUDIOS.yogaFlow, '/login'), { waitUntil: 'domcontentloaded' })
      await page.waitForURL((u) => u.hostname === 'localhost' && u.pathname === '/login', {
        timeout: 15000,
      })

      // 2. Real UI login as Studio Owner -> session-handoff -> yoga-flow.localhost/dashboard
      await loginViaWebUi(page, {
        email: PERSONAS.owner.email,
        password: PERSONAS.owner.password,
        studioSlug: STUDIOS.yogaFlow,
      })
      expect(page.url()).toContain(`${STUDIOS.yogaFlow}.localhost`)
      await assertPageHealthy(page, { label: 'Owner Post-Login Dashboard' })

      // 3. Multi-role user lands on /workspace-selector and can switch between studio & customer
      await installLocalhostOnlyRouteGuard(multiContext)
      await preseedLocale(multiContext, 'vi')
      const multiPage = await multiContext.newPage()
      const multiGuards = attachRuntimeGuards(multiPage)

      await multiPage.goto(webUrl('/login'), { waitUntil: 'load' })
      await multiPage.locator('#email').fill(PERSONAS.multirole.email)
      await multiPage.locator('#password').fill(PERSONAS.multirole.password)
      await expect(multiPage.locator('#email')).toHaveValue(PERSONAS.multirole.email)
      await Promise.all([
        multiPage.waitForURL((u) => u.pathname.startsWith('/workspace-selector'), { timeout: 45000 }),
        multiPage.locator('button[type="submit"]').click(),
      ])
      await assertPageHealthy(multiPage, { label: 'Workspace Selector' })

      const studioCard = multiPage
        .locator('button')
        .filter({ hasText: /Yoga Flow|yoga-flow/i })
        .first()
      await expect(studioCard).toBeVisible()
      await Promise.all([
        multiPage.waitForURL(
          (u) =>
            u.hostname.startsWith(`${STUDIOS.yogaFlow}.`) &&
            !u.pathname.includes('/api/auth/session-handoff'),
          { timeout: 20000 }
        ),
        studioCard.click(),
      ])
      await assertPageHealthy(multiPage, { label: 'Workspace Selector -> Studio Handoff' })

      guards.assertClean('Owner login flow')
      multiGuards.assertClean('Multi-role workspace selector flow')
    } finally {
      await multiContext.close()
      await context.close()
    }
  })
})
