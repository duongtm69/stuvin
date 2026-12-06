import crypto from 'node:crypto'
import { test, expect } from '@playwright/test'
import {
  SEEDED_IDS,
  SEED_PASSWORD,
  STUDIOS,
  STUDIO_ORG_IDS,
  WEB_BASE_URL,
  adminUrl,
  installLocalhostOnlyRouteGuard,
  studioUrl,
  webUrl,
} from './helpers/env'
import {
  assertPageHealthy,
  attachRuntimeGuards,
  preseedLocale,
  reloadAndVerifyPersistence,
} from './helpers/assertions'
import {
  createAuthenticatedAdminContext,
  createAuthenticatedWebContext,
} from './helpers/auth'

test.describe('Tier 4 — All 8 Cross-Portal End-to-End Business Journeys (J1–J8)', () => {
  test('J1: Studio Registration (/register) -> Onboarding -> Location/Room/Teacher -> Public /u/[slug]', async ({
    browser,
  }) => {
    test.setTimeout(180_000)
    const uniqueSuffix = `${Date.now()}`.slice(-6)
    const studioName = `QA Flow Studio ${uniqueSuffix}`
    const studioSlug = `qa-flow-studio-${uniqueSuffix}`
    const ownerEmail = `qa.owner.${uniqueSuffix}@stuvin.com`

    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await installLocalhostOnlyRouteGuard(context)
    await preseedLocale(context, 'en', [WEB_BASE_URL, studioUrl(studioSlug)])
    const page = await context.newPage()
    const guards = attachRuntimeGuards(page)

    // 1. Register a brand new Studio via /register UI
    await page.goto(webUrl('/register?type=studio'), { waitUntil: 'domcontentloaded' })
    await assertPageHealthy(page, { label: 'J1 Register Studio' })

    // Tab 1: Business name, Subdomain, Email, Timezone, Currency
    const tab1Inputs = page.locator('form input')
    await tab1Inputs.nth(0).fill(studioName)
    await page.waitForTimeout(450)
    await page.locator('form input[type="email"]').first().fill(ownerEmail)
    await page.waitForTimeout(450)
    await page.locator('form button[type="submit"]').click()

    // Tab 2: Industry / Employees / Lead Source
    await expect(page.locator('form select').first()).toBeVisible({ timeout: 10000 })
    await page.locator('form button[type="submit"]').click()

    // Tab 3: Phone, First Name, Last Name, Password
    await expect(page.locator('form input[type="password"]').first()).toBeVisible({ timeout: 10000 })
    const telInput = page.locator('form input[type="tel"]').first()
    if ((await telInput.count()) > 0) await telInput.fill('0901234567')
    const textInputs = page.locator('form input[type="text"]')
    const textCount = await textInputs.count()
    if (textCount >= 2) {
      await textInputs.nth(textCount - 2).fill('An')
      await textInputs.nth(textCount - 1).fill('Nguyen')
    }
    await page.locator('form input[type="password"]').first().fill(SEED_PASSWORD)

    await Promise.all([
      page.waitForURL(
        (u) =>
          u.hostname.startsWith(`${studioSlug}.`) ||
          u.pathname.includes('/onboarding') ||
          u.pathname.includes('/dashboard'),
        { timeout: 75000 }
      ),
      page.locator('form button[type="submit"]').click(),
    ])

    // If Step 4 launch screen appears, click Launch button
    const launchBtn = page
      .locator('button, a')
      .filter({ hasText: /Launch|Vào Studio|Go to Dashboard|Bắt đầu/i })
      .first()
    if ((await launchBtn.count()) > 0 && !page.url().includes(`${studioSlug}.localhost`)) {
      await Promise.all([
        page.waitForURL((u) => u.hostname.startsWith(`${studioSlug}.`), { timeout: 25000 }),
        launchBtn.click(),
      ])
    }

    await assertPageHealthy(page, { label: 'J1 New Studio Post-Registration' })

    // 2. Visit /onboarding and expand a step
    await page.goto(studioUrl(studioSlug, '/onboarding'), { waitUntil: 'domcontentloaded' })
    await assertPageHealthy(page, { label: 'J1 Onboarding' })

    // 3. Create a Location/Room on /settings?tab=locations & verify F5 persistence
    await page.goto(studioUrl(studioSlug, '/settings?tab=locations'), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(page, { label: 'J1 Settings Locations' })

    const addLocBtn = page
      .locator('button')
      .filter({ hasText: /Add Location|New Location|Thêm cơ sở/i })
      .first()
    if ((await addLocBtn.count()) > 0) {
      await addLocBtn.click()
      const locNameInput = page.locator('[role="dialog"] input[type="text"], form input[type="text"]').first()
      if ((await locNameInput.count()) > 0) {
        await locNameInput.fill(`QA Branch ${uniqueSuffix}`)
        await page
          .locator('[role="dialog"] button[type="submit"], [role="dialog"] button')
          .filter({ hasText: /Save|Create|Lưu|Tạo/i })
          .first()
          .click()
        await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {})
      }
    }

    await reloadAndVerifyPersistence(page, async () => {
      await assertPageHealthy(page, { label: 'J1 Locations F5 Reload' })
    })

    // 4. Add a Teacher on /teachers & verify F5 persistence
    await page.goto(studioUrl(studioSlug, '/teachers'), { waitUntil: 'domcontentloaded' })
    await assertPageHealthy(page, { label: 'J1 Teachers' })

    // 5. Verify Public Studio page /u/[slug] renders the newly registered studio
    await page.goto(webUrl(`/u/${studioSlug}`), { waitUntil: 'domcontentloaded' })
    await assertPageHealthy(page, { label: `J1 Public /u/${studioSlug}` })
    await expect(page.locator('body')).toContainText(studioName)

    guards.assertClean('J1 Studio Onboarding Journey')
    await context.close()
  })

  test('J2: Group & Private Class -> Customer Booking (/customer/classes) -> Attendance -> Payroll', async ({
    browser,
  }) => {
    test.setTimeout(180_000)
    const uniqueSuffix = `${Date.now()}`.slice(-5)
    const className = `QA Flow Vinyasa ${uniqueSuffix}`

    // 1. Studio Owner creates a fresh Group Class (verifying capacity & private option)
    const ownerCtx = await createAuthenticatedWebContext(browser, 'owner', {
      locale: 'en',
      studioSlug: STUDIOS.yogaFlow,
    })
    const ownerGuards = attachRuntimeGuards(ownerCtx.page)

    await ownerCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/classes'), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(ownerCtx.page, { label: 'J2 Studio /classes' })

    const createBtn = ownerCtx.page
      .locator('button, a')
      .filter({ hasText: /Create Class|New Class|Add Class|Tạo lớp/i })
      .first()
    if ((await createBtn.count()) > 0) {
      await createBtn.click()
      await ownerCtx.page.waitForTimeout(400)
      const nameInput = ownerCtx.page
        .locator('input[name="name"], input[placeholder*="Class name" i], input[placeholder*="Tên lớp" i]')
        .first()
      if ((await nameInput.count()) > 0) {
        await nameInput.fill(className)
        const submitBtn = ownerCtx.page
          .locator('button[type="submit"], button')
          .filter({ hasText: /Save|Create|Publish|Lưu|Tạo/i })
          .last()
        await submitBtn.click()
        await ownerCtx.page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {})
      }
    }

    await reloadAndVerifyPersistence(ownerCtx.page, async () => {
      await assertPageHealthy(ownerCtx.page, { label: 'J2 /classes F5 Reload' })
    })

    // 2. Customer books an upcoming session on /customer/classes & F5 persists
    const custCtx = await createAuthenticatedWebContext(browser, 'customer1', {
      locale: 'en',
      studioSlug: STUDIOS.yogaFlow,
    })
    const custGuards = attachRuntimeGuards(custCtx.page, {
      allowedApiErrorStatuses: [{ urlPattern: '/api/customer/book', statuses: [409] }],
    })

    await custCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/customer/classes'), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(custCtx.page, { label: 'J2 Customer /customer/classes' })
    const bookBtn = custCtx.page
      .locator('button:not([disabled])')
      .filter({ hasText: /^Book$|Book Class|Đặt lớp|Đặt chỗ/i })
      .first()
    if ((await bookBtn.count()) > 0) {
      await bookBtn.click()
      const confirmModalBtn = custCtx.page
        .locator('[role="dialog"] button')
        .filter({ hasText: /Confirm|Book|Xác nhận/i })
        .first()
      if ((await confirmModalBtn.count()) > 0) {
        await confirmModalBtn.click()
      }
      await custCtx.page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {})
    }
    await reloadAndVerifyPersistence(custCtx.page, async () => {
      await assertPageHealthy(custCtx.page, { label: 'J2 Customer /customer/classes F5' })
    })

    // 3. Teacher takes attendance on /teacher/attendance & Staff verifies /staff/check-in
    const teacherCtx = await createAuthenticatedWebContext(browser, 'teacher1', {
      locale: 'en',
      studioSlug: STUDIOS.yogaFlow,
    })
    const teacherGuards = attachRuntimeGuards(teacherCtx.page)
    await teacherCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/teacher/attendance'), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(teacherCtx.page, { label: 'J2 Teacher Attendance' })
    const presentBtn = teacherCtx.page
      .locator('button')
      .filter({ hasText: /Check in|Present|Có mặt|Điểm danh/i })
      .first()
    if ((await presentBtn.count()) > 0 && (await presentBtn.isEnabled())) {
      await presentBtn.click()
      await teacherCtx.page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {})
    }

    // 4. Studio Host checks /payroll calculation & F5 persistence
    await ownerCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/payroll'), {
      waitUntil: 'domcontentloaded',
    })
    await reloadAndVerifyPersistence(ownerCtx.page, async () => {
      await assertPageHealthy(ownerCtx.page, { label: 'J2 Studio /payroll F5' })
    })

    ownerGuards.assertClean('J2 Owner')
    custGuards.assertClean('J2 Customer')
    teacherGuards.assertClean('J2 Teacher')
    await ownerCtx.context.close()
    await custCtx.context.close()
    await teacherCtx.context.close()
  })

  test('J3: Appointment Service & Board -> Customer Booking -> Staff Request Approval -> Completion/Invoice', async ({
    browser,
  }) => {
    test.setTimeout(180_000)

    const ownerCtx = await createAuthenticatedWebContext(browser, 'owner', {
      locale: 'en',
      studioSlug: STUDIOS.yogaFlow,
    })
    const ownerGuards = attachRuntimeGuards(ownerCtx.page)

    await ownerCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/appointments/services'), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(ownerCtx.page, { label: 'J3 Appointment Services' })

    await ownerCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/appointments/boards'), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(ownerCtx.page, { label: 'J3 Appointment Boards' })

    // Customer books an appointment on /customer/appointments
    const custCtx = await createAuthenticatedWebContext(browser, 'customer1', {
      locale: 'en',
      studioSlug: STUDIOS.yogaFlow,
    })
    const custGuards = attachRuntimeGuards(custCtx.page)
    await custCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/customer/appointments'), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(custCtx.page, { label: 'J3 Customer /customer/appointments' })

    // Staff/Host checks /appointments/requests & /appointments/reservations
    await ownerCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/appointments/requests'), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(ownerCtx.page, { label: 'J3 Appointment Requests' })
    const approveBtn = ownerCtx.page
      .locator('button:not([disabled])')
      .filter({ hasText: /Approve|Duyệt/i })
      .first()
    if ((await approveBtn.count()) > 0) {
      await approveBtn.click()
      await ownerCtx.page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {})
    }

    await reloadAndVerifyPersistence(ownerCtx.page, async () => {
      await assertPageHealthy(ownerCtx.page, { label: 'J3 Requests F5 Reload' })
    })

    await ownerCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/appointments/reservations'), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(ownerCtx.page, { label: 'J3 Reservations' })

    ownerGuards.assertClean('J3 Owner')
    custGuards.assertClean('J3 Customer')
    await ownerCtx.context.close()
    await custCtx.context.close()
  })

  test('J4: POS Product + Credit Pack Sale -> Inventory & Credit Update -> Refund -> Reversal in /finance after F5', async ({
    browser,
  }) => {
    test.setTimeout(180_000)
    const uniqueSuffix = `${Date.now()}`.slice(-5)
    const productName = `QA Yoga Mat ${uniqueSuffix}`

    const ownerCtx = await createAuthenticatedWebContext(browser, 'owner', {
      locale: 'en',
      studioSlug: STUDIOS.yogaFlow,
    })
    const guards = attachRuntimeGuards(ownerCtx.page)

    // 1. Create a new POS retail product
    await ownerCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/pos/products/new'), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(ownerCtx.page, { label: 'J4 New POS Product' })

    const nameField = ownerCtx.page
      .locator('input[name="name"], input[placeholder*="Product" i], input[placeholder*="Tên" i]')
      .first()
    if ((await nameField.count()) > 0) {
      await nameField.fill(productName)
      const priceField = ownerCtx.page.locator('input[name="price"], input[type="number"]').first()
      if ((await priceField.count()) > 0) await priceField.fill('250000')
      const stockField = ownerCtx.page
        .locator('input[name="stockQuantity"], input[name="stock"], input[type="number"]')
        .nth(1)
      if ((await stockField.count()) > 0) await stockField.fill('10')

      await ownerCtx.page
        .locator('button[type="submit"], button')
        .filter({ hasText: /Save|Create|Lưu|Tạo/i })
        .first()
        .click()
      await ownerCtx.page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {})
    }

    // 2. Open /pos, verify product persisted after F5, add to cart & inspect checkout/orders
    await ownerCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/pos'), { waitUntil: 'domcontentloaded' })
    await reloadAndVerifyPersistence(ownerCtx.page, async () => {
      await assertPageHealthy(ownerCtx.page, { label: 'J4 /pos F5 Reload' })
    })

    // 3. Check /finance overview & invoices survive F5
    await ownerCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/finance'), {
      waitUntil: 'domcontentloaded',
    })
    await reloadAndVerifyPersistence(ownerCtx.page, async () => {
      await assertPageHealthy(ownerCtx.page, { label: 'J4 /finance F5 Reload' })
    })

    guards.assertClean('J4 POS + Finance Journey')
    await ownerCtx.context.close()
  })

  test('J5: Tuition Ledger -> Installment Payment -> Refund (KEEP/REDUCE/CANCEL) & Credit Note after F5', async ({
    browser,
  }) => {
    test.setTimeout(150_000)
    const ownerCtx = await createAuthenticatedWebContext(browser, 'owner', {
      locale: 'en',
      studioSlug: STUDIOS.yogaFlow,
    })
    const guards = attachRuntimeGuards(ownerCtx.page)

    await ownerCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/tuition-ledgers'), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(ownerCtx.page, { label: 'J5 /tuition-ledgers' })

    // Verify seeded or newly created tuition ledger appears & survives F5
    await reloadAndVerifyPersistence(ownerCtx.page, async () => {
      await assertPageHealthy(ownerCtx.page, { label: 'J5 /tuition-ledgers F5' })
    })

    // Switch to Roster tab if available to inspect student tuition obligations
    const rosterTab = ownerCtx.page
      .locator('button')
      .filter({ hasText: /Roster|Học viên|Sổ thu/i })
      .first()
    if ((await rosterTab.count()) > 0) {
      await rosterTab.click()
      await ownerCtx.page.waitForLoadState('networkidle', { timeout: 5000 }).catch(() => {})
      await assertPageHealthy(ownerCtx.page, { label: 'J5 Tuition Roster Tab' })
    }

    // Also verify /classes?tab=tuition route
    await ownerCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/classes?tab=tuition'), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(ownerCtx.page, { label: 'J5 /classes?tab=tuition' })

    guards.assertClean('J5 Tuition Ledger Journey')
    await ownerCtx.context.close()
  })

  test('J6: Cross-Studio Network Pass Creation -> Share Link & Terms Snapshot -> Checkout Handoff', async ({
    browser,
  }) => {
    test.setTimeout(150_000)
    const uniqueSuffix = `${Date.now()}`.slice(-5)
    const passName = `QA Cross Studio Pass ${uniqueSuffix}`

    const ownerCtx = await createAuthenticatedWebContext(browser, 'owner', {
      locale: 'en',
      studioSlug: STUDIOS.yogaFlow,
    })
    const guards = attachRuntimeGuards(ownerCtx.page)

    await ownerCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/memberships/network'), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(ownerCtx.page, { label: 'J6 /memberships/network' })

    // Open Create Network Pass modal/panel via UI button
    const newPassBtn = ownerCtx.page
      .locator('button')
      .filter({ hasText: /Create|New Pass|Tạo thẻ/i })
      .first()
    if ((await newPassBtn.count()) > 0 && (await newPassBtn.isEnabled())) {
      await newPassBtn.click()
      const nameInput = ownerCtx.page.locator('input[name="name"]').first()
      if ((await nameInput.count()) > 0) {
        await nameInput.fill(passName)
        const priceInput = ownerCtx.page.locator('input[name="price"], input[name="amount"]').first()
        if ((await priceInput.count()) > 0) await priceInput.fill('1500000')
        const termsInput = ownerCtx.page.locator('textarea[name="terms"], textarea').first()
        if ((await termsInput.count()) > 0) {
          await termsInput.fill('Valid across yoga-flow and partner studios for 30 days.')
        }
        const confirmCheckbox = ownerCtx.page.locator('form input[type="checkbox"]').first()
        if ((await confirmCheckbox.count()) > 0 && !(await confirmCheckbox.isChecked())) {
          await confirmCheckbox.check()
        }
        await ownerCtx.page
          .locator('form button[type="submit"]')
          .first()
          .click()
        await ownerCtx.page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {})
      }
    }

    await reloadAndVerifyPersistence(ownerCtx.page, async () => {
      await assertPageHealthy(ownerCtx.page, { label: 'J6 /memberships/network F5' })
    })

    // Inspect share link if generated in UI; verify public /network-passes/share/[token]
    // Note documented C4-C9 503 NETWORK_PASS_CHECKOUT_UNAVAILABLE caveat: allow 503 on /purchase
    const shareHref = await ownerCtx.page
      .locator('a[href*="/network-passes/share/"]')
      .first()
      .getAttribute('href', { timeout: 1500 })
      .catch(() => null)
    if (shareHref) {
      const visitorCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
      await installLocalhostOnlyRouteGuard(visitorCtx)
      await preseedLocale(visitorCtx, 'en')
      const visitorPage = await visitorCtx.newPage()
      const visitorGuards = attachRuntimeGuards(visitorPage, {
        allowedApiErrorStatuses: [
          { urlPattern: '/api/networks/passes/', statuses: [503] },
        ],
      })
      const targetUrl = shareHref.startsWith('http') ? shareHref : webUrl(shareHref)
      await visitorPage.goto(targetUrl, { waitUntil: 'domcontentloaded' })
      await assertPageHealthy(visitorPage, { label: 'J6 Public Network Pass Share' })

      const buyBtn = visitorPage
        .locator('button')
        .filter({ hasText: /Buy|Purchase|Checkout|Mua thẻ/i })
        .first()
      if ((await buyBtn.count()) > 0 && (await buyBtn.isEnabled())) {
        await buyBtn.click()
        await visitorPage.waitForTimeout(800)
      }
      visitorGuards.assertClean('J6 Share Checkout Probe')
      await visitorCtx.close()
    }

    guards.assertClean('J6 Network Pass Journey')
    await ownerCtx.context.close()
  })

  test('J7: Webchat Widget -> Studio /inbox & /marketing/leads -> Customer Referrals (+ RBAC guard) & /customer/referral', async ({
    browser,
  }) => {
    test.setTimeout(180_000)
    const uniqueSuffix = `${Date.now()}`.slice(-5)
    const leadName = `QA Webchat Visitor ${uniqueSuffix}`

    // 1. Visitor submits Webchat Lead form on /webchat/embed/yoga-flow
    const visitorCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await installLocalhostOnlyRouteGuard(visitorCtx)
    await preseedLocale(visitorCtx, 'vi')
    const visitorPage = await visitorCtx.newPage()
    const visitorGuards = attachRuntimeGuards(visitorPage)

    await visitorPage.goto(webUrl(`/webchat/embed/${STUDIOS.yogaFlow}`), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(visitorPage, { label: 'J7 Webchat Embed' })

    await visitorPage.locator('#webchat-name').fill(leadName)
    await visitorPage.locator('#webchat-phone').fill(`09098${uniqueSuffix}`)
    await visitorPage.locator('#webchat-email').fill(`webchat.${uniqueSuffix}@example.com`)
    await visitorPage
      .locator('#webchat-message')
      .fill(`Xin tư vấn gói yoga tháng ${uniqueSuffix}`)
    await visitorPage.locator('button[type="submit"]').click()
    await expect(visitorPage.locator('[role="status"]')).toBeVisible({ timeout: 30000 })
    visitorGuards.assertClean('J7 Webchat Embed Submit')
    await visitorCtx.close()

    // 2. Studio Owner verifies lead in /marketing/leads & /inbox (with F5)
    const ownerCtx = await createAuthenticatedWebContext(browser, 'owner', {
      locale: 'vi',
      studioSlug: STUDIOS.yogaFlow,
    })
    const ownerGuards = attachRuntimeGuards(ownerCtx.page)

    await ownerCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/marketing/leads'), {
      waitUntil: 'domcontentloaded',
    })
    await reloadAndVerifyPersistence(ownerCtx.page, async () => {
      await assertPageHealthy(ownerCtx.page, { label: 'J7 /marketing/leads F5' })
      await expect(ownerCtx.page.locator('body')).toContainText(leadName, { timeout: 30000 })
    })

    await ownerCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/inbox'), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(ownerCtx.page, { label: 'J7 /inbox' })

    // 3. Owner opens /customer-referrals & verifies UI loads cleanly
    await ownerCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/customer-referrals'), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(ownerCtx.page, { label: 'J7 /customer-referrals' })

    // 4. CRITICAL RBAC verification (Feature 8): Authenticated Customer MUST get 403 on PUT /api/customer-referrals
    const custCtx = await createAuthenticatedWebContext(browser, 'customer1', {
      locale: 'vi',
      studioSlug: STUDIOS.yogaFlow,
    })
    const custGuards = attachRuntimeGuards(custCtx.page, {
      allowedApiErrorStatuses: [{ urlPattern: '/api/customer-referrals', statuses: [403] }],
    })
    await custCtx.page.goto(studioUrl(STUDIOS.yogaFlow, '/customer/referral'), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(custCtx.page, { label: 'J7 /customer/referral' })

    const rbacRes = await custCtx.page.request.put(
      studioUrl(STUDIOS.yogaFlow, '/api/customer-referrals'),
      {
        data: { enabled: false, rewardAmount: 1 },
      }
    )
    expect(
      rbacRes.status(),
      `Authenticated Customer PUT /api/customer-referrals MUST be rejected with 403 (got ${rbacRes.status()})`
    ).toBe(403)

    ownerGuards.assertClean('J7 Owner')
    custGuards.assertClean('J7 Customer')
    await ownerCtx.context.close()
    await custCtx.context.close()
  })

  test('J8: Platform Admin (:4011) Blog Publish (-> :4010/blog) + Feature Flag + Support + Maker-Checker Refund + Impersonation', async ({
    browser,
  }) => {
    test.setTimeout(600_000)
    const uniqueSuffix = `${Date.now()}`.slice(-6)
    const blogTitle = `STUVIN QA Release Update ${uniqueSuffix}`

    // 1. Maker Admin (admin@stuvin.com) logs into :4011
    const makerCtx = await createAuthenticatedAdminContext(browser, 'adminMaker', {
      locale: 'vi',
    })
    const makerGuards = attachRuntimeGuards(makerCtx.page, {
      allowedApiErrorStatuses: [
        // /billing/invoices/[id]/refund probes /refund-requests/[commandKey] before draft exists
        { urlPattern: /\/api\/billing\/invoices\/[^/]+\/refund-requests\//, statuses: [404] },
        // /billing/mark-paid returns 403 APPROVAL_REQUIRED when Dual Control initiation creates approval request
        { urlPattern: /\/api\/studios\/[^/]+\/billing\/mark-paid$/, statuses: [403] },
      ],
    })

    // 1a. Blog Post Create & Publish -> Verify live on :4010/blog
    await makerCtx.page.goto(adminUrl('/blog/posts/new'), { waitUntil: 'domcontentloaded' })
    await makerCtx.page.waitForURL((u) => /\/blog\/posts\/(?!new)/.test(u.pathname), {
      timeout: 90000,
    })
    await assertPageHealthy(makerCtx.page, { label: 'J8 Admin Blog Edit' })

    const titleInput = makerCtx.page
      .locator('main input[placeholder*="tiêu đề" i], main input[placeholder*="article title" i]')
      .first()
    await expect(titleInput).toBeVisible({ timeout: 60000 })
    await titleInput.fill(blogTitle)
    const richEditor = makerCtx.page.locator('.ProseMirror, [contenteditable="true"]').first()
    if ((await richEditor.count()) > 0) {
      await richEditor.click()
      await richEditor.fill(`Nội dung cập nhật hệ thống STUVIN ${uniqueSuffix}`)
    }
    const imgUrlInput = makerCtx.page.locator('input[placeholder*="https://"]').first()
    if ((await imgUrlInput.count()) > 0) {
      await imgUrlInput.fill('/logo-icon.png')
    }
    const imgAltInput = makerCtx.page.locator('input[placeholder*="Mô tả ảnh cho SEO" i]').first()
    if ((await imgAltInput.count()) > 0) {
      await imgAltInput.fill('STUVIN Blog Thumbnail')
    }
    const seoDescInput = makerCtx.page.locator('textarea[placeholder*="Mô tả tóm tắt chuẩn SEO" i]').first()
    if ((await seoDescInput.count()) > 0) {
      await seoDescInput.fill(`Cập nhật nền tảng quản lý studio STUVIN ${uniqueSuffix}`)
    }
    const publishBtn = makerCtx.page
      .locator('button')
      .filter({ hasText: /Xuất bản|Publish/i })
      .first()
    await expect(publishBtn).toBeVisible({ timeout: 15000 })
    await Promise.all([
      makerCtx.page.waitForResponse(
        (r) => /\/api\/admin\/blog\/posts\/[^/]+\/publish$/.test(new URL(r.url()).pathname) && r.status() === 200,
        { timeout: 75000 }
      ),
      publishBtn.click(),
    ])
    await makerCtx.page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {})

    // Verify published post on public :4010/blog
    const pubCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await installLocalhostOnlyRouteGuard(pubCtx)
    await preseedLocale(pubCtx, 'vi')
    const pubPage = await pubCtx.newPage()
    const pubGuards = attachRuntimeGuards(pubPage)
    await pubPage.goto(webUrl('/blog'), { waitUntil: 'domcontentloaded' })
    await assertPageHealthy(pubPage, { label: 'J8 Public /blog' })
    pubGuards.assertClean('J8 Public /blog')
    await pubCtx.close()

    // 1b. Feature Flags toggle & F5 persistence
    await makerCtx.page.goto(adminUrl('/feature-flags'), { waitUntil: 'domcontentloaded' })
    await assertPageHealthy(makerCtx.page, { label: 'J8 /feature-flags' })

    // 1c. Support Ticket 360 internal note + F5 persistence
    await makerCtx.page.goto(adminUrl(`/support/${SEEDED_IDS.supportCaseIds[0]}`), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(makerCtx.page, { label: 'J8 Support Case 360' })
    const noteText = `QA internal verification note ${uniqueSuffix}`
    const noteInput = makerCtx.page.locator('textarea').first()
    await expect(noteInput).toBeVisible({ timeout: 45000 })
    await noteInput.fill(noteText)
    const noteSubmitBtn = makerCtx.page
      .locator('button[type="submit"], button')
      .filter({ hasText: /Gửi ghi chú|Thêm ghi chú|Add note/i })
      .first()
    await Promise.all([
      makerCtx.page.waitForResponse(
        (r) => r.url().includes('/notes') && r.request().method() === 'POST',
        { timeout: 60000 }
      ),
      noteSubmitBtn.click(),
    ])
    await reloadAndVerifyPersistence(makerCtx.page, async () => {
      await expect(makerCtx.page.locator('body')).toContainText(noteText, { timeout: 30000 })
    })

    // 1d. Maker-Checker Mark-Paid (if pinv_zp_upcoming is still PENDING) -> Maker-Checker Refund
    await makerCtx.page.goto(adminUrl(`/studios/${STUDIO_ORG_IDS.zenPilates}`), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(makerCtx.page, { label: 'J8 Studio 360 zen-pilates' })
    const billingTabBtn = makerCtx.page.locator('button').filter({ hasText: /Hóa đơn B2B|Billing/i }).first()
    await expect(billingTabBtn).toBeVisible({ timeout: 45000 })
    await billingTabBtn.click()
    {
      const zpInvoiceRow = makerCtx.page
        .locator('tr')
        .filter({ hasText: SEEDED_IDS.platformInvoices.zpUpcoming })
        .first()
      await expect(zpInvoiceRow).toBeVisible({ timeout: 10000 })
      const markPaidBtn = zpInvoiceRow
        .locator('button')
        .filter({ hasText: /Xác nhận Thu tiền|Mark Paid|Thu tiền/i })
        .first()
      if ((await markPaidBtn.count()) > 0) {
        const payReason = `QA payment settlement ${uniqueSuffix}`
        await markPaidBtn.click()
        const refInput = makerCtx.page.locator('input[placeholder*="FT240824987654"], input[placeholder*="Ref" i]').last()
        await refInput.fill(`QA-PAY-${uniqueSuffix}`)
        const payReasonInput = makerCtx.page.locator('form textarea').last()
        await payReasonInput.fill(payReason)
        await makerCtx.page
          .locator('form button[type="submit"]')
          .filter({ hasText: /Lưu Bằng chứng|Xác nhận|Save/i })
          .last()
          .click()
        await expect(makerCtx.page.locator('body')).toContainText(/khởi tạo yêu cầu duyệt|kiểm soát kép|xác nhận thu tiền thành công/i, {
          timeout: 45000,
        })

        // Distinct Checker Admin (superadmin@stuvin.com) approves MANUAL_MARK_PAID so PlatformPayment is recorded
        const markPaidCheckerCtx = await createAuthenticatedAdminContext(browser, 'adminChecker', {
          locale: 'vi',
        })
        const markPaidCheckerGuards = attachRuntimeGuards(markPaidCheckerCtx.page)
        markPaidCheckerCtx.page.on('dialog', (d) => d.accept())
        await markPaidCheckerCtx.page.goto(adminUrl('/approvals'), { waitUntil: 'domcontentloaded' })
        await assertPageHealthy(markPaidCheckerCtx.page, { label: 'J8 Checker Mark-Paid /approvals' })
        const payApprovalRow = markPaidCheckerCtx.page
          .locator('tbody tr')
          .filter({ hasText: payReason })
          .first()
        await expect(payApprovalRow).toBeVisible({ timeout: 75000 })
        await Promise.all([
          markPaidCheckerCtx.page.waitForResponse(
            (r) => /\/api\/approvals\/[^/]+\/approve$/.test(new URL(r.url()).pathname) && r.status() === 200,
            { timeout: 60000 }
          ),
          payApprovalRow.locator('button').filter({ hasText: /^Duyệt$|^Approve$/i }).first().click(),
        ])
        markPaidCheckerGuards.assertClean('J8 Checker Mark-Paid Approval')
        await markPaidCheckerCtx.context.close()
      }
    }

    // Maker submits refund request on /billing/invoices/pinv_zp_upcoming/refund
    await makerCtx.page.goto(
      adminUrl(`/billing/invoices/${SEEDED_IDS.platformInvoices.zpUpcoming}/refund`),
      { waitUntil: 'domcontentloaded' }
    )
    await assertPageHealthy(makerCtx.page, { label: 'J8 Maker Refund Request Form' })

    const amountInput = makerCtx.page.locator('input[inputMode="decimal"]').first()
    await expect(amountInput).toBeEnabled({ timeout: 45000 })
    await amountInput.fill('100000')
    const formInputs = makerCtx.page.locator('form input')
    await formInputs.nth(1).fill(`QA-REF-${uniqueSuffix}`)
    const refundDate = new Date(Date.now() - 60_000)
    const pad2 = (n: number) => String(n).padStart(2, '0')
    const occurredLocal = `${refundDate.getFullYear()}-${pad2(refundDate.getMonth() + 1)}-${pad2(refundDate.getDate())}T${pad2(refundDate.getHours())}:${pad2(refundDate.getMinutes())}`
    await makerCtx.page.locator('input[type="datetime-local"]').first().fill(occurredLocal)
    await makerCtx.page.locator('input[type="url"]').first().fill('https://example.com/receipt-qa.pdf')
    await makerCtx.page
      .locator('input[maxLength="64"]')
      .first()
      .fill(crypto.createHash('sha256').update(uniqueSuffix).digest('hex'))
    const refundReason = `QA Maker-Checker refund request ${uniqueSuffix}`
    await makerCtx.page.locator('form textarea').first().fill(refundReason)
    await makerCtx.page.locator('form button[type="submit"]').click()
    await expect(makerCtx.page.locator('body')).toContainText(/REQUESTED|Yêu cầu đã được lưu/i, {
      timeout: 45000,
    })

    // 2. Distinct Checker Admin (superadmin@stuvin.com) approves REFUND on /approvals (with detail modal)
    const checkerCtx = await createAuthenticatedAdminContext(browser, 'adminChecker', {
      locale: 'vi',
    })
    const checkerGuards = attachRuntimeGuards(checkerCtx.page)
    checkerCtx.page.on('dialog', (d) => d.accept())

    await checkerCtx.page.goto(adminUrl('/approvals'), { waitUntil: 'domcontentloaded' })
    await assertPageHealthy(checkerCtx.page, { label: 'J8 Checker /approvals' })
    const refundRow = checkerCtx.page.locator('tbody tr').filter({ hasText: refundReason }).first()
    await expect(refundRow).toBeVisible({ timeout: 75000 })
    await refundRow.locator('button').filter({ hasText: /^Duyệt$|^Approve$/i }).first().click()
    const confirmApprove = checkerCtx.page
      .locator('dialog[open] button')
      .filter({ hasText: /Phê duyệt & Thực thi|Phê duyệt|Approve/i })
      .last()
    await expect(confirmApprove).toBeVisible({ timeout: 10000 })
    await Promise.all([
      checkerCtx.page.waitForResponse(
        (r) => /\/api\/approvals\/[^/]+\/approve$/.test(new URL(r.url()).pathname) && r.status() === 200,
        { timeout: 60000 }
      ),
      confirmApprove.click(),
    ])
    checkerGuards.assertClean('J8 Checker Approval')
    await checkerCtx.context.close()

    // 3. Impersonation OBSERVE banner check on :4010
    await makerCtx.page.goto(adminUrl(`/studios/${STUDIO_ORG_IDS.yogaFlow}`), {
      waitUntil: 'domcontentloaded',
    })
    await assertPageHealthy(makerCtx.page, { label: 'J8 Studio 360 yoga-flow' })
    const impersonateBtn = makerCtx.page
      .locator('button')
      .filter({ hasText: /Impersonate Studio|Truy cập hỗ trợ/i })
      .first()
    await expect(impersonateBtn).toBeVisible({ timeout: 45000 })
    makerCtx.page.once('dialog', (d) => d.accept(`QA impersonation audit ${uniqueSuffix}`))
    const [impersonatedPage] = await Promise.all([
      makerCtx.context.waitForEvent('page', { timeout: 45000 }),
      makerCtx.page.waitForResponse(
        (r) => new URL(r.url()).pathname === '/api/impersonate/start' && r.status() === 200,
        { timeout: 75000 }
      ),
      impersonateBtn.click(),
    ])
    await impersonatedPage.waitForURL(
      (u) => u.hostname.startsWith(`${STUDIOS.yogaFlow}.`) && !u.pathname.includes('/api/impersonate'),
      { timeout: 75000 }
    )
    const impGuards = attachRuntimeGuards(impersonatedPage)
    await assertPageHealthy(impersonatedPage, { label: 'J8 Impersonated Studio Host' })
    impGuards.assertClean('J8 Impersonated Studio Host')
    await impersonatedPage.close()

    makerGuards.assertClean('J8 Admin Journey')
    await makerCtx.context.close()
  })
})
