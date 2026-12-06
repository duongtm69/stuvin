import { test, expect } from '@playwright/test'
import { SEEDED_IDS, STUDIOS, studioUrl } from './helpers/env'
import { assertPageHealthy, attachRuntimeGuards, safeGoto } from './helpers/assertions'
import { createAuthenticatedWebContext } from './helpers/auth'
import {
  SUBSYSTEM_C_CUSTOMER_ROUTES,
  SUBSYSTEM_D_TEACHER_ROUTES,
  SUBSYSTEM_E_STAFF_ROUTES,
} from './helpers/route-manifest'

test.describe('Tier 1 — Subsystems C, D, E: Customer (19), Teacher (7), and Staff (6) Portals', () => {
  test('Route manifest covers all 19 Customer, 7 Teacher, and 6 Staff routes', () => {
    expect(SUBSYSTEM_C_CUSTOMER_ROUTES).toHaveLength(19)
    expect(SUBSYSTEM_D_TEACHER_ROUTES).toHaveLength(7)
    expect(SUBSYSTEM_E_STAFF_ROUTES).toHaveLength(6)
  })

  test('Subsystem C: All 19 Customer / Member Portal routes render cleanly', async ({
    browser,
  }) => {
    test.setTimeout(300_000)
    const { context, page } = await createAuthenticatedWebContext(browser, 'customer1', {
      locale: 'vi',
      studioSlug: STUDIOS.yogaFlow,
      viewport: { width: 1440, height: 900 },
    })
    try {
      const guards = attachRuntimeGuards(page)

      // Discover real community post & on-demand collection IDs after client hydration/fetch completes
      await safeGoto(page, studioUrl(STUDIOS.yogaFlow, '/portal/community'), {
        waitUntil: 'domcontentloaded',
      })
      const postHref = await page
        .locator('a[href^="/portal/community/"]')
        .first()
        .getAttribute('href', { timeout: 10000 })
        .catch(() => null)

      await safeGoto(page, studioUrl(STUDIOS.yogaFlow, '/portal/on-demand'), {
        waitUntil: 'domcontentloaded',
      })
      const mediaHref = await page
        .locator('a[href^="/portal/on-demand/"]')
        .first()
        .getAttribute('href', { timeout: 10000 })
        .catch(() => null)

      for (const entry of SUBSYSTEM_C_CUSTOMER_ROUTES) {
        let path = entry.pattern
        let allow404 = false
        if (path === '/portal/community/[postId]') {
          path = postHref || `/portal/community/${SEEDED_IDS.communityPostId}`
        } else if (path === '/portal/on-demand/[id]') {
          path = mediaHref || `/portal/on-demand/${SEEDED_IDS.mediaItemId}`
          allow404 = !mediaHref
        }

        guards.clear()
        const res = await safeGoto(page, studioUrl(STUDIOS.yogaFlow, path), {
          waitUntil: 'domcontentloaded',
        })
        if (!allow404 && res) {
          expect(res.status(), `Customer route ${path}`).toBeLessThan(400)
        }
        await assertPageHealthy(page, {
          label: `Subsystem C ${entry.pattern} -> ${path}`,
          allow404,
        })
        guards.assertClean(`Subsystem C ${entry.pattern}`)
      }

      // Verify customer interactive tabs on /customer/referral & /customer/classes
      await safeGoto(page, studioUrl(STUDIOS.yogaFlow, '/customer/classes'), {
        waitUntil: 'domcontentloaded',
      })
      await assertPageHealthy(page, { label: 'Customer Classes Interactive' })

      await safeGoto(page, studioUrl(STUDIOS.yogaFlow, '/customer/referral'), {
        waitUntil: 'domcontentloaded',
      })
      await assertPageHealthy(page, { label: 'Customer Referral Interactive' })
    } finally {
      await context.close()
    }
  })

  test('Subsystem D: All 7 Teacher Portal routes render cleanly without escaping Teacher Portal', async ({
    browser,
  }) => {
    test.setTimeout(240_000)
    const { context, page } = await createAuthenticatedWebContext(browser, 'teacher1', {
      locale: 'vi',
      studioSlug: STUDIOS.yogaFlow,
      viewport: { width: 1440, height: 900 },
    })
    try {
      const guards = attachRuntimeGuards(page)

      for (const entry of SUBSYSTEM_D_TEACHER_ROUTES) {
        guards.clear()
        const res = await safeGoto(page, studioUrl(STUDIOS.yogaFlow, entry.pattern), {
          waitUntil: 'domcontentloaded',
        })
        if (res) {
          expect(res.status(), `Teacher route ${entry.pattern}`).toBeLessThan(400)
        }
        await assertPageHealthy(page, { label: `Subsystem D ${entry.pattern}` })
        const finalPathname = new URL(page.url()).pathname
        expect(
          finalPathname.startsWith('/teacher'),
          `Teacher route ${entry.pattern} must remain inside /teacher/* portal (got ${finalPathname})`
        ).toBe(true)
        guards.assertClean(`Subsystem D ${entry.pattern}`)
      }
    } finally {
      await context.close()
    }
  })

  test('Subsystem E: All 6 Staff Operations Portal routes render cleanly without escaping Staff Portal', async ({
    browser,
  }) => {
    test.setTimeout(240_000)
    const { context, page } = await createAuthenticatedWebContext(browser, 'frontdesk', {
      locale: 'vi',
      studioSlug: STUDIOS.yogaFlow,
      viewport: { width: 1440, height: 900 },
    })
    try {
      const guards = attachRuntimeGuards(page)

      for (const entry of SUBSYSTEM_E_STAFF_ROUTES) {
        guards.clear()
        const res = await safeGoto(page, studioUrl(STUDIOS.yogaFlow, entry.pattern), {
          waitUntil: 'domcontentloaded',
        })
        if (res) {
          expect(res.status(), `Staff route ${entry.pattern}`).toBeLessThan(400)
        }
        await assertPageHealthy(page, { label: `Subsystem E ${entry.pattern}` })
        const finalPathname = new URL(page.url()).pathname
        expect(
          finalPathname.startsWith('/staff'),
          `Staff route ${entry.pattern} must remain inside /staff/* portal (got ${finalPathname})`
        ).toBe(true)
        guards.assertClean(`Subsystem E ${entry.pattern}`)
      }
    } finally {
      await context.close()
    }
  })
})
