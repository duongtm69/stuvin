import { test, expect } from '@playwright/test'
import { ADMIN_BASE_URL, PERSONAS, SEEDED_IDS, adminUrl, installLocalhostOnlyRouteGuard } from './helpers/env'
import { assertPageHealthy, attachRuntimeGuards, preseedLocale, safeGoto } from './helpers/assertions'
import { createAuthenticatedAdminContext, loginAdminViaUi } from './helpers/auth'
import { SUBSYSTEM_F_ADMIN_ROUTES } from './helpers/route-manifest'

test.describe('Tier 1 — Subsystem F: STUVIN Platform Admin (35 routes)', () => {
  test('Route manifest covers all 35 Platform Admin routes', () => {
    expect(SUBSYSTEM_F_ADMIN_ROUTES).toHaveLength(35)
  })

  test('Admin UI login + 2FA wizard/verification completes and lands in Admin Dashboard', async ({
    browser,
  }) => {
    test.setTimeout(180_000)
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    try {
      await installLocalhostOnlyRouteGuard(context)
      await preseedLocale(context, 'vi', [ADMIN_BASE_URL])
      const page = await context.newPage()
      const guards = attachRuntimeGuards(page)

      await loginAdminViaUi(page, PERSONAS.adminMaker.email, PERSONAS.adminMaker.password)
      await assertPageHealthy(page, { label: 'Admin Post-2FA Landing' })
      const finalPath = new URL(page.url()).pathname
      expect(
        ['/dashboard', '/billing', '/approvals'].some((p) => finalPath.startsWith(p)),
        `Expected admin landing route, got ${finalPath}`
      ).toBe(true)

      guards.assertClean('Admin UI login + 2FA')
    } finally {
      await context.close()
    }
  })

  test('All 35 Platform Admin routes render cleanly without runtime errors, overflow, or STUVIN brand violations', async ({
    browser,
  }) => {
    test.setTimeout(900_000)
    const { context, page } = await createAuthenticatedAdminContext(browser, 'adminMaker', {
      locale: 'vi',
      viewport: { width: 1440, height: 900 },
    })
    try {
      const guards = attachRuntimeGuards(page, {
        // /billing/invoices/[id]/refund probes /refund-requests/[commandKey] returning 404 when no draft exists yet
        allowedApiErrorStatuses: [
          { urlPattern: /\/api\/billing\/invoices\/[^/]+\/refund-requests\//, statuses: [404] },
        ],
      })

      // Discover real blog post ID and support case ID
      await safeGoto(page, adminUrl('/blog/posts'), { waitUntil: 'domcontentloaded' })
      const postHref = await page
        .locator('a[href^="/blog/posts/"]:not([href$="/new"])')
        .first()
        .getAttribute('href', { timeout: 15000 })
        .catch(() => null)

      await safeGoto(page, adminUrl('/support'), { waitUntil: 'domcontentloaded' })
      const supportHref = await page
        .locator('a[href^="/support/"]')
        .first()
        .getAttribute('href', { timeout: 15000 })
        .catch(() => null)

      const resolveAdminRoute = (pattern: string): { path: string; allow404?: boolean } => {
        switch (pattern) {
          case '/studios/[orgId]':
            return { path: `/studios/${SEEDED_IDS.adminOrgId}` }
          case '/users/[userId]':
            return { path: `/users/${SEEDED_IDS.adminUserId}` }
          case '/blog/posts/[id]':
            return { path: postHref || '/blog/posts/qa-probe', allow404: !postHref }
          case '/billing/invoices/[id]/refund':
            return { path: `/billing/invoices/${SEEDED_IDS.platformInvoices.zpUpcoming}/refund` }
          case '/support/[id]':
            return { path: supportHref || `/support/${SEEDED_IDS.supportCaseIds[0]}` }
          default:
            return { path: pattern }
        }
      }

      for (const entry of SUBSYSTEM_F_ADMIN_ROUTES) {
        if (entry.pattern === '/login' || entry.pattern === '/setup-2fa' || entry.pattern === '/login/2fa') {
          guards.clear()
          const res = await safeGoto(page, adminUrl(entry.pattern), { waitUntil: 'domcontentloaded' })
          if (res) expect(res.status()).toBeLessThan(400)
          await assertPageHealthy(page, { label: `Subsystem F ${entry.pattern}` })
          guards.assertClean(`Subsystem F ${entry.pattern}`)
          continue
        }

        const resolved = resolveAdminRoute(entry.pattern)
        guards.clear()
        const res = await safeGoto(page, adminUrl(resolved.path), { waitUntil: 'domcontentloaded' })
        if (!resolved.allow404 && res) {
          expect(res.status(), `Admin route ${resolved.path}`).toBeLessThan(400)
        }
        await assertPageHealthy(page, {
          label: `Subsystem F ${entry.pattern} -> ${resolved.path}`,
          allow404: resolved.allow404,
        })
        guards.assertClean(`Subsystem F ${entry.pattern}`)
      }

      // Exercise Global Search Modal (Cmd+K / header search button)
      await safeGoto(page, adminUrl('/dashboard'), { waitUntil: 'load' })
      await page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {})
      const searchBtn = page
        .locator('header button')
        .filter({ hasText: /Tìm kiếm|Search|⌘K|Ctrl\+K/i })
        .first()
      await expect(searchBtn).toBeVisible({ timeout: 10000 })
      const modalInput = page.locator('input[type="search"], input[placeholder*="Tìm"], input[placeholder*="Search"]').last()
      await expect(async () => {
        await searchBtn.click()
        await expect(modalInput).toBeVisible({ timeout: 1500 })
      }).toPass({ timeout: 10000 })
      await modalInput.fill('yoga-flow')
      await page.waitForTimeout(400)
      guards.assertClean('Admin Global Search Modal')
    } finally {
      await context.close()
    }
  })
})
