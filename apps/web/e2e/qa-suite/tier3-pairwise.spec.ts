import { test, expect } from '@playwright/test'
import { PERSONAS, STUDIOS, installLocalhostOnlyRouteGuard, studioUrl, webUrl } from './helpers/env'
import {
  assertPageHealthy,
  attachRuntimeGuards,
  preseedLocale,
  reloadAndVerifyPersistence,
} from './helpers/assertions'
import { createAuthenticatedWebContext } from './helpers/auth'

interface PairwiseCase {
  readonly id: string
  readonly persona: 'owner' | 'operator' | 'frontdesk' | 'teacher1' | 'customer1' | 'ownerPilates'
  readonly studio: string
  readonly route: string
  readonly locale: 'vi' | 'en'
  readonly theme: 'light' | 'dark'
  readonly viewport: { width: number; height: number }
}

const PAIRWISE_MATRIX: readonly PairwiseCase[] = [
  {
    id: 'PW-01',
    persona: 'owner',
    studio: STUDIOS.yogaFlow,
    route: '/dashboard',
    locale: 'vi',
    theme: 'light',
    viewport: { width: 1440, height: 900 },
  },
  {
    id: 'PW-02',
    persona: 'owner',
    studio: STUDIOS.yogaFlow,
    route: '/settings?tab=payments',
    locale: 'en',
    theme: 'dark',
    viewport: { width: 375, height: 812 },
  },
  {
    id: 'PW-03',
    persona: 'operator',
    studio: STUDIOS.yogaFlow,
    route: '/classes',
    locale: 'en',
    theme: 'light',
    viewport: { width: 375, height: 812 },
  },
  {
    id: 'PW-04',
    persona: 'operator',
    studio: STUDIOS.yogaFlow,
    route: '/appointments/requests',
    locale: 'vi',
    theme: 'dark',
    viewport: { width: 1440, height: 900 },
  },
  {
    id: 'PW-05',
    persona: 'frontdesk',
    studio: STUDIOS.yogaFlow,
    route: '/staff/check-in',
    locale: 'vi',
    theme: 'light',
    viewport: { width: 1440, height: 900 },
  },
  {
    id: 'PW-06',
    persona: 'frontdesk',
    studio: STUDIOS.yogaFlow,
    route: '/staff/customers',
    locale: 'en',
    theme: 'dark',
    viewport: { width: 375, height: 812 },
  },
  {
    id: 'PW-07',
    persona: 'teacher1',
    studio: STUDIOS.yogaFlow,
    route: '/teacher/classes',
    locale: 'en',
    theme: 'light',
    viewport: { width: 1440, height: 900 },
  },
  {
    id: 'PW-08',
    persona: 'teacher1',
    studio: STUDIOS.yogaFlow,
    route: '/teacher/payroll',
    locale: 'vi',
    theme: 'dark',
    viewport: { width: 375, height: 812 },
  },
  {
    id: 'PW-09',
    persona: 'customer1',
    studio: STUDIOS.yogaFlow,
    route: '/customer/classes',
    locale: 'vi',
    theme: 'dark',
    viewport: { width: 375, height: 812 },
  },
  {
    id: 'PW-10',
    persona: 'customer1',
    studio: STUDIOS.saigonDance,
    route: '/customer/feed',
    locale: 'en',
    theme: 'light',
    viewport: { width: 1440, height: 900 },
  },
  {
    id: 'PW-11',
    persona: 'ownerPilates',
    studio: STUDIOS.zenPilates,
    route: '/apps',
    locale: 'vi',
    theme: 'light',
    viewport: { width: 1440, height: 900 },
  },
  {
    id: 'PW-12',
    persona: 'ownerPilates',
    studio: STUDIOS.zenPilates,
    route: '/pos',
    locale: 'en',
    theme: 'dark',
    viewport: { width: 375, height: 812 },
  },
]

test.describe('Tier 3 — Cross-Feature Pairwise Matrix & Live AppActivation Interactions', () => {
  for (const tc of PAIRWISE_MATRIX) {
    test(`${tc.id}: ${tc.persona} x ${tc.studio} x ${tc.route} x ${tc.locale} x ${tc.theme} x ${tc.viewport.width}px`, async ({
      browser,
    }) => {
      test.setTimeout(90_000)
      const { context, page } = await createAuthenticatedWebContext(browser, tc.persona, {
        studioSlug: tc.studio,
        locale: tc.locale,
        theme: tc.theme,
        viewport: tc.viewport,
      })
      try {
        const guards = attachRuntimeGuards(page)

        await page.goto(studioUrl(tc.studio, tc.route), { waitUntil: 'domcontentloaded' })
        await assertPageHealthy(page, { label: `${tc.id} (${tc.route})` })
        guards.assertClean(tc.id)
      } finally {
        await context.close()
      }
    })
  }

  test('PW-13: Live AppActivation toggle on /apps (app-tuitions) dynamically updates Sidebar & persists across F5; comingSoon app stays locked', async ({
    browser,
  }) => {
    test.setTimeout(120_000)
    // zen-pilates (STARTER) starts with app-tuitions INACTIVE, and app-tuitions is FREE plan
    const { context, page } = await createAuthenticatedWebContext(browser, 'ownerPilates', {
      studioSlug: STUDIOS.zenPilates,
      locale: 'en',
      viewport: { width: 1440, height: 900 },
    })
    try {
      const guards = attachRuntimeGuards(page)

      await page.goto(studioUrl(STUDIOS.zenPilates, '/apps'), { waitUntil: 'domcontentloaded' })
      await assertPageHealthy(page, { label: 'zen-pilates /apps' })

      // Verify app-belt-tracking is marked Coming soon and has zero action buttons
      const beltCard = page.locator('[data-app-id="app-belt-tracking"]').first()
      await expect(beltCard).toBeVisible({ timeout: 10000 })
      await expect(beltCard).toContainText(/Coming soon|Sắp ra mắt/i)
      expect(await beltCard.locator('button').count()).toBe(0)

      // Activate Tuitions (FREE app) via UI
      const tuitionsCard = page.locator('[data-app-id="app-tuitions"]').first()
      await expect(tuitionsCard).toBeVisible({ timeout: 10000 })

      const activateBtn = tuitionsCard
        .locator('button')
        .filter({ hasText: /Activate|Kích hoạt|Open|Mở/i })
        .first()
      await expect(activateBtn).toBeVisible()
      const btnTextBefore = (await activateBtn.innerText()).trim()

      if (/Activate|Kích hoạt/i.test(btnTextBefore)) {
        await activateBtn.click()
        const modalActivateBtn = page
          .locator('div[role="dialog"] button, button')
          .filter({ hasText: /^Activate$|^Kích hoạt$/i })
          .last()
        await expect(modalActivateBtn).toBeVisible({ timeout: 5000 })
        await modalActivateBtn.click()
        await expect(tuitionsCard).toContainText(/Active/i, { timeout: 10000 })
      }

      // Verify Sidebar now shows Tuition Ledgers and persists across F5
      await reloadAndVerifyPersistence(page, async () => {
        await expect(
          page.locator('aside a[href="/tuition-ledgers"]').first()
        ).toBeVisible({ timeout: 10000 })
      })

      // Restore original state (deactivate app-tuitions) so zen-pilates baseline stays clean
      const freshTuitionsCard = page.locator('[data-app-id="app-tuitions"]').first()
      await freshTuitionsCard.locator('button').first().click()
      const deactivateBtn = page
        .locator('button')
        .filter({ hasText: /Deactivate app|Huỷ kích hoạt|Deactivate|Tắt ứng dụng/i })
        .first()
      await expect(deactivateBtn).toBeVisible({ timeout: 5000 })
      await deactivateBtn.click()
      await expect(freshTuitionsCard).toContainText(/Available/i, { timeout: 10000 })

      await reloadAndVerifyPersistence(page, async () => {
        await expect(page.locator('aside a[href="/tuition-ledgers"]')).toHaveCount(0)
      })

      guards.assertClean('PW-13 Live AppActivation toggle')
    } finally {
      await context.close()
    }
  })

  test('PW-14: Multi-role user switches between yoga-flow Studio Host and saigon-dance Customer Portal via /workspace-selector', async ({
    browser,
  }) => {
    test.setTimeout(120_000)
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    try {
      await installLocalhostOnlyRouteGuard(context)
      await preseedLocale(context, 'en')
      const page = await context.newPage()
      const guards = attachRuntimeGuards(page)

      await page.goto(webUrl('/login'), { waitUntil: 'load' })
      await page.locator('#email').fill(PERSONAS.multirole.email)
      await page.locator('#password').fill(PERSONAS.multirole.password)
      await expect(page.locator('#email')).toHaveValue(PERSONAS.multirole.email)
      await Promise.all([
        page.waitForURL((u) => u.pathname.startsWith('/workspace-selector'), { timeout: 45000 }),
        page.locator('button[type="submit"]').click(),
      ])

      // Switch to Customer dashboard first
      const custBtn = page.locator('button').filter({ hasText: /Customer dashboard/i }).first()
      await expect(custBtn).toBeVisible()
      await Promise.all([
        page.waitForURL((u) => u.pathname.startsWith('/customer'), { timeout: 45000 }),
        custBtn.click(),
      ])
      await assertPageHealthy(page, { label: 'PW-14 Multi-role Customer Portal' })

      // Return to /workspace-selector and switch into yoga-flow Studio Host
      await page.goto(webUrl('/workspace-selector'), { waitUntil: 'domcontentloaded' })
      const studioCard = page
        .locator('button')
        .filter({ hasText: /Yoga Flow|yoga-flow/i })
        .first()
      await expect(studioCard).toBeVisible()
      await Promise.all([
        page.waitForURL(
          (u) =>
            u.hostname.startsWith(`${STUDIOS.yogaFlow}.`) &&
            !u.pathname.includes('/api/auth/session-handoff'),
          { timeout: 45000 }
        ),
        studioCard.click(),
      ])
      await assertPageHealthy(page, { label: 'PW-14 Multi-role Studio Host' })

      guards.assertClean('PW-14 Multi-role Workspace Switch')
    } finally {
      await context.close()
    }
  })
})
