import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, expect } from '@playwright/test'
import { platformPrisma as db } from '@stuvin/db'

const isolated = (() => {
  try {
    const url = new URL(process.env.DATABASE_URL ?? '')
    return process.env.STUVIN_TEST_SERVER_ENV === 'production' && Boolean(process.env.STUVIN_TEST_PRIVACY_EXPORT_ENCRYPTION_KEY) && ['127.0.0.1', 'localhost'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname)
  } catch { return false }
})()
test.skip(!isolated, 'Requires the isolated production Admin server and a dedicated privacy export test key')

test('Admin processes real privacy export/download, correction and scoped identity revocation through the production browser/API', async ({ page, context, request }) => {
  const suffix = randomUUID().replaceAll('-', ''), orgA = `privacy-http-a-${suffix}`, orgB = `privacy-http-b-${suffix}`
  const actorId = `privacy_http_actor_${suffix}`, userId = `privacy_http_member_${suffix}`, base = `http://localhost:${process.env.STUVIN_TEST_SERVER_PORT}`
  const email = `${userId}@example.invalid`, directory = mkdtempSync(join(tmpdir(), 'stuvin-privacy-browser-'))
  try {
  await db.organization.createMany({ data: [orgA, orgB].map(id => ({ id, slug: id, name: 'STUVIN Privacy Browser Fixture' })) })
  await db.user.createMany({ data: [{ id: actorId, name: 'STUVIN Privacy Operator', email: `${actorId}@example.invalid`, isSuperAdmin: true }, { id: userId, name: 'STUVIN Privacy Member', email }] })
  const profiles = await Promise.all([orgA, orgB].map(organizationId => db.customerProfile.create({ data: { organizationId, userId, fullName: 'STUVIN Original Name', email, phone: '+84123456789' } })))
  const session = await db.adminSession.create({ data: { userId: actorId, twoFactorVerified: true, expiresAt: new Date(Date.now() + 3600000) } })
  const receipts = await Promise.all((['EXPORT', 'CORRECT', 'DELETE'] as const).map(requestType => db.platformPrivacyRequest.create({ data: { requestType, subjectUserId: userId, organizationId: orgA, requestedBy: actorId } })))
    expect((await request.get(`${base}/api/privacy/requests`)).status()).toBe(401)
    await context.addCookies([{ name: 'admin_session', value: session.id, domain: 'localhost', path: '/', httpOnly: true, sameSite: 'Strict' }])
    const deniedOrigin = await context.request.post(`${base}/api/privacy/requests`, { headers: { origin: 'https://untrusted.example.invalid', 'content-type': 'text/plain' }, data: JSON.stringify({ subjectUserId: userId, requestType: 'EXPORT' }) })
    expect(deniedOrigin.status()).toBe(403)
    page.on('dialog', async dialog => {
      if (dialog.type() === 'prompt') await dialog.accept(dialog.message().startsWith('Tên mới') ? 'STUVIN Corrected Browser Name' : '')
      else await dialog.accept()
    })
    await page.goto(`${base}/settings/privacy`)
    await expect(page.getByRole('heading', { name: /Quyền Riêng Tư/ })).toBeVisible()
    await expect(page.getByText('GDPR & PDP COMPLIANT', { exact: true })).toHaveCount(0)
    const row = (type: string) => page.getByRole('row').filter({ hasText: email }).filter({ hasText: type })
    await row('XUẤT DỮ LIỆU').getByRole('button', { name: 'Tạo gói xuất' }).click()
    const link = row('XUẤT DỮ LIỆU').getByRole('link', { name: 'Tải gói dữ liệu JSON' })
    await expect(link).toBeVisible()
    const pendingDownload = page.waitForEvent('download')
    await link.click()
    const downloaded = await pendingDownload, filename = join(directory, 'privacy.json')
    await downloaded.saveAs(filename)
    const content = JSON.parse(readFileSync(filename, 'utf8'))
    expect(content).toMatchObject({ format: 'STUVIN_PRIVACY_EXPORT', scope: orgA, user: { id: userId, email } })
    expect(content.customers.map((profile: { id: string }) => profile.id)).toEqual([profiles[0]!.id])
    expect(content.coverage.excluded).toContain('clinical_notes_and_files_require_separate_review')
    expect(JSON.stringify(content)).not.toContain(profiles[1]!.id)

    await row('ĐIỀU CHỈNH').getByRole('button', { name: 'Điều chỉnh dữ liệu' }).click()
    await expect(row('ĐIỀU CHỈNH').getByText('Đã hoàn tất').first()).toBeVisible()
    expect(await db.customerProfile.findUnique({ where: { id: profiles[0]!.id } })).toMatchObject({ fullName: 'STUVIN Corrected Browser Name', status: 'ACTIVE' })
    expect(await db.customerProfile.findUnique({ where: { id: profiles[1]!.id } })).toMatchObject({ fullName: 'STUVIN Original Name', status: 'ACTIVE' })

    await row('XÓA / ẨN DANH').getByRole('button', { name: 'Thu hồi danh tính' }).click()
    await expect(row('XÓA / ẨN DANH').getByText('Cần rà soát tiếp')).toBeVisible()
    expect(await db.platformPrivacyRequest.findUnique({ where: { id: receipts[2]!.id } })).toMatchObject({ status: 'PROCESSING', completedAt: null })
    expect(await db.customerProfile.findUnique({ where: { id: profiles[0]!.id } })).toMatchObject({ status: 'ARCHIVED', phone: null })
    expect(await db.customerProfile.findUnique({ where: { id: profiles[1]!.id } })).toMatchObject({ status: 'ACTIVE', phone: '+84123456789' })
    expect(await db.user.findUnique({ where: { id: userId } })).toMatchObject({ disabledAt: null, email })
    expect(await db.adminAuditLog.count({ where: { actorId, action: { in: ['privacy.data_exported', 'privacy.export_downloaded', 'privacy.data_corrected', 'privacy.studio_identity_revoked'] } } })).toBe(4)
    await page.reload()
    await expect(row('XÓA / ẨN DANH').getByText('Cần rà soát tiếp')).toBeVisible()
  } finally {
    rmSync(directory, { recursive: true, force: true })
    await db.adminAuditLog.deleteMany({ where: { actorId } })
    await db.platformPrivacyRequest.deleteMany({ where: { subjectUserId: userId } })
    await db.customerProfile.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await db.user.deleteMany({ where: { id: { in: [actorId, userId] } } })
    await db.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } })
  }
})
