import { randomUUID } from 'node:crypto'
import { test, expect } from '@playwright/test'
import { platformPrisma as db } from '@stuvin/db'
import { createRequire } from 'node:module'
import { nativeAuthRequest, nativeSessionSchema } from '../../mobile/src/services/native-auth-transport'

const bcrypt = createRequire(new URL('../../../packages/auth/package.json', import.meta.url))('bcryptjs') as { hash(password: string, rounds: number): Promise<string> }

const isolated = (() => {
  try {
    const url = new URL(process.env.DATABASE_URL ?? '')
    return process.env.STUVIN_TEST_SERVER_ENV === 'production' && Boolean(process.env.STUVIN_TEST_PUSH_ENCRYPTION_KEY) && ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname)
  } catch { return false }
})()
test.skip(!isolated, 'Requires a production Web server and isolated PostgreSQL clone')

test('Native cookie sign-in, profile/privacy, push registry and revocation work through production proxy and tenant API', async ({ request }) => {
  const suffix = randomUUID().replaceAll('-', ''), org = `native-http-${suffix}`, userId = `native_http_${suffix}`
  const port = process.env.STUVIN_TEST_SERVER_PORT, base = `http://localhost:${port}`, host = `http://${org}.localhost:${port}`
  const email = `${userId}@example.invalid`, password = `STUVIN-${suffix}`
  await db.organization.create({ data: { id: org, slug: org, name: 'STUVIN Native HTTP Gate', onboardingCompleted: true } })
  await db.user.create({ data: { id: userId, name: 'STUVIN Native Member', email, emailVerified: true, accounts: { create: { accountId: userId, providerId: 'credential', password: await bcrypt.hash(password, 10) } } } })
  await db.customerProfile.create({ data: { organizationId: org, userId, fullName: 'STUVIN Native Member' } })
  try {
    const signedIn = await nativeAuthRequest(base, '/api/auth/sign-in/email', '', { email, password })
    const renewed = await nativeAuthRequest(base, '/api/mobile/session', signedIn.cookies)
    expect(nativeSessionSchema.parse(renewed.body)).toMatchObject({ user: { id: userId }, memberships: [{ id: org, slug: org }] })
    const account = await request.get(`${host}/api/customer/account`, { headers: { cookie: renewed.cookies } })
    expect(account.status()).toBe(200)
    expect((await account.json()).data.user).toMatchObject({ email, name: 'STUVIN Native Member' })
    const globalProfile = await request.get(`${base}/api/mobile/profile`, { headers: { cookie: renewed.cookies } })
    expect(globalProfile.status()).toBe(200)
    expect((await globalProfile.json()).data).toMatchObject({ user: { id: userId }, studio: null, statistics: null, deletionRequest: null })
    const profile = await request.get(`${host}/api/mobile/profile`, { headers: { cookie: renewed.cookies } })
    expect(profile.status()).toBe(200)
    expect(profile.headers()['cache-control']).toBe('private, no-store')
    expect((await profile.json()).data).toMatchObject({ studio: { id: org }, statistics: { visitsCount: 0, availableCredits: 0, unlimitedCredits: false, loyaltyPoints: null } })
    const wrongPassword = await request.post(`${host}/api/customer/account/deletion-request`, { headers: { cookie: renewed.cookies, origin: 'stuvin://' }, data: { password: 'incorrect-password' } })
    expect(wrongPassword.status()).toBe(400)
    const deletion = await request.post(`${host}/api/customer/account/deletion-request`, { headers: { cookie: renewed.cookies, origin: 'stuvin://' }, data: { password } })
    expect(deletion.status()).toBe(201)
    const receipt = (await deletion.json()).data
    expect(receipt).toMatchObject({ status: 'REQUESTED', requestType: 'DELETE' })
    const reloadedProfile = await request.get(`${host}/api/mobile/profile`, { headers: { cookie: renewed.cookies } })
    expect((await reloadedProfile.json()).data.deletionRequest).toMatchObject({ id: receipt.id, status: 'REQUESTED' })
    expect(await db.user.findUnique({ where: { id: userId } })).toMatchObject({ disabledAt: null })
    const installed = await request.post(`${base}/api/mobile/installations`, { headers: { cookie: renewed.cookies, origin: 'stuvin://' }, data: { platform: 'IOS', appVersion: '1.0.0', deviceModel: 'STUVIN isolated HTTP fixture' } })
    expect(installed.status()).toBe(200)
    const installationId = (await installed.json()).installation.id as string
    const providerToken = `ExponentPushToken[protocol_fixture_${suffix}]`
    const registered = await request.post(`${host}/api/mobile/push-subscriptions`, { headers: { cookie: renewed.cookies, origin: 'stuvin://' }, data: { installationId, providerToken, provider: 'EXPO_PUSH' } })
    expect(registered.status()).toBe(200)
    const subscriptionId = (await registered.json()).subscription.id as string
    const stored = await db.mobilePushSubscription.findUniqueOrThrow({ where: { id: subscriptionId }, include: { endpoint: true } })
    expect(stored).toMatchObject({ organizationId: org, status: 'ACTIVE', endpoint: { userId, installationId, provider: 'EXPO_PUSH' } })
    expect(stored.endpoint.encryptedProviderToken).not.toContain(providerToken)
    const rejected = await request.post(`${host}/api/mobile/push-subscriptions`, { headers: { cookie: renewed.cookies, origin: 'stuvin://' }, data: { installationId, providerToken, provider: 'FAKE_PUSH' } })
    expect(rejected.status()).toBe(400)
    const removed = await request.delete(`${base}/api/mobile/installations/${installationId}`, { headers: { cookie: renewed.cookies, origin: 'stuvin://' } })
    expect(removed.status()).toBe(200)
    expect(await db.mobilePushSubscription.findUnique({ where: { id: subscriptionId } })).toMatchObject({ status: 'REVOKED' })
    const invalid = await request.get(`${host}/api/customer/account`, { headers: { cookie: 'better-auth.session_token=invalid.signature' } })
    expect(invalid.status()).toBe(401)
    await nativeAuthRequest(base, '/api/auth/sign-out', renewed.cookies, {})
    const revoked = await request.get(`${host}/api/customer/account`, { headers: { cookie: renewed.cookies } })
    expect(revoked.status()).toBe(401)
    expect(await db.session.count({ where: { userId } })).toBe(0)
  } finally {
    await db.platformPrivacyRequest.deleteMany({ where: { subjectUserId: userId } })
    await db.mobilePushSubscription.deleteMany({ where: { organizationId: org } })
    await db.mobilePushEndpoint.deleteMany({ where: { userId } })
    await db.mobileInstallation.deleteMany({ where: { userId } })
    await db.customerProfile.deleteMany({ where: { organizationId: org } })
    await db.organization.deleteMany({ where: { id: org } })
    await db.user.deleteMany({ where: { id: userId } })
  }
})
