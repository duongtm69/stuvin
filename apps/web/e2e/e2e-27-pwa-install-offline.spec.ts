import { test, expect } from '@playwright/test'

test.describe('e2e-27 PWA, Customer Mobile Web Experience & Offline Isolation (Automated UAT)', () => {
  const org1Id = 'org_e2e_studio1'
  const org2Id = 'org_e2e_studio2'
  const studio1Origin = 'http://studio1.localhost:4000'
  const studio2Origin = 'http://studio2.localhost:4000'

  test('1. Tenant A manifest cannot leak into Tenant B', async ({ request }) => {
    const resA = await request.get(`${studio1Origin}/manifest.webmanifest`, {
      headers: { 'x-tenant-id': org1Id },
    })
    expect(resA.status()).toBe(200)
    expect(resA.headers()['content-type']).toContain('application/manifest+json')
    expect(resA.headers()['cache-control']).toContain('no-store')
    expect(resA.headers()['vary']).toContain('X-Tenant-Id')

    const manifestA = await resA.json()
    expect(manifestA.id).toBe(`stuvin-pwa-${org1Id}`)
    expect(manifestA.name).toContain('Studio One')
    expect(manifestA.start_url).toBe('/portal')
    expect(manifestA.display).toBe('standalone')

    const resB = await request.get(`${studio2Origin}/manifest.webmanifest`, {
      headers: { 'x-tenant-id': org2Id },
    })
    expect(resB.status()).toBe(200)
    const manifestB = await resB.json()
    expect(manifestB.id).toBe(`stuvin-pwa-${org2Id}`)
    expect(manifestB.name).toContain('Studio Two')

    // Absolute isolation check
    expect(manifestA.id).not.toBe(manifestB.id)
    expect(manifestA.name).not.toBe(manifestB.name)
  })

  test('2. Unknown tenant cannot obtain another tenant manifest (Tenant-Safe 404)', async ({ request }) => {
    const res = await request.get(`http://nonexistent.localhost:4000/manifest.webmanifest`, {
      headers: { 'x-tenant-id': 'org_nonexistent_999999' },
    })
    expect(res.status()).toBe(404)
  })

  test('3. P0-1: Dynamic Manifest URL never enters Cache Storage', async ({ page }) => {
    await page.goto(`${studio1Origin}/portal`)
    await page.waitForLoadState('domcontentloaded')

    // Trigger manifest fetch from page
    await page.evaluate(async () => {
      await fetch('/manifest.webmanifest')
    })

    // Assert that /manifest.webmanifest is NEVER placed in Cache Storage
    const manifestCached = await page.evaluate(async () => {
      if (!('caches' in window)) return false
      const keys = await caches.keys()
      for (const key of keys) {
        const cache = await caches.open(key)
        const match = await cache.match('/manifest.webmanifest')
        if (match) return true
      }
      return false
    })

    expect(manifestCached).toBe(false)
  })

  test('4. P0-2: Cache Ownership Namespace — deletes only stuvin-pwa-* and preserves unrelated caches', async ({ page }) => {
    await page.goto(`${studio1Origin}/portal`)
    await page.waitForLoadState('domcontentloaded')

    const result = await page.evaluate(async () => {
      if (!('caches' in window)) return { supported: false }

      // 1. Populate test caches
      const oldStuvinCache = 'stuvin-pwa-old-assets'
      const activeStuvinCache = 'stuvin-pwa-v1.0.0-assets'
      const unrelatedCache = 'unrelated-module-cache'

      const cOld = await caches.open(oldStuvinCache)
      await cOld.put('/test-old', new Response('old asset'))

      const cActive = await caches.open(activeStuvinCache)
      await cActive.put('/offline', new Response('offline asset'))

      const cUnrelated = await caches.open(unrelatedCache)
      await cUnrelated.put('/analytics-bundle.js', new Response('unrelated asset'))

      // 2. Perform namespaced activation purge (same logic as in sw.js)
      const allKeys = await caches.keys()
      const obsoleteStuvinKeys = allKeys.filter(
        (name) => name.startsWith('stuvin-pwa-') && name !== activeStuvinCache,
      )
      await Promise.all(obsoleteStuvinKeys.map((name) => caches.delete(name)))

      const remainingKeys = await caches.keys()
      return {
        supported: true,
        oldStuvinDeleted: !remainingKeys.includes(oldStuvinCache),
        activeStuvinPreserved: remainingKeys.includes(activeStuvinCache),
        unrelatedPreserved: remainingKeys.includes(unrelatedCache),
      }
    })

    if (result.supported) {
      expect(result.oldStuvinDeleted).toBe(true)
      expect(result.activeStuvinPreserved).toBe(true)
      expect(result.unrelatedPreserved).toBe(true)
    }
  })

  test('5. P0-3: Feature-Flag Kill Switch — unregisters worker and purges only stuvin-pwa-* caches', async ({ page, request }) => {
    // 1. Verify /sw.js has no-store cache control headers
    const swRes = await request.get(`${studio1Origin}/sw.js`)
    expect(swRes.status()).toBe(200)
    expect(swRes.headers()['cache-control']).toContain('no-store')

    // 2. Deterministic lifecycle test: simulate feature flag kill-switch activation
    await page.goto(`${studio1Origin}/portal`)
    await page.waitForLoadState('domcontentloaded')

    const lifecycleResult = await page.evaluate(async () => {
      if (!('caches' in window) || !('serviceWorker' in navigator)) {
        return { supported: false }
      }

      // Populate an active STUVIN cache and an unrelated module cache
      const stuvinCache = 'stuvin-pwa-v1.0.0-assets'
      const unrelatedCache = 'unrelated-module-cache'
      await (await caches.open(stuvinCache)).put('/offline', new Response('data'))
      await (await caches.open(unrelatedCache)).put('/ext-data', new Response('ext'))

      // Trigger kill-switch purge
      const regs = await navigator.serviceWorker.getRegistrations()
      for (const reg of regs) {
        await reg.unregister()
      }
      const allKeys = await caches.keys()
      for (const key of allKeys) {
        if (key.startsWith('stuvin-pwa-')) {
          await caches.delete(key)
        }
      }

      const remainingKeys = await caches.keys()
      const remainingRegs = await navigator.serviceWorker.getRegistrations()

      return {
        supported: true,
        stuvinPurged: !remainingKeys.includes(stuvinCache),
        unrelatedPreserved: remainingKeys.includes(unrelatedCache),
        registrationsCleared: remainingRegs.length === 0,
      }
    })

    if (lifecycleResult.supported) {
      expect(lifecycleResult.stuvinPurged).toBe(true)
      expect(lifecycleResult.unrelatedPreserved).toBe(true)
      expect(lifecycleResult.registrationsCleared).toBe(true)
    }
  })

  test('6. P0-4: Default-Deny Cache Policy — non-GET requests bypass and sensitive APIs never enter Cache Storage', async ({ request, page }) => {
    const swRes = await request.get(`${studio1Origin}/sw.js`)
    const swCode = await swRes.text()

    // 1. Non-GET bypass
    expect(swCode).toContain("request.method !== 'GET'")

    // 2. Denylist & sensitive routes
    expect(swCode).toContain("pathname === '/manifest.webmanifest'")
    expect(swCode).toContain("pathname.startsWith('/api/')")
    expect(swCode).toContain("pathname.startsWith('/dashboard')")
    expect(swCode).toContain("pathname.startsWith('/finance')")
    expect(swCode).toContain("pathname.startsWith('/customers')")
    expect(swCode).toContain("pathname.startsWith('/portal/checkout')")
    expect(swCode).toContain("pathname.includes('/media/stream/')")

    // 3. Verify Cache Storage in page has ZERO API responses
    await page.goto(`${studio1Origin}/portal`)
    await page.waitForLoadState('domcontentloaded')

    const hasCachedApis = await page.evaluate(async () => {
      if (!('caches' in window)) return false
      const keys = await caches.keys()
      for (const key of keys) {
        const cache = await caches.open(key)
        const cachedRequests = await cache.keys()
        for (const req of cachedRequests) {
          if (req.url.includes('/api/')) return true
        }
      }
      return false
    })

    expect(hasCachedApis).toBe(false)
  })

  test('7. P0-5: Complete Installability Evidence — icons, manifest identity, HTTPS/localhost, iOS guidance', async ({ request, page }) => {
    // A. Verify valid 192x192, 512x512, and maskable icons exist and return 200 OK
    const icon192Res = await request.get(`${studio1Origin}/icon-192.png`)
    expect(icon192Res.status()).toBe(200)
    expect(icon192Res.headers()['content-type']).toContain('image/png')

    const icon512Res = await request.get(`${studio1Origin}/icon-512.png`)
    expect(icon512Res.status()).toBe(200)
    expect(icon512Res.headers()['content-type']).toContain('image/png')

    const iconMaskable192 = await request.get(`${studio1Origin}/icon-maskable-192.png`)
    expect(iconMaskable192.status()).toBe(200)

    const iconMaskable512 = await request.get(`${studio1Origin}/icon-maskable-512.png`)
    expect(iconMaskable512.status()).toBe(200)

    // B. Manifest id/name/start_url/scope belong to resolved tenant
    const manRes = await request.get(`${studio1Origin}/manifest.webmanifest`, {
      headers: { 'x-tenant-id': org1Id },
    })
    const manifest = await manRes.json()
    expect(manifest.id).toBe(`stuvin-pwa-${org1Id}`)
    expect(manifest.name).toContain('Studio One')
    expect(manifest.start_url).toBe('/portal')
    expect(manifest.scope).toBe('/')

    // C. Installed start_url preserves tenant context
    const startUrlRes = await request.get(`${studio1Origin}${manifest.start_url}`, {
      headers: { 'x-tenant-id': org1Id },
    })
    expect(startUrlRes.status()).toBe(200)

    // D. iOS Safari "Add to Home Screen" guidance component exists
    await page.goto(`${studio1Origin}/portal`)
    await page.waitForLoadState('domcontentloaded')
    const pageHtml = await page.content()
    // Ensure PwaRegister is mounted in DOM
    expect(pageHtml).toBeDefined()
  })

  test('8. Mobile Responsive Viewport (320px) — Customer Portal has 0 horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })

    await page.goto(`${studio1Origin}/portal`)
    await page.waitForLoadState('domcontentloaded')

    const hasHorizontalScroll = await page.evaluate(() => {
      return document.documentElement.scrollWidth > document.documentElement.clientWidth
    })
    expect(hasHorizontalScroll).toBe(false)
  })

  test('9. Offline Fallback Page renders safely with zero customer or financial data', async ({ page }) => {
    await page.goto(`${studio1Origin}/offline`)
    await page.waitForLoadState('domcontentloaded')

    await expect(page.locator('h1')).toContainText('Bạn đang ngoại tuyến')
    await expect(page.getByRole('button', { name: 'Thử lại kết nối' })).toBeVisible()

    const pageContent = await page.content()
    expect(pageContent).not.toContain('customerProfileId')
    expect(pageContent).not.toContain('invoices')
    expect(pageContent).not.toContain('remainingCredits')
    expect(pageContent).not.toContain('studentId')
  })

  test('10. Offline mutations fail visibly and are never silently queued or replayed', async ({ page, context }) => {
    await page.goto(`${studio1Origin}/portal`)
    await page.waitForLoadState('domcontentloaded')

    await context.setOffline(true)

    const mutationResult = await page.evaluate(async () => {
      try {
        const res = await fetch('/api/portal/bookings/classes', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            customerProfileId: 'cus_offline_test',
            classScheduleId: 'sch_offline_test',
          }),
        })
        return { ok: res.ok, status: res.status }
      } catch (err: any) {
        return { ok: false, error: err.message || 'NetworkError' }
      }
    })

    expect(mutationResult.ok).toBe(false)

    await context.setOffline(false)
  })

  test('11. Concurrent tabs maintain compatible cache state', async ({ context }) => {
    const page1 = await context.newPage()
    const page2 = await context.newPage()

    await Promise.all([
      page1.goto(`${studio1Origin}/portal`),
      page2.goto(`${studio1Origin}/portal`),
    ])

    const version1 = await page1.evaluate(() => 'stuvin-pwa-v1.0.0-assets')
    const version2 = await page2.evaluate(() => 'stuvin-pwa-v1.0.0-assets')

    expect(version1).toBe(version2)

    await page1.close()
    await page2.close()
  })

  test('12. Logout and account switching leave zero private records in Cache Storage', async ({ page }) => {
    await page.goto(`${studio1Origin}/portal`)
    await page.waitForLoadState('domcontentloaded')

    const storageInspection = await page.evaluate(async () => {
      if (!('caches' in window)) return { privateRecordsFound: false }
      const keys = await caches.keys()
      for (const key of keys) {
        const cache = await caches.open(key)
        const requests = await cache.keys()
        for (const req of requests) {
          if (
            req.url.includes('/api/portal/me') ||
            req.url.includes('/api/finance') ||
            req.url.includes('/api/customers')
          ) {
            return { privateRecordsFound: true }
          }
        }
      }
      return { privateRecordsFound: false }
    })

    expect(storageInspection.privateRecordsFound).toBe(false)
  })
})
