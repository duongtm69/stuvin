import { createHmac, randomUUID } from 'node:crypto'
import { test, expect } from '@playwright/test'
import { platformPrisma as db } from '@stuvin/db'

const isolated = (() => {
  try {
    const url = new URL(process.env.DATABASE_URL ?? '')
    return process.env.STUVIN_TEST_SERVER_ENV === 'production' && ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname)
  } catch { return false }
})()
test.skip(!isolated, 'Requires isolated PostgreSQL and a production standalone Web server')

test('Account enrollment, login challenge, backup login and disable use real production HTTP', async ({ page, context }) => {
  test.setTimeout(60_000)
  const suffix = randomUUID().replaceAll('-', '')
  const email = `browser_2fa_${suffix}@example.invalid`, password = `STUVIN-${suffix}`
  const base = `http://localhost:${process.env.STUVIN_TEST_SERVER_PORT || '4100'}`
  let id = ''
  const otp = (secret: string, offset = 0) => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
    const bits = [...secret].map(char => alphabet.indexOf(char).toString(2).padStart(5, '0')).join('')
    const key = Buffer.from((bits.match(/.{8}/g) ?? []).map(byte => parseInt(byte, 2)))
    const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offset))
    const hash = createHmac('sha1', key).update(counter).digest(), index = hash[hash.length - 1]! & 15
    return String((hash.readUInt32BE(index) & 0x7fffffff) % 1_000_000).padStart(6, '0')
  }
  const signIn = async () => {
    await page.goto(`${base}/login?returnUrl=%2Fcustomer%2Fprofile`)
    await page.locator('#email').fill(email)
    await page.locator('#password').fill(password)
    await page.locator('form button[type="submit"]').click()
  }
  try {
    const created = await context.request.post(`${base}/api/auth/sign-up/email`, { headers: { origin: base }, data: { email, password, name: 'STUVIN Browser Gate' } })
    expect(created.status()).toBe(200)
    // Email ownership is a fixture precondition; password hashing/account creation use the real HTTP handler.
    id = (await db.user.update({ where: { email }, data: { emailVerified: true } })).id
    await context.clearCookies()
    await signIn()
    await expect(page).toHaveURL(`${base}/customer/profile`)
    await page.getByRole('button', { name: 'Finish setup', exact: true }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByLabel('Current password').fill(password)
    await dialog.getByRole('button', { name: 'Continue', exact: true }).click()
    await expect(dialog.locator('code')).toBeVisible()
    const secret = (await dialog.locator('code').textContent())!.trim()
    await dialog.getByLabel('Authenticator code').fill(otp(secret, -1))
    await dialog.getByRole('button', { name: 'Verify & enable', exact: true }).click()
    await expect(dialog.getByRole('status')).toContainText('enabled')
    const backup = (await dialog.locator('code').first().textContent())!.trim()
    await expect(dialog.getByRole('button', { name: 'Done', exact: true })).toBeDisabled()
    await dialog.getByRole('checkbox').check()
    await dialog.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Disable 2FA', exact: true })).toBeVisible()
    expect((await db.user.findUniqueOrThrow({ where: { id } })).studioTwoFactorEnabled).toBe(true)

    await context.clearCookies()
    await signIn()
    await expect(page.getByLabel('Authenticator code')).toBeVisible()
    expect((await context.request.get(`${base}/api/me/2fa/status`)).status()).toBe(401)
    const invalid = ['000000', '000001', '000002', '000003'].find(code => ![-1, 0, 1].some(offset => otp(secret, offset) === code))!
    await page.getByLabel('Authenticator code').fill(invalid)
    await page.getByRole('button', { name: 'Verify & sign in', exact: true }).click()
    await expect(page.getByLabel('Authenticator code')).toBeVisible()
    await expect(page).toHaveURL(/\/login\?/)
    await page.getByLabel('Authenticator code').fill(otp(secret))
    await page.getByRole('button', { name: 'Verify & sign in', exact: true }).click()
    await expect(page).toHaveURL(`${base}/customer/profile`)

    await context.clearCookies()
    await signIn()
    await page.getByRole('button', { name: 'Use a backup code', exact: true }).click()
    await page.getByLabel('Backup code').fill(backup)
    await page.getByRole('button', { name: 'Verify & sign in', exact: true }).click()
    await expect(page).toHaveURL(`${base}/customer/profile`)
    await page.getByRole('button', { name: 'Disable 2FA', exact: true }).click()
    await dialog.getByLabel('Current password').fill(password)
    await dialog.getByRole('button', { name: 'Disable 2FA', exact: true }).click()
    await expect(dialog.getByRole('status')).toContainText('disabled')
    await dialog.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Finish setup', exact: true })).toBeVisible()
    expect(await db.studioTwoFactor.count({ where: { userId: id } })).toBe(0)
  } finally {
    await db.verification.deleteMany({ where: { value: id } })
    await db.user.deleteMany({ where: { email } })
  }
})
