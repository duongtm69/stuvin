import { createHmac, randomUUID } from 'node:crypto'
import { test, expect } from '@playwright/test'
import { PrismaClient } from '@stuvin/db'

const isolated = (() => {
  try {
    const url = new URL(process.env.DATABASE_URL ?? '')
    return ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname)
  } catch { return false }
})()
test.skip(!isolated, 'Requires a local isolated PostgreSQL clone and running Web server')
test.use({ locale: 'vi-VN' })

test.describe('Customer document persistence in the browser', () => {
  const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const suffix = randomUUID().replaceAll('-', '').slice(0, 16)
  const slug = `doc-e2e-${suffix}`
  const base = `http://${slug}.localhost:${process.env.STUVIN_TEST_SERVER_PORT || '4100'}`
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64')
  let customerId = '', userId = '', instructorId = '', ownerCookie = '', instructorCookie = ''
  async function persona(role: 'ADMIN' | 'INSTRUCTOR') {
    const user = await db.user.create({ data: { name: role, email: `${role}_${suffix}@example.test`, emailVerified: true } })
    await db.membership.create({ data: { userId: user.id, organizationId: slug, role } })
    const token = randomUUID()
    await db.session.create({ data: { token, userId: user.id, expiresAt: new Date(Date.now() + 60 * 60_000) } })
    const secret = process.env.BETTER_AUTH_SECRET
    if (!secret) throw new Error('BETTER_AUTH_SECRET is required')
    return { userId: user.id, cookie: `${token}.${encodeURIComponent(createHmac('sha256', secret).update(token).digest('base64'))}` }
  }
  test.beforeAll(async () => {
    await db.organization.create({ data: { id: slug, slug, name: 'Document browser verification', onboardingCompleted: true } })
    const owner = await persona('ADMIN')
    userId = owner.userId; ownerCookie = owner.cookie
    const instructor = await persona('INSTRUCTOR')
    instructorId = instructor.userId; instructorCookie = instructor.cookie
    customerId = (await db.customerProfile.create({ data: { organizationId: slug, fullName: 'Document browser customer' } })).id
  })
  test.afterAll(async () => {
    await db.customerDocument.deleteMany({ where: { organizationId: slug } })
    await db.auditLogBusiness.deleteMany({ where: { organizationId: slug } })
    await db.customerProfile.deleteMany({ where: { organizationId: slug } })
    await db.membership.deleteMany({ where: { organizationId: slug } })
    await db.organization.deleteMany({ where: { id: slug } })
    await db.session.deleteMany({ where: { userId: { in: [userId, instructorId] } } })
    await db.user.deleteMany({ where: { id: { in: [userId, instructorId] } } })
    await db.$disconnect()
  })

  test('uploads, reloads, downloads and deletes the saved file', async ({ page, context }, testInfo) => {
    test.setTimeout(90_000)
    await context.addCookies([{ name: 'better-auth.session_token', value: ownerCookie, url: base }])
    await page.goto(`${base}/customers/${customerId}`)
    await page.getByRole('button', { name: 'Mở tài liệu' }).click()
    const dialog = page.getByRole('dialog', { name: 'Tài liệu' })
    await expect(dialog.getByText('Chưa có tài liệu nào được tải lên.')).toBeVisible()
    await dialog.locator('input[type=file]').setInputFiles({ name: 'Hồ sơ.png', mimeType: 'image/png', buffer: png })
    await expect(dialog.getByRole('link', { name: 'Hồ sơ.png', exact: true })).toBeVisible()
    const stored = await db.customerDocument.findFirstOrThrow({ where: { customerId, deletedAt: null } })
    expect(Buffer.from(stored.content!)).toEqual(png)
    await page.reload()
    await page.getByRole('button', { name: 'Mở tài liệu' }).click()
    await expect(dialog.getByRole('link', { name: 'Hồ sơ.png', exact: true })).toBeVisible()
    const previewPromise = context.waitForEvent('page')
    await dialog.getByRole('link', { name: 'Hồ sơ.png', exact: true }).click()
    const preview = await previewPromise
    await preview.waitForLoadState()
    await expect(preview.locator('img')).toBeVisible()
    await expect.poll(() => preview.locator('img').evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBe(1)
    await preview.close()
    const downloaded = await context.request.get(`${base}/api/customers/${customerId}/documents/${stored.id}?download=1`)
    expect(downloaded.status()).toBe(200)
    expect(await downloaded.body()).toEqual(png)
    await page.screenshot({ path: testInfo.outputPath('customer-documents.png') })
    await dialog.getByRole('button', { name: 'Xóa Hồ sơ.png', exact: true }).click()
    await expect(dialog.getByText('Chưa có tài liệu nào được tải lên.')).toBeVisible()
    expect((await db.customerDocument.findUniqueOrThrow({ where: { id: stored.id } })).content).toBeNull()
    await page.reload()
    await page.getByRole('button', { name: 'Mở tài liệu' }).click()
    await expect(dialog.getByText('Chưa có tài liệu nào được tải lên.')).toBeVisible()
  })

  test('shows denied access for instructors rather than fake documents', async ({ page, context }) => {
    test.setTimeout(60_000)
    await context.addCookies([{ name: 'better-auth.session_token', value: instructorCookie, url: base }])
    await page.goto(`${base}/customers/${customerId}`)
    await expect(page.getByText('Bạn không có quyền xem tài liệu.').first()).toBeVisible()
    expect((await context.request.get(`${base}/api/customers/${customerId}/documents`)).status()).toBe(403)
  })
})
