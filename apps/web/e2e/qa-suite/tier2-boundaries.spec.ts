import { test, expect } from '@playwright/test'
import {
  ADMIN_BASE_URL,
  PERSONAS,
  STUDIOS,
  WEB_BASE_URL,
  adminUrl,
  installLocalhostOnlyRouteGuard,
  studioUrl,
  webUrl,
} from './helpers/env'
import {
  assertNoHorizontalOverflow,
  assertPageHealthy,
  assertStuvinBrandCompliance,
  attachRuntimeGuards,
  preseedLocale,
  reloadAndVerifyPersistence,
  toggleLocaleViaUi,
  toggleThemeViaUi,
} from './helpers/assertions'
import {
  createAuthenticatedAdminContext,
  createAuthenticatedWebContext,
} from './helpers/auth'

test.describe('Tier 2 — Boundaries, Responsive (1440/375), VI/EN, Light/Dark, Negative Inputs & RBAC', () => {
  test('Mobile (375x812) responsive layout & navigation controls across Subsystems A–F', async ({
    browser,
  }) => {
    test.setTimeout(240_000)

    // Subsystem A: Public Mobile Navbar
    {
      const context = await browser.newContext({ viewport: { width: 375, height: 812 } })
      try {
        await installLocalhostOnlyRouteGuard(context)
        await preseedLocale(context, 'vi')
        const page = await context.newPage()
        const guards = attachRuntimeGuards(page)

        for (const path of ['/', '/pricing', '/login', '/blog']) {
          await page.goto(webUrl(path), { waitUntil: 'domcontentloaded' })
          await assertPageHealthy(page, { label: `Mobile 375px A ${path}` })
        }
        await page.goto(webUrl('/'), { waitUntil: 'load' })
        const burger = page
          .locator('button[aria-label*="menu" i], button[aria-label*="Mở hoặc đóng menu" i]')
          .first()
        await expect(burger).toBeVisible()
        await expect(async () => {
          if (!(await page.locator('#public-mobile-navigation').isVisible())) {
            await burger.click()
          }
          await expect(page.locator('#public-mobile-navigation')).toBeVisible({ timeout: 1500 })
        }).toPass({ timeout: 10000 })
        guards.assertClean('Mobile 375px Subsystem A')
      } finally {
        await context.close()
      }
    }

    // Subsystem B: Studio Host Mobile Drawer & key pages (incl. /settings)
    {
      const { context, page } = await createAuthenticatedWebContext(browser, 'owner', {
        locale: 'vi',
        studioSlug: STUDIOS.yogaFlow,
        viewport: { width: 375, height: 812 },
      })
      try {
        const guards = attachRuntimeGuards(page)

        for (const path of ['/dashboard', '/classes', '/customers', '/finance', '/settings']) {
          await page.goto(studioUrl(STUDIOS.yogaFlow, path), { waitUntil: 'domcontentloaded' })
          await assertPageHealthy(page, { label: `Mobile 375px B ${path}` })
        }
        const drawerBtn = page
          .locator('button[aria-label="Open Navigation Drawer"], button[aria-label="Mở menu điều hướng"]')
          .first()
        await expect(drawerBtn).toBeVisible()
        await drawerBtn.click()
        const dialog = page.locator('dialog#mobile-navigation-drawer, dialog[open]').first()
        await expect(dialog).toBeVisible({ timeout: 5000 })
        const closeBtn = page
          .locator('button[aria-label="Close navigation drawer"], button[aria-label="Đóng menu điều hướng"]')
          .first()
        await closeBtn.click()
        guards.assertClean('Mobile 375px Subsystem B')
      } finally {
        await context.close()
      }
    }

    // Subsystem C: Customer Mobile Bottom Navigation
    {
      const { context, page } = await createAuthenticatedWebContext(browser, 'customer1', {
        locale: 'vi',
        studioSlug: STUDIOS.yogaFlow,
        viewport: { width: 375, height: 812 },
      })
      try {
        const guards = attachRuntimeGuards(page)
        for (const path of ['/customer/feed', '/customer/classes', '/customer/memberships', '/customer/profile']) {
          await page.goto(studioUrl(STUDIOS.yogaFlow, path), { waitUntil: 'domcontentloaded' })
          await assertPageHealthy(page, { label: `Mobile 375px C ${path}` })
        }
        await expect(page.locator('nav[aria-label="Mobile Navigation"]')).toBeVisible()
        guards.assertClean('Mobile 375px Subsystem C')
      } finally {
        await context.close()
      }
    }

    // Subsystem D & E: Teacher & Staff Portals on 375x812 must have zero horizontal overflow
    {
      const { context, page } = await createAuthenticatedWebContext(browser, 'teacher1', {
        locale: 'vi',
        studioSlug: STUDIOS.yogaFlow,
        viewport: { width: 375, height: 812 },
      })
      try {
        const guards = attachRuntimeGuards(page)
        await page.goto(studioUrl(STUDIOS.yogaFlow, '/teacher/classes'), {
          waitUntil: 'domcontentloaded',
        })
        await assertPageHealthy(page, { label: 'Mobile 375px Teacher /teacher/classes' })
        await assertNoHorizontalOverflow(page, 'Mobile 375px Teacher /teacher/classes')
        guards.assertClean('Mobile 375px Subsystem D')
      } finally {
        await context.close()
      }
    }

    {
      const { context, page } = await createAuthenticatedWebContext(browser, 'frontdesk', {
        locale: 'vi',
        studioSlug: STUDIOS.yogaFlow,
        viewport: { width: 375, height: 812 },
      })
      try {
        const guards = attachRuntimeGuards(page)
        await page.goto(studioUrl(STUDIOS.yogaFlow, '/staff/check-in'), {
          waitUntil: 'domcontentloaded',
        })
        await assertPageHealthy(page, { label: 'Mobile 375px Staff /staff/check-in' })
        await assertNoHorizontalOverflow(page, 'Mobile 375px Staff /staff/check-in')
        guards.assertClean('Mobile 375px Subsystem E')
      } finally {
        await context.close()
      }
    }

    // Subsystem F: Platform Admin on 375x812
    {
      const { context, page } = await createAuthenticatedAdminContext(browser, 'adminMaker', {
        locale: 'vi',
        viewport: { width: 375, height: 812 },
      })
      try {
        const guards = attachRuntimeGuards(page)
        for (const path of ['/dashboard', '/studios', '/billing']) {
          await page.goto(adminUrl(path), { waitUntil: 'domcontentloaded' })
          await assertPageHealthy(page, { label: `Mobile 375px F ${path}` })
        }
        guards.assertClean('Mobile 375px Subsystem F')
      } finally {
        await context.close()
      }
    }
  })

  test('VI & EN language switching via UI controls across Subsystems A, B, C, D, E, F', async ({
    browser,
  }) => {
    test.setTimeout(240_000)

    // Subsystem A: Public Navbar & Login VI <-> EN
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      try {
        await installLocalhostOnlyRouteGuard(context)
        await preseedLocale(context, 'vi')
        const page = await context.newPage()
        const guards = attachRuntimeGuards(page)

        await page.goto(webUrl('/'), { waitUntil: 'load' })
        await toggleLocaleViaUi(page, 'public-navbar', 'en')
        await expect(page.locator('header')).toContainText(/Pricing/i, { timeout: 10000 })
        await assertStuvinBrandCompliance(page, 'Public Home EN')
        await toggleLocaleViaUi(page, 'public-navbar', 'vi')
        await expect(page.locator('header')).toContainText(/Bảng giá/i, { timeout: 10000 })
        await assertStuvinBrandCompliance(page, 'Public Home VI')

        await page.goto(webUrl('/login'), { waitUntil: 'load' })
        await toggleLocaleViaUi(page, 'login', 'en')
        await assertStuvinBrandCompliance(page, 'Login EN')
        guards.assertClean('Locale toggle A')
      } finally {
        await context.close()
      }
    }

    // Subsystem B: Studio Host Desktop Topbar VI <-> EN
    {
      const { context, page } = await createAuthenticatedWebContext(browser, 'owner', {
        locale: 'vi',
        studioSlug: STUDIOS.yogaFlow,
      })
      try {
        const guards = attachRuntimeGuards(page)
        await page.goto(studioUrl(STUDIOS.yogaFlow, '/dashboard'), { waitUntil: 'load' })
        await toggleLocaleViaUi(page, 'studio-desktop', 'en')
        await assertPageHealthy(page, { label: 'Studio Dashboard EN' })
        await expect(page.locator('aside').first()).toContainText(/Dashboard|Classes|Settings/i)
        await toggleLocaleViaUi(page, 'studio-desktop', 'vi')
        await assertPageHealthy(page, { label: 'Studio Dashboard VI' })
        await expect(page.locator('aside').first()).toContainText(/Tổng quan|Lớp học|Cài đặt/i)
        guards.assertClean('Locale toggle B')
      } finally {
        await context.close()
      }
    }

    // Subsystem C: Customer Portal VI <-> EN
    {
      const { context, page } = await createAuthenticatedWebContext(browser, 'customer1', {
        locale: 'vi',
        studioSlug: STUDIOS.yogaFlow,
      })
      try {
        const guards = attachRuntimeGuards(page)
        await page.goto(studioUrl(STUDIOS.yogaFlow, '/customer/classes'), {
          waitUntil: 'load',
        })
        await toggleLocaleViaUi(page, 'customer', 'en')
        await assertPageHealthy(page, { label: 'Customer Classes EN' })
        await expect(page.locator('body')).toContainText(/Browse class schedule/i)
        guards.assertClean('Locale toggle C')
      } finally {
        await context.close()
      }
    }

    // Subsystem D & E: Teacher & Staff EN language toggle & render check
    {
      const { context, page } = await createAuthenticatedWebContext(browser, 'teacher1', {
        locale: 'vi',
        studioSlug: STUDIOS.yogaFlow,
      })
      try {
        const guards = attachRuntimeGuards(page)
        await page.goto(studioUrl(STUDIOS.yogaFlow, '/teacher/classes'), {
          waitUntil: 'load',
        })
        await page.locator('button[aria-label="Switch language"]').click()
        await page.waitForEvent('load', { timeout: 15000 }).catch(() => {})
        await assertPageHealthy(page, { label: 'Teacher Classes EN' })
        await expect(page.locator('aside').first()).toContainText(/Classes|Attendance/i)
        guards.assertClean('Locale toggle D')
      } finally {
        await context.close()
      }
    }

    {
      const { context, page } = await createAuthenticatedWebContext(browser, 'frontdesk', {
        locale: 'vi',
        studioSlug: STUDIOS.yogaFlow,
      })
      try {
        const guards = attachRuntimeGuards(page)
        await page.goto(studioUrl(STUDIOS.yogaFlow, '/staff/check-in'), {
          waitUntil: 'load',
        })
        await page.locator('button[aria-label="Switch language"]').click()
        await page.waitForEvent('load', { timeout: 15000 }).catch(() => {})
        await assertPageHealthy(page, { label: 'Staff Check-in EN' })
        await expect(page.locator('aside').first()).toContainText(/Check-in|Customers/i)
        guards.assertClean('Locale toggle E')
      } finally {
        await context.close()
      }
    }

    // Subsystem F: Platform Admin Header VI <-> EN
    {
      const { context, page } = await createAuthenticatedAdminContext(browser, 'adminMaker', {
        locale: 'vi',
      })
      try {
        const guards = attachRuntimeGuards(page)
        await page.goto(adminUrl('/dashboard'), { waitUntil: 'load' })
        await toggleLocaleViaUi(page, 'admin', 'en')
        await assertPageHealthy(page, { label: 'Admin Dashboard EN' })
        await expect(page.locator('body')).toContainText(/Executive Dashboard|Studios|Billing/i)
        guards.assertClean('Locale toggle F')
      } finally {
        await context.close()
      }
    }
  })

  test('Light & Dark mode UI switching, computed contrast, and F5 persistence across Studio & Customer', async ({
    browser,
  }) => {
    test.setTimeout(180_000)

    // Studio Host Light -> Dark (+ F5 persistence) -> Light (+ F5 persistence)
    {
      const { context, page } = await createAuthenticatedWebContext(browser, 'owner', {
        locale: 'en',
        studioSlug: STUDIOS.yogaFlow,
      })
      try {
        const guards = attachRuntimeGuards(page)
        await page.goto(studioUrl(STUDIOS.yogaFlow, '/dashboard'), { waitUntil: 'domcontentloaded' })
        await toggleThemeViaUi(page, 'dark')

        const darkBg = await page.evaluate(() =>
          getComputedStyle(document.body).backgroundColor
        )
        await assertPageHealthy(page, { label: 'Studio Dashboard Dark Mode' })

        await reloadAndVerifyPersistence(page, async () => {
          const isDarkAfterReload = await page.evaluate(() =>
            document.documentElement.classList.contains('dark')
          )
          const storedTheme = await page.evaluate(() => window.localStorage.getItem('stuvin_theme'))
          expect(isDarkAfterReload).toBe(true)
          expect(storedTheme).toBe('dark')
        })

        // Verify /settings & /refer-stuvin render cleanly in Dark Mode
        await page.goto(studioUrl(STUDIOS.yogaFlow, '/settings'), { waitUntil: 'domcontentloaded' })
        await assertPageHealthy(page, { label: 'Studio Settings Dark Mode' })
        await page.goto(studioUrl(STUDIOS.yogaFlow, '/refer-stuvin'), {
          waitUntil: 'domcontentloaded',
        })
        await assertPageHealthy(page, { label: 'Studio Refer STUVIN Dark Mode' })

        await toggleThemeViaUi(page, 'light')
        const lightBg = await page.evaluate(() =>
          getComputedStyle(document.body).backgroundColor
        )
        expect(darkBg).not.toEqual(lightBg)
        await reloadAndVerifyPersistence(page, async () => {
          const isDarkAfterLightReload = await page.evaluate(() =>
            document.documentElement.classList.contains('dark')
          )
          expect(isDarkAfterLightReload).toBe(false)
        })
        guards.assertClean('Theme toggle Studio')
      } finally {
        await context.close()
      }
    }

    // Customer Portal Light -> Dark (+ F5 persistence)
    {
      const { context, page } = await createAuthenticatedWebContext(browser, 'customer1', {
        locale: 'en',
        studioSlug: STUDIOS.yogaFlow,
      })
      try {
        const guards = attachRuntimeGuards(page)
        await page.goto(studioUrl(STUDIOS.yogaFlow, '/customer/feed'), {
          waitUntil: 'domcontentloaded',
        })
        await toggleThemeViaUi(page, 'dark')
        await reloadAndVerifyPersistence(page, async () => {
          const isDarkAfterReload = await page.evaluate(() =>
            document.documentElement.classList.contains('dark')
          )
          expect(isDarkAfterReload).toBe(true)
        })
        await assertPageHealthy(page, { label: 'Customer Feed Dark Mode' })
        guards.assertClean('Theme toggle Customer')
      } finally {
        await context.close()
      }
    }
  })

  test('Negative & boundary inputs: bad login password, expired/frozen/0-credit/no-waiver member booking denial', async ({
    browser,
  }) => {
    test.setTimeout(180_000)

    // 1. Wrong password on /login returns clear error without crash
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      try {
        await installLocalhostOnlyRouteGuard(context)
        await preseedLocale(context, 'en')
        const page = await context.newPage()
        const guards = attachRuntimeGuards(page, {
          allowedApiErrorStatuses: [{ urlPattern: '/api/auth/sign-in', statuses: [400, 401] }],
        })

        await page.goto(webUrl('/login'), { waitUntil: 'load' })
        await page.locator('#email').fill(PERSONAS.owner.email)
        await page.locator('#password').fill('DefinitelyWrongPassword!123')
        await expect(page.locator('#email')).toHaveValue(PERSONAS.owner.email)
        await page.locator('button[type="submit"]').click()

        await expect(page.locator('[role="alert"]').first()).toBeVisible({
          timeout: 10000,
        })
        expect(new URL(page.url()).pathname).toBe('/login')
        guards.assertClean('Invalid login password')
      } finally {
        await context.close()
      }
    }

    // 2. Customer entitlement boundary personas (customer4Expired, customer6Frozen, customer8ZeroCredits, customer3NoWaiver)
    for (const boundaryPersona of [
      'customer4Expired',
      'customer6Frozen',
      'customer8ZeroCredits',
      'customer3NoWaiver',
    ] as const) {
      const { context, page } = await createAuthenticatedWebContext(browser, boundaryPersona, {
        locale: 'en',
        studioSlug: STUDIOS.yogaFlow,
      })
      try {
        const guards = attachRuntimeGuards(page, {
          allowedApiErrorStatuses: [
            { urlPattern: '/api/customer/book', statuses: [400, 402, 403, 409, 422] },
          ],
        })

        await page.goto(studioUrl(STUDIOS.yogaFlow, '/customer/classes'), {
          waitUntil: 'domcontentloaded',
        })
        await assertPageHealthy(page, { label: `Boundary ${boundaryPersona} /customer/classes` })

        // Switch to Browse class schedule tab where open class sessions render Book now
        const browseTab = page
          .locator('button')
          .filter({ hasText: /Browse class schedule|Khám phá lịch lớp/i })
          .first()
        await expect(browseTab).toBeVisible({ timeout: 10000 })
        await browseTab.click()

        const bookBtn = page
          .locator('button:not([disabled])')
          .filter({ hasText: /^Book now$|^Đặt ngay$/i })
          .first()
        await expect(bookBtn, `Expected enabled Book now button for ${boundaryPersona}`).toBeVisible({
          timeout: 15000,
        })
        await bookBtn.click()

        const dialog = page.locator('div[role="dialog"]').first()
        await expect(dialog).toBeVisible({ timeout: 5000 })
        const confirmBtn = dialog
          .locator('button')
          .filter({ hasText: /Confirm & Reserve|Xác nhận đặt chỗ/i })
          .first()
        await expect(confirmBtn).toBeVisible()

        const [bookRes] = await Promise.all([
          page.waitForResponse(
            (res) =>
              res.url().includes('/api/customer/book') && res.request().method() === 'POST',
            { timeout: 15000 }
          ),
          confirmBtn.click(),
        ])
        expect(
          [400, 402, 403, 409, 422].includes(bookRes.status()),
          `Boundary persona ${boundaryPersona} POST /api/customer/book must deny with 4xx (got ${bookRes.status()})`
        ).toBe(true)

        await expect(page.locator('[role="alert"]').first()).toBeVisible({ timeout: 5000 })
        guards.assertClean(`Boundary booking denial (${boundaryPersona})`)
      } finally {
        await context.close()
      }
    }
  })

  test('RBAC enforcement, cross-tenant isolation & zero redirect loops across portals', async ({
    browser,
  }) => {
    test.setTimeout(180_000)

    // 1. Customer attempting Studio Host routes cannot access Studio Admin data or enter redirect loop
    {
      const { context, page } = await createAuthenticatedWebContext(browser, 'customer1', {
        locale: 'en',
        studioSlug: STUDIOS.yogaFlow,
      })
      try {
        const guards = attachRuntimeGuards(page, {
          allowedApiErrorStatuses: [{ urlPattern: '/api/', statuses: [401, 403] }],
        })

        for (const restricted of ['/settings', '/finance', '/marketing']) {
          await page.goto(studioUrl(STUDIOS.yogaFlow, restricted), {
            waitUntil: 'domcontentloaded',
          })
          const finalPath = new URL(page.url()).pathname
          expect(
            ['/customer', '/unauthorized', '/portal'].some((p) => finalPath.startsWith(p)),
            `Customer hitting ${restricted} must be gated away from host route (got ${finalPath})`
          ).toBe(true)
        }
        guards.assertClean('Customer RBAC isolation')
      } finally {
        await context.close()
      }
    }

    // 2. Teacher & FrontDesk attempting /settings or /marketing are gated cleanly
    for (const staffKey of ['teacher1', 'frontdesk'] as const) {
      const { context, page } = await createAuthenticatedWebContext(browser, staffKey, {
        locale: 'en',
        studioSlug: STUDIOS.yogaFlow,
      })
      try {
        const guards = attachRuntimeGuards(page, {
          allowedApiErrorStatuses: [{ urlPattern: '/api/', statuses: [403] }],
        })

        for (const restricted of ['/settings', '/marketing']) {
          await page.goto(studioUrl(STUDIOS.yogaFlow, restricted), {
            waitUntil: 'domcontentloaded',
          })
          const finalPath = new URL(page.url()).pathname
          expect(
            finalPath !== restricted,
            `${staffKey} must not remain on restricted ${restricted}`
          ).toBe(true)
        }
        guards.assertClean(`${staffKey} RBAC gate`)
      } finally {
        await context.close()
      }
    }

    // 3. Cross-tenant isolation: saigon-dance owner visiting yoga-flow dashboard
    {
      const { context, page } = await createAuthenticatedWebContext(browser, 'ownerDance', {
        locale: 'en',
        studioSlug: STUDIOS.saigonDance,
      })
      try {
        const guards = attachRuntimeGuards(page, {
          allowedApiErrorStatuses: [{ urlPattern: '/api/', statuses: [401, 403] }],
        })

        await page.goto(studioUrl(STUDIOS.yogaFlow, '/dashboard'), {
          waitUntil: 'domcontentloaded',
        })
        const finalUrl = page.url()
        expect(
          finalUrl.includes('/unauthorized') ||
            finalUrl.includes('/login') ||
            finalUrl.includes('/workspace-selector'),
          `Cross-tenant access to yoga-flow by saigon-dance owner must be denied (got ${finalUrl})`
        ).toBe(true)
        guards.assertClean('Cross-tenant isolation')
      } finally {
        await context.close()
      }
    }

    // 4. Unauthenticated visitor hitting Platform Admin protected route redirects to /login
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      try {
        await installLocalhostOnlyRouteGuard(context)
        await preseedLocale(context, 'vi', [WEB_BASE_URL, ADMIN_BASE_URL])
        const page = await context.newPage()
        const guards = attachRuntimeGuards(page)

        await page.goto(adminUrl('/studios'), { waitUntil: 'domcontentloaded' })
        expect(new URL(page.url()).pathname).toBe('/login')
        guards.assertClean('Unauthenticated Admin redirect')
      } finally {
        await context.close()
      }
    }
  })
})
