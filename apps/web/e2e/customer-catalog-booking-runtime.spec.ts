import { createHash } from 'node:crypto'
import { test, expect } from '@playwright/test'
import { customerFixture, isolatedCustomerFixtureEnabled } from '../tests/helpers/customer-fixture'

test.skip(!isolatedCustomerFixtureEnabled || process.env.STUVIN_TEST_SERVER_ENV !== 'production', 'Requires isolated PostgreSQL roles and a production standalone server')
test.use({ locale: 'vi-VN' })

test.describe('STUVIN Customer catalog, Feed and Public Booking on production HTTP', () => {
  const fixture = customerFixture(), secondStudio = customerFixture(), state = fixture.state, db = state.db
  const base = `http://localhost:${process.env.STUVIN_TEST_SERVER_PORT || '4127'}`
  let privateId = '', privateSession = '', freeId = '', freeSession = ''
  let pendingSetup: Promise<void> | undefined
  const email = () => state.email
  async function setup() {
    await fixture.setup()
    await secondStudio.setup()
    await db.customerProfile.update({ where: { id: secondStudio.state.customerId }, data: { userId: state.userId } })
    await db.customerPortalAccess.create({ data: { organizationId: secondStudio.state.organizationId, userId: state.userId, customerProfileId: secondStudio.state.customerId } })
    await db.enrollment.deleteMany({ where: { organizationId: secondStudio.state.organizationId } })
    await db.classSession.deleteMany({ where: { organizationId: secondStudio.state.organizationId } })
    await db.organization.update({ where: { id: state.organizationId }, data: { currency: 'AUD', timezone: 'Australia/Sydney', onboardingCompleted: true } })
    const scheduled = await db.classSchedule.update({ where: { id: state.scheduleId }, data: { enrollmentFeeAmount: 85, enrollmentFeeCurrency: 'AUD', manuallySendLocation: true } })
    const startsAt = scheduled.startAt, endsAt = scheduled.endAt
    await db.classSession.createMany({ data: Array.from({ length: 50 }, (_, index) => ({ organizationId: state.organizationId, classScheduleId: state.scheduleId, startsAt: new Date(startsAt.getTime() + (index + 1) * 86400000), endsAt: new Date(endsAt.getTime() + (index + 1) * 86400000) })) })
    privateId = (await db.classSchedule.create({ data: { organizationId: state.organizationId, name: 'STUVIN Private Class Browser', classType: 'PRIVATE_CLASS', isPrivate: true, maxCapacity: 6, startAt: startsAt, endAt: endsAt, enrollmentFeeAmount: 85, enrollmentFeeCurrency: 'AUD' } })).id
    privateSession = (await db.classSession.create({ data: { organizationId: state.organizationId, classScheduleId: privateId, startsAt, endsAt } })).id
    freeId = (await db.classSchedule.create({ data: { organizationId: state.organizationId, name: 'STUVIN Free Browser Class', isPrivate: true, classType: 'PRIVATE_CLASS', maxCapacity: 6, startAt: startsAt, endAt: endsAt, enrollmentFeeAmount: 0, enrollmentFeeCurrency: 'AUD' } })).id
    freeSession = (await db.classSession.create({ data: { organizationId: state.organizationId, classScheduleId: freeId, startsAt, endsAt } })).id
    const postId = state.postIds[0]
    if (!postId) throw new Error('Feed fixture is missing')
    const author = await db.staffProfile.findFirstOrThrow({ where: { organizationId: state.organizationId } })
    await db.communityComment.createMany({ data: Array.from({ length: 55 }, (_, index) => ({ organizationId: state.organizationId, postId, customerProfileId: state.customerId, body: `STUVIN Stored Browser Comment ${index}`, createdAt: new Date(Date.now() - (55 - index) * 1000) })) })
    const draftText = 'STUVIN UNSELECTED BROWSER DRAFT'
    await db.communityPostRevision.create({ data: { organizationId: state.organizationId, postId, revisionNumber: 2, title: draftText, body: draftText, checksum: createHash('sha256').update(draftText).digest('hex'), createdByStaffProfileId: author.id } })
  }
  test.beforeAll(() => { pendingSetup = setup(); return pendingSetup })
  test.beforeEach(async ({ context }) => {
    await context.addCookies([
      { name: 'better-auth.session_token', value: state.cookie.slice('better-auth.session_token='.length), url: base },
      { name: 'NEXT_LOCALE', value: 'vi', url: base },
    ])
    await context.route('**/*', route => new URL(route.request().url()).hostname === 'localhost' ? route.continue() : route.abort())
  })
  test.afterAll(async () => {
    await pendingSetup?.catch(() => {})
    const where = { organizationId: state.organizationId }
    const customers = await db.customerProfile.findMany({ where, select: { id: true } })
    await db.verification.deleteMany({ where: { identifier: { in: customers.map(customer => `claim_profile:${customer.id}`) } } })
    await db.outboxEvent.deleteMany({ where }); await db.notificationDelivery.deleteMany({ where }); await db.notification.deleteMany({ where })
    await db.onlineCheckoutSession.deleteMany({ where }); await db.invoice.deleteMany({ where })
    await secondStudio.cleanup(); await fixture.cleanup()
  })
  test('loads the next real occurrence page, shows configured currency/timezone and hides private location bytes', async ({ page }, testInfo) => {
    const errors: string[] = []; page.on('pageerror', error => errors.push(error.message))
    await page.goto(`${base}/customer/classes`)
    await page.getByRole('button', { name: 'Đặt lớp mới', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'STUVIN Stored Class', exact: true })).toHaveCount(50)
    await expect(page.getByText('85 AUD', { exact: true }).first()).toBeVisible()
    await expect(page.getByText('Studio sẽ gửi riêng địa điểm.', { exact: true }).first()).toBeVisible()
    await expect(page.getByText('STUVIN Private Class Browser', { exact: true })).toHaveCount(0)
    expect(await page.locator('body').innerText()).not.toContain('Fixture address')
    await page.getByRole('button', { name: 'Xem thêm lớp', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'STUVIN Stored Class', exact: true })).toHaveCount(51)
    await expect(page.getByRole('button', { name: 'Xem thêm lớp', exact: true })).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath('customer-catalog-pagination.png') })
    expect(errors).toEqual([])
  })
  test('shows an access error after portal revocation and keeps the grant revoked after a direct booking attempt', async ({ page, request }) => {
    await page.goto(`${base}/customer/classes?classScheduleId=${privateId}`)
    await expect(page.getByRole('heading', { name: 'STUVIN Private Class Browser', exact: true })).toBeVisible()
    const select = page.locator('select').filter({ has: page.locator(`option[value="${state.organizationId}"]`) })
    await expect(select).toBeVisible()
    await db.customerPortalAccess.updateMany({ where: { organizationId: state.organizationId }, data: { status: 'REVOKED' } })
    try {
      // A previously loaded studio option must not retain authority after revocation.
      await select.selectOption(state.organizationId)
      await expect(page.getByRole('alert').filter({ hasText: 'Không thể tải danh sách lớp' })).toBeVisible()
      const response = await request.post(`${base}/api/customer/book`, { headers: { cookie: state.cookie, origin: base }, data: { classScheduleId: privateId, classSessionId: privateSession } })
      expect(response.status()).toBe(403)
      expect((await db.customerPortalAccess.findFirstOrThrow({ where: { organizationId: state.organizationId } })).status).toBe('REVOKED')
    } finally { await db.customerPortalAccess.updateMany({ where: { organizationId: state.organizationId }, data: { status: 'ACTIVE' } }) }
  })
  test('shows the total comment count and the newly persisted comment after fifty preview entries and reload', async ({ page }, testInfo) => {
    await page.goto(`${base}/customer/feed`)
    const article = page.locator('article').filter({ has: page.getByRole('heading', { name: 'STUVIN Stored Post 0', exact: true }) })
    await expect(article.getByRole('button', { name: '55 Bình luận', exact: true })).toBeVisible()
    await expect(page.getByText('STUVIN UNSELECTED BROWSER DRAFT')).toHaveCount(0)
    await article.getByRole('button', { name: '55 Bình luận', exact: true }).click()
    const content = 'STUVIN comment persisted through production browser'
    await article.getByPlaceholder('Viết bình luận của bạn...').fill(content)
    await article.getByRole('button', { name: 'Gửi bình luận', exact: true }).click()
    await expect(article.getByText(content, { exact: true })).toBeVisible()
    await expect(article.getByRole('button', { name: '56 Bình luận', exact: true })).toBeVisible()
    await expect(article.getByText('Hiển thị 50 bình luận gần nhất trong tổng số 56.')).toBeVisible()
    expect(await db.communityComment.count({ where: { organizationId: state.organizationId, body: content } })).toBe(1)
    await page.reload()
    await article.getByRole('button', { name: '56 Bình luận', exact: true }).click()
    await expect(article.getByText(content, { exact: true })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('customer-feed-latest-comment.png') })
  })
  test('confirms only a zero-price invoice and disables duplicate submits against the actual backend', async ({ page }, testInfo) => {
    await page.goto(`${base}/book/${freeSession}`)
    await page.getByLabel('Họ và tên đệm', { exact: true }).fill('STUVIN')
    await page.getByLabel('Tên', { exact: true }).fill('Browser Guest')
    await page.getByLabel('Địa chỉ email', { exact: true }).fill(email())
    await page.getByLabel('Xác nhận email', { exact: true }).fill(email())
    let sent = 0
    page.on('request', request => { if (request.url().endsWith('/api/public/checkout') && request.method() === 'POST') sent++ })
    const submit = page.getByRole('button', { name: 'Xác nhận & Đặt chỗ', exact: true })
    await submit.evaluate((button: HTMLButtonElement) => { button.click(); button.click() })
    await expect(page.getByRole('heading', { name: 'Đặt chỗ đã được xác nhận', exact: true })).toBeVisible()
    expect(sent).toBe(1)
    expect(await db.invoice.count({ where: { organizationId: state.organizationId, pricingSourceId: freeId, status: 'PAID', amount: 0 } })).toBe(1)
    expect(await db.enrollment.count({ where: { organizationId: state.organizationId, classSessionId: freeSession, status: 'ACTIVE' } })).toBe(1)
    expect(await db.payment.count({ where: { organizationId: state.organizationId } })).toBe(0)
    await page.screenshot({ path: testInfo.outputPath('free-public-booking-confirmed.png') })
  })
  test('retries a committed paid reservation with the same key after a lost HTTP response and retains PENDING', async ({ page }, testInfo) => {
    await page.goto(`${base}/book/${privateSession}`)
    await page.getByLabel('Họ và tên đệm', { exact: true }).fill('STUVIN')
    await page.getByLabel('Tên', { exact: true }).fill('Browser Guest')
    await page.getByLabel('Địa chỉ email', { exact: true }).fill(email())
    await page.getByLabel('Xác nhận email', { exact: true }).fill(email())
    let sent = 0, key: string | undefined
    await page.route('**/api/public/checkout', async route => {
      sent++
      const body = route.request().postDataJSON()
      if (sent === 1) {
        key = body.idempotencyKey
        const response = await route.fetch(); expect(response.status()).toBe(200)
        await route.abort('failed')
      } else { expect(body.idempotencyKey).toBe(key); await route.continue() }
    })
    const submit = page.getByRole('button', { name: 'Xác nhận & Đặt chỗ', exact: true })
    await submit.click()
    await expect(page.getByRole('alert')).toBeVisible()
    await submit.click()
    await expect(page.getByRole('heading', { name: 'Yêu cầu đang chờ thanh toán', exact: true })).toBeVisible()
    expect(sent).toBe(2)
    expect(await db.invoice.count({ where: { organizationId: state.organizationId, pricingSourceId: privateId, status: 'PENDING' } })).toBe(1)
    expect(await db.enrollment.count({ where: { organizationId: state.organizationId, classSessionId: privateSession } })).toBe(0)
    expect(await db.payment.count({ where: { organizationId: state.organizationId } })).toBe(0)
    await expect(page.getByText('Studio chưa cung cấp hướng dẫn thanh toán trực tuyến.', { exact: false })).toBeVisible()
    await page.screenshot({ path: testInfo.outputPath('paid-public-booking-awaiting-payment.png') })
  })
})
