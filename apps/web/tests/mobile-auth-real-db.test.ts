import { createHmac, randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { NextRequest } from 'next/server'
import { auth, hashPassword } from '@stuvin/auth'
import { prisma, platformPrisma as db } from '@stuvin/db'
import { GET as snapshot } from '../app/api/mobile/session/route'
import { nativeAuthRequest, nativeSessionCookie, nativeSessionSchema } from '../../mobile/src/services/native-auth-transport'
import { drainedTest } from '../../../packages/portal/tests/helpers/drained-test'

const enabled = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[1]?.username === 'stuvin_app' && urls[2]?.username === 'stuvin_platform_admin' && urls.every(url => ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname)
  } catch { return false }
})()

// Native transport -> real HTTP -> Better Auth / native snapshot route -> PostgreSQL.
// No native hardware is exercised by this gate.
describe.skipIf(!enabled)('Native auth authority through HTTP and real PostgreSQL', () => {
  const { it, drain } = drainedTest()
  const requests = new Set<Promise<void>>()
  const suffix = randomUUID().replaceAll('-', ''), userId = `native_auth_${suffix}`, org = `native_org_${suffix}`, foreign = `native_foreign_${suffix}`
  const email = `${userId}@example.invalid`, password = `STUVIN-${suffix}`
  let server: Server, base = '', profileId = ''
  beforeAll(async () => {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    await db.user.create({ data: { id: userId, name: 'STUVIN Native Member', email, emailVerified: true, accounts: { create: { accountId: userId, providerId: 'credential', password: await hashPassword(password) } } } })
    await db.organization.createMany({ data: [org, foreign].map(id => ({ id, slug: id.replaceAll('_', '-'), name: 'STUVIN Native Studio' })) })
    profileId = (await db.customerProfile.create({ data: { organizationId: org, userId, fullName: 'STUVIN Native Member' } })).id
    await db.featureFlag.create({ data: { organizationId: org, key: 'feature_customer_portal_enabled', enabled: true } })
    await db.membership.create({ data: { organizationId: foreign, userId, role: 'ADMIN' } })
    server = createServer((incoming, outgoing) => {
      const operation = (async () => { try {
        let body = ''; for await (const chunk of incoming) body += chunk.toString()
        const headers = new Headers()
        for (const [key, value] of Object.entries(incoming.headers)) if (value) headers.set(key, Array.isArray(value) ? value.join(', ') : value)
        const request = new NextRequest(`http://localhost:4000${incoming.url}`, { method: incoming.method ?? 'GET', headers, ...(body ? { body } : {}) })
        const response = incoming.url === '/api/mobile/session' ? await snapshot(request) : await auth.handler(request)
        outgoing.statusCode = response.status
        outgoing.setHeader('content-type', 'application/json')
        outgoing.setHeader('set-cookie', response.headers.getSetCookie())
        outgoing.end(await response.text())
      } catch { outgoing.statusCode = 500; outgoing.end('{}') } })()
      requests.add(operation)
      void operation.then(() => requests.delete(operation), () => requests.delete(operation))
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    const address = server.address(); if (!address || typeof address === 'string') throw new Error('No native auth test address')
    base = `http://127.0.0.1:${address.port}`
  })
  afterAll(async () => {
    await drain()
    server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve()))
    while (requests.size) await Promise.allSettled([...requests])
    const where = { organizationId: { in: [org, foreign] } }
    await db.featureFlag.deleteMany({ where }); await db.membership.deleteMany({ where }); await db.customerProfile.deleteMany({ where })
    await db.organization.deleteMany({ where: { id: { in: [org, foreign] } } })
    // Failed/timed-out 2FA flows retain both the challenge and its attempt counter.
    // Discover only this fixture user's remaining challenges before removing them.
    const challenges = await db.verification.findMany({ where: { value: userId }, select: { identifier: true } })
    const attempts = challenges.filter(row => /^2fa-[A-Za-z0-9_-]{20}$/.test(row.identifier)).map(row => `2fa-attempts-${row.identifier}`)
    await db.verification.deleteMany({ where: { OR: [{ value: userId }, { identifier: { in: attempts } }] } })
    await db.user.delete({ where: { id: userId } })
  })
  const signIn = () => nativeAuthRequest(base, '/api/auth/sign-in/email', '', { email, password })
  it('rejects an incorrect password without fabricating a user or session', async () => {
    await expect(nativeAuthRequest(base, '/api/auth/sign-in/email', '', { email, password: 'incorrect-password' })).rejects.toMatchObject({ status: 401 })
    expect(await db.session.count({ where: { userId } })).toBe(0)
  })
  it('issues a real signed cookie, returns only customer memberships and respects archive/revocation', async () => {
    const login = await signIn()
    expect(nativeSessionCookie(login.cookies)).toContain('better-auth.session_token=')
    const response = await nativeAuthRequest(base, '/api/mobile/session', login.cookies), data = nativeSessionSchema.parse(response.body)
    expect(data.user.id).toBe(userId)
    expect(await db.session.findFirst({where:{id:data.session.id,userId},select:{id:true}})).toEqual({id:data.session.id})
    expect(data.memberships).toEqual([{ id: org, slug: org.replaceAll('_', '-'), name: 'STUVIN Native Studio', role: 'MEMBER', featureFlags: { feature_customer_portal_enabled: true } }])
    expect(JSON.stringify(response.body)).not.toContain('session_token')
    await db.customerProfile.update({ where: { id: profileId }, data: { status: 'ARCHIVED' } })
    expect(nativeSessionSchema.parse((await nativeAuthRequest(base, '/api/mobile/session', response.cookies)).body).memberships).toEqual([])
    await db.customerProfile.update({ where: { id: profileId }, data: { status: 'ACTIVE' } })
    await db.user.update({ where: { id: userId }, data: { disabledAt: new Date() } })
    await expect(nativeAuthRequest(base, '/api/mobile/session', response.cookies)).rejects.toMatchObject({ status: 401 })
    await db.user.update({ where: { id: userId }, data: { disabledAt: null } })
    await nativeAuthRequest(base, '/api/auth/sign-out', response.cookies, {})
    await expect(nativeAuthRequest(base, '/api/mobile/session', response.cookies)).rejects.toMatchObject({ status: 401 })
  })
  function otp(uri: string, offset = 0) {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', secret = new URL(uri).searchParams.get('secret')!
    const bits = [...secret].map(char => alphabet.indexOf(char).toString(2).padStart(5, '0')).join('')
    const key = Buffer.from((bits.match(/.{8}/g) ?? []).map(byte => parseInt(byte, 2))), counter = Buffer.alloc(8)
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + offset))
    const hmac = createHmac('sha1', key).update(counter).digest(), index = hmac[hmac.length - 1]! & 15
    return String((hmac.readUInt32BE(index) & 0x7fffffff) % 1_000_000).padStart(6, '0')
  }
  it('requires the real TOTP challenge before issuing a native session and consumes a backup code once', async () => {
    const login = await signIn()
    const enrolled = await nativeAuthRequest(base, '/api/auth/two-factor/enable', login.cookies, { password })
    const credentials = enrolled.body as { totpURI: string; backupCodes: string[] }
    const confirmed = await nativeAuthRequest(base, '/api/auth/two-factor/verify-totp', enrolled.cookies, { code: otp(credentials.totpURI, -1) })
    await nativeAuthRequest(base, '/api/auth/sign-out', confirmed.cookies, {})
    const challenge = await signIn()
    expect(challenge.body).toMatchObject({ twoFactorRedirect: true })
    expect(nativeSessionCookie(challenge.cookies)).toBe('')
    await expect(nativeAuthRequest(base, '/api/mobile/session', challenge.cookies)).rejects.toMatchObject({ status: 401 })
    const verified = await nativeAuthRequest(base, '/api/auth/two-factor/verify-totp', challenge.cookies, { code: otp(credentials.totpURI), trustDevice: false })
    expect(nativeSessionSchema.parse((await nativeAuthRequest(base, '/api/mobile/session', verified.cookies)).body).user.id).toBe(userId)
    await nativeAuthRequest(base, '/api/auth/sign-out', verified.cookies, {})
    const backupChallenge = await signIn()
    const backup = await nativeAuthRequest(base, '/api/auth/two-factor/verify-backup-code', backupChallenge.cookies, { code: credentials.backupCodes[0] })
    expect(nativeSessionCookie(backup.cookies)).not.toBe('')
    await nativeAuthRequest(base, '/api/auth/sign-out', backup.cookies, {})
    const replay = await signIn()
    await expect(nativeAuthRequest(base, '/api/auth/two-factor/verify-backup-code', replay.cookies, { code: credentials.backupCodes[0] })).rejects.toMatchObject({ status: 401 })
    const challengeId = decodeURIComponent(replay.cookies.split('=')[1] ?? '').split('.')[0]
    if (challengeId) await db.verification.deleteMany({ where: { identifier: { in: [challengeId, `2fa-attempts-${challengeId}`] } } })
  })
  it('keeps origin/CSRF checks active for untrusted callers', async () => {
    const response = await fetch(`${base}/api/auth/sign-in/email`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://untrusted.example.invalid' }, body: JSON.stringify({ email, password }) })
    expect(response.status).toBe(403)
  })
})
