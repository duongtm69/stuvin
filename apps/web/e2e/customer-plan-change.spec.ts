import { createHmac, randomUUID } from 'node:crypto'
import { test, expect } from '@playwright/test'
import { PrismaClient } from '@stuvin/db'
const isolated = (() => {
  try {
    const url = new URL(process.env.DATABASE_URL ?? '')
    return process.env.STUVIN_TEST_SERVER_ENV === 'production' && ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname)
  } catch { return false }
})()
test.skip(!isolated, 'Requires an isolated PostgreSQL clone and production standalone Web server')

test.describe('Customer scheduled plan changes over production HTTP', () => {
  const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const suffix = randomUUID().replaceAll('-', ''), org = `plan-http-${suffix}`
  let operation: string = randomUUID()
  const base = `http://localhost:${process.env.STUVIN_TEST_SERVER_PORT || '4100'}`
  let owner = '', stranger = '', ownerCookie = '', strangerCookie = '', entitlementId = '', subscriptionId = '', currentOffering = '', target = '', targetPrice = ''
  const now = new Date(), start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)), boundary = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  async function persona(name: string) {
    const secret = process.env.BETTER_AUTH_SECRET
    if (!secret) throw new Error('BETTER_AUTH_SECRET is required')
    const user = await db.user.create({ data: { name, email: `${name}_${suffix}@example.test`, emailVerified: true } })
    const token = randomUUID()
    await db.session.create({ data: { token, userId: user.id, expiresAt: new Date(Date.now() + 60 * 60_000) } })
    return { id: user.id, cookie: `better-auth.session_token=${token}.${encodeURIComponent(createHmac('sha256', secret).update(token).digest('base64'))}` }
  }
  let quoteHash = '0'.repeat(64)
  const body = () => ({ entitlementId, targetOfferingId: target, targetPriceId: targetPrice, acknowledgedAmount: '200000', currency: 'VND', effectiveWhen: 'PERIOD_END', quoteHash })
  const headers = (cookie = ownerCookie) => ({ cookie, 'idempotency-key': operation })
  test.beforeAll(async () => {
    await db.organization.create({ data: { id: org, slug: org, name: 'Plan HTTP verification', onboardingCompleted: true } })
    const a = await persona('owner'), b = await persona('stranger')
    owner = a.id; ownerCookie = a.cookie; stranger = b.id; strangerCookie = b.cookie
    const customer = await db.customerProfile.create({ data: { organizationId: org, userId: owner, fullName: 'Plan HTTP member' } })
    const current = await db.offering.create({ data: { organizationId: org, name: 'Current contract', type: 'MEMBERSHIP', status: 'ACTIVE', intervalUnit: 'MONTH', intervalCount: 1, entitlementType: 'CREDIT_BASED', creditsPerPeriod: 5 } })
    currentOffering = current.id
    const price = await db.offeringPrice.create({ data: { organizationId: org, offeringId: current.id, amount: 100000, currency: 'VND', effectiveFrom: start } })
    const next = await db.offering.create({ data: { organizationId: org, name: 'Next contract', type: 'MEMBERSHIP', status: 'ACTIVE', intervalUnit: 'MONTH', intervalCount: 1, entitlementType: 'CREDIT_BASED', creditsPerPeriod: 12 } })
    target = next.id
    targetPrice = (await db.offeringPrice.create({ data: { organizationId: org, offeringId: next.id, amount: 200000, currency: 'VND', effectiveFrom: start } })).id
    const subscription = await db.memberSubscription.create({ data: { organizationId: org, customerProfileId: customer.id, offeringId: current.id, canonicalPriceId: price.id, status: 'ACTIVE', currentPeriodStart: start, currentPeriodEnd: boundary, nextBillingAt: boundary, billingExecutionMode: 'MANUAL', collectionMode: 'MANUAL_INVOICE', entitlementType: 'CREDIT_BASED', creditsPerPeriod: 5 } })
    subscriptionId = subscription.id
    const invoice = await db.invoice.create({ data: { organizationId: org, customerProfileId: customer.id, sourceType: 'MEMBER_SUBSCRIPTION', sourceId: subscription.id, sourceKey: `initial:${subscription.id}`, pricingSourceType: 'OFFERING_PRICE', pricingSourceId: price.id, amount: 100000, currency: 'VND', description: 'Paid current contract', paymentCode: randomUUID(), status: 'PAID', paidAt: start } })
    await db.payment.create({ data: { organizationId: org, invoiceId: invoice.id, provider: 'MANUAL', externalTransactionId: `initial:${subscription.id}`, amount: 100000, receivedAt: start } })
    await db.memberSubscriptionPeriod.create({ data: { organizationId: org, memberSubscriptionId: subscription.id, periodStart: start, periodEnd: boundary, invoiceId: invoice.id, status: 'ACTIVE', settledAt: start, activatedAt: start } })
    entitlementId = (await db.entitlement.create({ data: { organizationId: org, customerId: customer.id, offeringId: current.id, memberSubscriptionId: subscription.id, invoiceId: invoice.id, status: 'ACTIVE', initialCredits: 5, remainingCredits: 5, validFrom: start, validUntil: boundary } })).id
  })
  test.afterAll(async () => {
    const where = { organizationId: org }
    await db.auditLogBusiness.deleteMany({ where }); await db.outboxEvent.deleteMany({ where }); await db.memberPlanChange.deleteMany({ where })
    await db.creditLedgerEntry.deleteMany({ where }); await db.entitlement.deleteMany({ where }); await db.memberSubscriptionPeriod.deleteMany({ where })
    await db.paymentTransaction.deleteMany({ where }); await db.payment.deleteMany({ where }); await db.invoiceLine.deleteMany({ where: { invoice: where } }); await db.invoice.deleteMany({ where })
    await db.memberSubscription.deleteMany({ where }); await db.offeringPrice.deleteMany({ where }); await db.offering.deleteMany({ where }); await db.customerProfile.deleteMany({ where })
    await db.organization.deleteMany({ where: { id: org } }); await db.session.deleteMany({ where: { userId: { in: [owner, stranger] } } }); await db.user.deleteMany({ where: { id: { in: [owner, stranger] } } }); await db.$disconnect()
  })
  test('uses the real session and owner relationship instead of trusting supplied membership IDs', async ({ request }) => {
    expect((await request.post(`${base}/api/customer/memberships/change-plan`, { data: body() })).status()).toBe(401)
    expect((await request.post(`${base}/api/customer/memberships/change-plan`, { headers: headers(strangerCookie), data: body() })).status()).toBe(403)
    const options = await request.get(`${base}/api/customer/memberships/change-plan?entitlementId=${entitlementId}`, { headers: headers() })
    expect(options.status()).toBe(200)
    const preview = await options.json()
    quoteHash = preview.options.find((option: { priceId: string }) => option.priceId === targetPrice).quoteHash
    expect(preview.options).toEqual(expect.arrayContaining([expect.objectContaining({ offeringId: target, priceId: targetPrice, amount: '200000', currency: 'VND' })]))
  })
  test('confirms actual catalog terms, recovers a lost response with the same operation and reads the saved invoice after reload', async ({ page, context }, testInfo) => {
    test.setTimeout(120_000)
    const pageErrors: string[] = []
    page.on('pageerror', error => pageErrors.push(error.message))
    await context.addCookies([{ name: 'better-auth.session_token', value: ownerCookie.split('=').slice(1).join('='), url: base }])
    await page.goto(`${base}/customer/memberships`)
    await page.getByRole('button', { name: 'Đổi gói / Xem lịch đổi' }).click()
    const dialog = page.getByRole('dialog', { name: 'Đổi gói hội viên', exact: true })
    const select = dialog.getByLabel('Chọn gói mới')
    await expect(select).toBeVisible()
    await select.selectOption({ label: 'Next contract — 200.000 VND' })
    const confirm = dialog.getByRole('button', { name: 'Xác nhận lịch đổi gói', exact: true })
    await expect(confirm).toBeDisabled()
    await expect(dialog.getByText('12 lượt mỗi kỳ', { exact: true })).toBeVisible()
    await dialog.getByRole('checkbox').check()
    // A genuine catalog edit invalidates consent even though the price is unchanged.
    await db.offering.update({ where: { id: target }, data: { creditsPerPeriod: 8 } })
    await confirm.click()
    await expect(dialog.getByRole('alert')).toContainText('Quyền lợi hoặc ngày hiệu lực đã thay đổi')
    expect(await db.memberPlanChange.count({ where: { memberSubscriptionId: subscriptionId } })).toBe(0)
    await dialog.getByRole('button', { name: 'Tải lại trạng thái và giá' }).click()
    await select.selectOption({ label: 'Next contract — 200.000 VND' })
    await expect(dialog.getByText('8 lượt mỗi kỳ', { exact: true })).toBeVisible()
    await dialog.getByRole('checkbox').check()
    let posted = 0
    await page.route('**/api/customer/memberships/change-plan', async route => {
      if (route.request().method() !== 'POST') { await route.continue(); return }
      posted += 1
      if (posted === 1) {
        operation = route.request().headers()['idempotency-key']!
        quoteHash = route.request().postDataJSON().quoteHash
        const response = await route.fetch()
        expect(response.status()).toBe(202)
        // Failure injection only: the backend committed to PostgreSQL before the response is lost.
        await route.abort('failed')
      } else {
        expect(route.request().headers()['idempotency-key']).toBe(operation)
        await route.continue()
      }
    })
    await confirm.click()
    await expect(dialog.getByRole('alert')).toContainText('Chưa xác định được kết quả')
    await dialog.getByRole('button', { name: 'Gửi lại cùng yêu cầu' }).click()
    await expect(dialog.getByRole('region', { name: 'Lịch đổi gói đã lưu' })).toBeVisible()
    expect(posted).toBe(2)
    const saved = await db.memberPlanChange.findFirstOrThrow({ where: { memberSubscriptionId: subscriptionId } })
    expect(saved.businessOperationId).toBe(operation)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: saved.invoiceId! } })).status).toBe('PENDING')
    expect(await db.payment.count({ where: { invoiceId: saved.invoiceId } })).toBe(0)
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: entitlementId } })).remainingCredits).toBe(5)
    // Capture the original accepted request for HTTP replay; its snapshot remains valid after later catalog edits.
    const stored = await db.memberPlanChange.findUniqueOrThrow({ where: { id: saved.id } })
    expect(stored.status).toBe('SCHEDULED')
    await db.offering.update({ where: { id: target }, data: { creditsPerPeriod: 99 } })
    await page.reload()
    await page.getByRole('button', { name: 'Đổi gói / Xem lịch đổi' }).click()
    await expect(dialog.getByText('8 lượt mỗi kỳ', { exact: true })).toBeVisible()
    await expect(dialog.getByText('Đã lên lịch, chưa áp dụng', { exact: true })).toBeVisible()
    await expect(dialog.getByText(saved.invoiceId!, { exact: true })).toBeVisible()
    await expect(dialog.getByRole('button', { name: 'Xác nhận lịch đổi gói', exact: true })).toHaveCount(0)
    await page.screenshot({ path: testInfo.outputPath('customer-plan-change-scheduled.png') })
    await dialog.getByRole('button', { name: 'Đóng đổi gói' }).click()
    await expect(page.getByRole('button', { name: 'Đổi gói / Xem lịch đổi' })).toBeFocused()
    expect(pageErrors).toEqual([])
  })
  test('twelve concurrent confirmations return one invoice and keep current credits until settlement and boundary', async ({ request }) => {
    test.setTimeout(60_000)
    const responses = await Promise.all(Array.from({ length: 12 }, () => request.post(`${base}/api/customer/memberships/change-plan`, { headers: headers(), data: body() })))
    expect(responses.filter(response => response.status() === 202)).toHaveLength(0)
    expect(responses.every(response => [200, 202].includes(response.status()))).toBe(true)
    const results = await Promise.all(responses.map(response => response.json()))
    expect(new Set(results.map(result => result.changeId)).size).toBe(1)
    expect(results.every(result => result.status === 'SCHEDULED')).toBe(true)
    const invoiceId = results[0].invoiceId
    expect((await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } })).status).toBe('PENDING')
    expect(await db.payment.count({ where: { invoiceId } })).toBe(0)
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: entitlementId } })).remainingCredits).toBe(5)
    expect((await db.memberSubscription.findUniqueOrThrow({ where: { id: subscriptionId } })).offeringId).toBe(currentOffering)
    const refreshed = await request.get(`${base}/api/customer/memberships/change-plan?entitlementId=${entitlementId}`, { headers: headers() })
    expect((await refreshed.json()).pending).toMatchObject({ id: results[0].changeId, invoiceId, status: 'SCHEDULED', effectiveAt: boundary.toISOString() })
  })
  test('does not accept browser-paid or credit overrides as a free plan upgrade', async ({ request }) => {
    const response = await request.post(`${base}/api/customer/memberships/change-plan`, { headers: headers(), data: { ...body(), status: 'PAID', remainingCredits: 999 } })
    expect(response.status()).toBe(400)
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: entitlementId } })).remainingCredits).toBe(5)
    expect(await db.memberPlanChange.count({ where: { memberSubscriptionId: subscriptionId } })).toBe(1)
  })
})
