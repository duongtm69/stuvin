import { createHmac, randomUUID } from 'node:crypto'
import { beforeAll, afterAll, describe, expect, it } from 'vitest'
import { NextRequest } from 'next/server'
import { auth, hashPassword } from '@stuvin/auth'
import { prisma, platformPrisma as db } from '@stuvin/db'
import { POST as setup } from '../app/api/me/2fa/setup/route'
import { POST as verify } from '../app/api/me/2fa/verify/route'
import { POST as disable } from '../app/api/me/2fa/disable/route'
import { GET as status } from '../app/api/me/2fa/status/route'

const enabled = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[1]?.username === 'stuvin_app' && urls[2]?.username === 'stuvin_platform_admin'
      && urls.every(url => ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname)
  } catch { return false }
})()

describe.skipIf(!enabled)('Account 2FA routes with real sessions and PostgreSQL', () => {
  const suffix = randomUUID().replaceAll('-', ''), users: string[] = []
  const password = `STUVIN-${suffix}`
  let hash = ''
  beforeAll(async () => {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    hash = await hashPassword(password)
  })
  afterAll(async () => {
    await db.verification.deleteMany({ where: { value: { in: users } } })
    await db.user.deleteMany({ where: { id: { in: users } } })
  })
  async function fixture() {
    const id = `account_2fa_${users.length}_${suffix}`, email = `${id}@example.invalid`
    users.push(id)
    await db.user.create({ data: { id, email, name: 'STUVIN Account Gate', emailVerified: true, accounts: { create: { accountId: id, providerId: 'credential', password: hash } } } })
    const response = await auth.handler(new Request('http://localhost:4000/api/auth/sign-in/email', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://localhost:4000' }, body: JSON.stringify({ email, password }) }))
    expect(response.status).toBe(200)
    return { id, cookie: cookies(response) }
  }
  function cookies(response: Response) { return response.headers.getSetCookie().map(cookie => cookie.split(';')[0]).join('; ') }
  function request(cookie: string, body?: unknown, origin = 'http://localhost:4000') {
    return new NextRequest('http://localhost:4000/api/me/2fa', { method: body === undefined ? 'GET' : 'POST', headers: { cookie, origin, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) })
  }
  function code(secret: string) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'
    const bits = [...secret].map(char => alphabet.indexOf(char).toString(2).padStart(5, '0')).join('')
    const key = Buffer.from((bits.match(/.{8}/g) ?? []).map(byte => parseInt(byte, 2)))
    const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
    const hmac = createHmac('sha1', key).update(counter).digest(), offset = hmac[hmac.length - 1]! & 15
    return String((hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
  }
  it('rejects unauthenticated requests and malformed or missing passwords', async () => {
    expect((await setup(request('', { password }))).status).toBe(401)
    expect((await verify(request('', { code: '123456' }))).status).toBe(401)
    expect((await disable(request('', { password }))).status).toBe(401)
    const { cookie } = await fixture()
    for (const body of [{}, { password: '' }, { password, secret: 'injected' }]) expect((await setup(request(cookie, body))).status).toBe(400)
    expect((await disable(request(cookie, {}))).status).toBe(400)
  })
  it('preserves origin protection through the legacy endpoint', async () => {
    const { id, cookie } = await fixture()
    expect((await setup(request(cookie, { password }, 'https://attacker.invalid'))).status).toBe(403)
    expect(await db.studioTwoFactor.count({ where: { userId: id } })).toBe(0)
  })
  it('ignores unverified legacy JSON and the platform admin flag', async () => {
    const { id, cookie } = await fixture()
    await db.user.update({ where: { id }, data: { twoFactorEnabled: true } })
    await db.verification.create({ data: { identifier: `2fa_${id}`, value: JSON.stringify({ enabled: true, secret: 'legacy-unverified' }), expiresAt: new Date(Date.now() + 60_000) } })
    try { expect(await (await status(request(cookie))).json()).toMatchObject({ enabled: false, method: 'NONE' }) }
    finally { await db.verification.deleteMany({ where: { identifier: `2fa_${id}` } }) }
  })
  it('verifies a real code and forwards the rotated cookies for both activation and disable', async () => {
    const { id, cookie } = await fixture()
    const started = await setup(request(cookie, { password }))
    expect(started.status).toBe(200)
    expect(started.headers.get('cache-control')).toBe('no-store')
    const body = await started.json()
    expect(body.data.backupCodes).toHaveLength(10)
    expect((await verify(request(cookie, { code: 'invalid' }))).status).toBe(400)
    const verified = await verify(request(cookie, { code: code(body.data.secret) }))
    expect(verified.status).toBe(200)
    expect(await verified.json()).toEqual({ success: true, enabled: true })
    const current = cookies(verified)
    expect(current).toContain('session_token=')
    expect((await status(request(cookie))).status).toBe(401)
    expect(await (await status(request(current))).json()).toMatchObject({ enabled: true })
    expect((await disable(request(current, { password: 'wrong' }))).status).toBe(400)
    const disabled = await disable(request(current, { password }))
    expect(disabled.status).toBe(200)
    expect(await disabled.json()).toEqual({ success: true, enabled: false })
    expect(await (await status(request(cookies(disabled)))).json()).toMatchObject({ enabled: false })
    expect(await db.studioTwoFactor.count({ where: { userId: id } })).toBe(0)
  })
})
