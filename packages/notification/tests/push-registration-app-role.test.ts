import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient, platformPrisma as db, prisma } from '@stuvin/db'
import { MobilePushService } from '../src/mobile-push.service.ts'

const enabled = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[1]?.username === 'stuvin_app' && urls[2]?.username === 'stuvin_platform_admin' && urls.every(url => ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname)
  } catch { return false }
})()

describe.skipIf(!enabled)('Push registration through the production app role', () => {
  const suffix = randomUUID().replaceAll('-', ''), org = `push_app_${suffix}`, foreign = `push_foreign_${suffix}`, user = `push_member_${suffix}`, other = `push_other_${suffix}`
  const service = new MobilePushService(prisma)
  const owner = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  let installationId = '', profileId = ''
  const token = () => `ExponentPushToken[${randomUUID().replaceAll('-', '')}]`
  beforeAll(async () => {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    await db.organization.createMany({ data: [org, foreign].map(id => ({ id, slug: id, name: 'STUVIN Push App Gate' })) })
    await db.user.createMany({ data: [user, other].map(id => ({ id, name: 'STUVIN Push Member', email: `${id}@example.invalid` })) })
    profileId = (await db.customerProfile.create({ data: { organizationId: org, userId: user, fullName: 'STUVIN Push Member' } })).id
    installationId = (await service.registerInstallation({ userId: user, platform: 'IOS', appVersion: '1.0.0', deviceModel: 'STUVIN isolated device' })).id
  })
  afterAll(async () => {
    const ids = [user, other]
    const endpoints = await db.mobilePushEndpoint.findMany({ where: { userId: { in: ids } }, select: { id: true } })
    await db.mobilePushSubscription.deleteMany({ where: { endpointId: { in: endpoints.map(row => row.id) } } })
    await db.mobilePushEndpoint.deleteMany({ where: { userId: { in: ids } } })
    await db.mobileInstallation.deleteMany({ where: { userId: { in: ids } } })
    await db.customerProfile.deleteMany({ where: { organizationId: { in: [org, foreign] } } })
    await db.user.deleteMany({ where: { id: { in: ids } } })
    await db.organization.deleteMany({ where: { id: { in: [org, foreign] } } })
    await owner.$disconnect()
  })
  it('registers a linked customer without a staff Membership, encrypts the token and replays once under concurrency', async () => {
    const providerToken = token()
    const results = await Promise.all(Array.from({ length: 3 }, () => service.registerPushSubscription({ userId: user, installationId, organizationId: org, providerToken })))
    expect(new Set(results.map(row => row.id)).size).toBe(1)
    const endpoint = await db.mobilePushEndpoint.findUniqueOrThrow({ where: { id: results[0]!.endpointId } })
    expect(endpoint.encryptedProviderToken).not.toContain(providerToken)
    expect(await service.getActivePushTokensForUser(org, user)).toContain(providerToken)
    expect(await service.getActivePushTokensForUser(foreign, user)).not.toContain(providerToken)
    expect(await prisma.mobilePushSubscription.findMany({ where: { organizationId: org } })).toEqual([])
  })
  it('denies a foreign studio, another installation owner and an archived customer without writing an endpoint', async () => {
    const before = await db.mobilePushEndpoint.count({ where: { userId: user } })
    await expect(service.registerPushSubscription({ userId: user, installationId, organizationId: foreign, providerToken: token() })).rejects.toThrow()
    await expect(service.registerPushSubscription({ userId: other, installationId, organizationId: org, providerToken: token() })).rejects.toThrow()
    await db.customerProfile.update({ where: { id: profileId }, data: { status: 'ARCHIVED' } })
    try {
      await expect(service.registerPushSubscription({ userId: user, installationId, organizationId: org, providerToken: token() })).rejects.toThrow()
    } finally { await db.customerProfile.update({ where: { id: profileId }, data: { status: 'ACTIVE' } }) }
    expect(await db.mobilePushEndpoint.count({ where: { userId: user } })).toBe(before)
  })
  it('rejects fake providers and malformed provider tokens', async () => {
    await expect(service.registerPushSubscription({ userId: user, installationId, organizationId: org, providerToken: token(), provider: 'FAKE_PUSH' })).rejects.toMatchObject({ code: 'INVALID_PUSH_PROVIDER' })
    await expect(service.registerPushSubscription({ userId: user, installationId, organizationId: org, providerToken: 'generated-device-token' })).rejects.toMatchObject({ code: 'INVALID_PUSH_TOKEN' })
  })
  it('keeps identical device models as separate installations and only reuses an explicit owned installation ID', async () => {
    const first = await service.registerInstallation({ userId: user, platform: 'IOS', appVersion: '1.0.0', deviceModel: 'Identical model' })
    const second = await service.registerInstallation({ userId: user, platform: 'IOS', appVersion: '1.0.0', deviceModel: 'Identical model' })
    expect(first.id).not.toBe(second.id)
    expect((await service.registerInstallation({ userId: user, platform: 'IOS', appVersion: '1.0.1', installationId: first.id })).id).toBe(first.id)
    await expect(service.registerInstallation({ userId: other, platform: 'IOS', appVersion: '1.0.0', installationId: first.id })).rejects.toThrow()
  })
  it('revokes every tenant subscription with app-role writes while leaving other installations active', async () => {
    await db.customerProfile.create({ data: { organizationId: foreign, userId: user, fullName: 'STUVIN second studio member' } })
    const device = await service.registerInstallation({ userId: user, platform: 'IOS', appVersion: '1.0.0' }), providerToken = token()
    const first = await service.registerPushSubscription({ userId: user, installationId: device.id, organizationId: org, providerToken })
    const second = await service.registerPushSubscription({ userId: user, installationId: device.id, organizationId: foreign, providerToken })
    await service.revokeInstallation(user, device.id)
    expect(await db.mobilePushSubscription.findMany({ where: { id: { in: [first.id, second.id] } }, select: { status: true } })).toEqual([{ status: 'REVOKED' }, { status: 'REVOKED' }])
    expect(await db.mobileInstallation.findUnique({ where: { id: installationId } })).toMatchObject({ status: 'ACTIVE' })
  })
  it('does not resolve a token after customer association is archived or the user is disabled', async () => {
    const providerToken = token()
    await service.registerPushSubscription({ userId: user, installationId, organizationId: org, providerToken })
    await db.customerProfile.update({ where: { id: profileId }, data: { status: 'ARCHIVED' } })
    try { expect(await service.getActivePushTokensForUser(org, user)).toEqual([]) }
    finally { await db.customerProfile.update({ where: { id: profileId }, data: { status: 'ACTIVE' } }) }
    await db.user.update({ where: { id: user }, data: { disabledAt: new Date() } })
    try { expect(await service.getActivePushTokensForUser(org, user)).toEqual([]) }
    finally { await db.user.update({ where: { id: user }, data: { disabledAt: null } }) }
  })
  it('rolls back installation and endpoint revocation when a tenant subscription write fails', async () => {
    const device = await service.registerInstallation({ userId: user, platform: 'IOS', appVersion: '1.0.0' })
    const subscription = await service.registerPushSubscription({ userId: user, installationId: device.id, organizationId: org, providerToken: token() })
    const fault = `push_revoke_fault_${suffix}`
    try {
      await owner.$executeRawUnsafe(`CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.id = '${subscription.id}' AND NEW.status::text = 'REVOKED' THEN RAISE EXCEPTION 'STUVIN isolated revocation failure'; END IF; RETURN NEW; END $$`)
      await owner.$executeRawUnsafe(`CREATE TRIGGER ${fault} BEFORE UPDATE ON mobile_push_subscriptions FOR EACH ROW EXECUTE FUNCTION ${fault}()`)
      await expect(service.revokeInstallation(user, device.id)).rejects.toThrow()
      expect(await db.mobileInstallation.findUnique({ where: { id: device.id } })).toMatchObject({ status: 'ACTIVE' })
      expect(await db.mobilePushEndpoint.findUnique({ where: { id: subscription.endpointId } })).toMatchObject({ status: 'ACTIVE' })
      expect(await db.mobilePushSubscription.findUnique({ where: { id: subscription.id } })).toMatchObject({ status: 'ACTIVE' })
    } finally {
      await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${fault} ON mobile_push_subscriptions`)
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`)
    }
    await service.revokeInstallation(user, device.id)
    expect(await db.mobileInstallation.findUnique({ where: { id: device.id } })).toMatchObject({ status: 'REVOKED' })
  })
  it('serializes concurrent registration and revocation of the same installation', async () => {
    const device = await service.registerInstallation({ userId: user, platform: 'IOS', appVersion: '1.0.0' })
    const outcomes = await Promise.allSettled([service.registerPushSubscription({ userId: user, installationId: device.id, organizationId: org, providerToken: token() }), service.revokeInstallation(user, device.id)])
    expect(outcomes[1]!.status).toBe('fulfilled')
    expect(await db.mobileInstallation.findUnique({ where: { id: device.id } })).toMatchObject({ status: 'REVOKED' })
    expect(await db.mobilePushEndpoint.count({ where: { installationId: device.id, status: 'ACTIVE' } })).toBe(0)
    expect(await db.mobilePushSubscription.count({ where: { endpoint: { installationId: device.id }, status: 'ACTIVE' } })).toBe(0)
  })
})
