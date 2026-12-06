import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, platformPrisma as db, prisma, withUserContext } from '@stuvin/db'
import type { ChannelAdapter } from '@stuvin/notification'

let userId = '', tenantHeader = ''
vi.mock('next/headers', () => ({
  headers: async () => new Headers(tenantHeader ? { 'x-org-id': tenantHeader } : {}),
  cookies: async () => ({ get: () => undefined }),
}))
vi.mock('@stuvin/auth', async importOriginal => {
  const actual = await importOriginal<typeof import('@stuvin/auth')>()
  return { ...actual, auth: { api: { getSession: async () => userId ? { user: { id: userId } } : null } } }
})
import { PUT } from '../app/api/customer/account/notifications/route'
import { GET as account } from '../app/api/customer/account/route'
import { processNotificationDeliveryJob } from '../../../services/worker/src/notification-worker'
import { CampaignExecutionService } from '../../../packages/marketing/src/campaign-execution.service'

const enabled = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[0]?.username === 'stuvin' && urls[1]?.username === 'stuvin_app'
      && urls[2]?.username === 'stuvin_platform_admin' && urls.every(url => ['localhost', '127.0.0.1'].includes(url.hostname)
        && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname)
  } catch { return false }
})()

// Session/cookies and the provider port are controlled; persisted settings, authorization and RLS are real.
describe.skipIf(!enabled)('Account notification preferences through PostgreSQL user/tenant RLS and delivery', () => {
  const suffix = randomUUID().replaceAll('-', '')
  const actor = `account_pref_user_${suffix}`, other = `account_pref_other_${suffix}`, unlinked = `account_pref_unlinked_${suffix}`
  const orgA = `account_pref_a_${suffix}`, orgB = `account_pref_b_${suffix}`, orgC = `account_pref_c_${suffix}`
  const owner = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const guard = `account_pref_role_${suffix}`, fault = `account_pref_fault_${suffix}`
  let profileId = '', memberId = ''
  const request = () => new NextRequest('http://localhost:4000/api/customer/account')
  const put = (body: unknown, headers: Record<string, string> = {}) => PUT(new NextRequest('http://localhost:4000/api/customer/account/notifications', {
    method: 'PUT', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body),
  }))
  const host = (notificationType: 'MARKETING' | 'TRANSACTIONAL' | 'FEED_NEW_POST', enabled: boolean, organizationId = orgA) => put({ organizationId, notificationType, enabled })

  beforeAll(async () => {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    await db.user.createMany({ data: [actor, other, unlinked].map(id => ({ id, name: 'STUVIN Account Member', email: `${id}@example.invalid` })) })
    await db.organization.createMany({ data: [orgA, orgB, orgC].map(id => ({ id, slug: id, name: `STUVIN ${id}`, settings: id === orgA ? { business: { email: 'contact@example.invalid' } } : {} })) })
    profileId = (await db.customerProfile.create({ data: { organizationId: orgA, userId: actor, fullName: 'STUVIN Account Member' } })).id
    memberId = (await db.membership.create({ data: { organizationId: orgB, userId: actor, role: 'INSTRUCTOR' } })).id
    await owner.$executeRawUnsafe(`CREATE FUNCTION ${guard}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."userId" = '${actor}' AND current_user <> 'stuvin_app' THEN RAISE EXCEPTION 'STUVIN preference writes require app role'; END IF; RETURN NEW; END $$`)
    await owner.$executeRawUnsafe(`CREATE TRIGGER ${guard} BEFORE INSERT OR UPDATE ON account_notification_settings FOR EACH ROW EXECUTE FUNCTION ${guard}()`)
    await owner.$executeRawUnsafe(`CREATE TRIGGER ${guard} BEFORE INSERT OR UPDATE ON user_notification_preferences FOR EACH ROW EXECUTE FUNCTION ${guard}()`)
  })
  beforeEach(async () => {
    userId = actor; tenantHeader = ''
    await db.accountNotificationSettings.deleteMany({ where: { userId: { in: [actor, other, unlinked] } } })
    await db.userNotificationPreference.deleteMany({ where: { organizationId: { in: [orgA, orgB, orgC] } } })
    await db.customerProfile.update({ where: { id: profileId }, data: { status: 'ACTIVE', deletedAt: null } })
    await db.membership.update({ where: { id: memberId }, data: { deletedAt: null } })
  })
  afterAll(async () => {
    for (const table of ['account_notification_settings', 'user_notification_preferences']) await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${guard} ON ${table}`)
    await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${guard}()`)
    const where = { organizationId: { in: [orgA, orgB, orgC] } }
    await db.notificationDelivery.deleteMany({ where }); await db.notification.deleteMany({ where })
    await db.campaignDeliveryAttempt.deleteMany({ where }); await db.campaignRecipient.deleteMany({ where }); await db.marketingCampaign.deleteMany({ where })
    await db.marketingConsentRecord.deleteMany({ where })
    await db.userNotificationPreference.deleteMany({ where }); await db.accountNotificationSettings.deleteMany({ where: { userId: { in: [actor, other, unlinked] } } })
    await db.customerProfile.deleteMany({ where }); await db.membership.deleteMany({ where })
    await db.organization.deleteMany({ where: { id: { in: [orgA, orgB, orgC] } } }); await db.user.deleteMany({ where: { id: { in: [actor, other, unlinked] } } })
    await owner.$disconnect()
  })

  it('saves an account-wide feed setting without fabricating a global studio and reloads it', async () => {
    expect((await put({ feedNotification: false })).status).toBe(200)
    expect(await db.accountNotificationSettings.findUnique({ where: { userId: actor } })).toMatchObject({ feedEmailEnabled: false })
    expect(await db.userNotificationPreference.count({ where: { userId: actor, organizationId: 'global' } })).toBe(0)
    const response = await account(request())
    expect(response.status).toBe(200)
    expect((await response.json()).data.feedNotification).toBe(false)
  })
  it('supports an account preference even when the user has no studio link', async () => {
    userId = unlinked; tenantHeader = orgC
    expect((await put({ feedNotification: false })).status).toBe(200)
    const data = (await (await account(request())).json()).data
    expect(data.feedNotification).toBe(false)
    expect(data.hosts).toEqual([])
    expect(data.openMemberAccounts).toEqual([])
  })
  it('enforces user RLS on reads and writes, then clears context after commit', async () => {
    expect((await put({ feedNotification: false })).status).toBe(200)
    expect(await withUserContext(other, tx => tx.accountNotificationSettings.findUnique({ where: { userId: actor } }))).toBeNull()
    await expect(withUserContext(other, tx => tx.accountNotificationSettings.update({ where: { userId: actor }, data: { feedEmailEnabled: true } }))).rejects.toThrow()
    expect(await prisma.accountNotificationSettings.findMany({ where: { userId: actor } })).toEqual([])
    expect((await db.accountNotificationSettings.findUniqueOrThrow({ where: { userId: actor } })).feedEmailEnabled).toBe(false)
  })
  it('stores independent studio preferences and reloads configured contact data only', async () => {
    expect((await host('MARKETING', false)).status).toBe(200)
    expect((await host('TRANSACTIONAL', false, orgB)).status).toBe(200)
    const data = (await (await account(request())).json()).data
    expect(data.hosts.find((row: { organizationId: string }) => row.organizationId === orgA)).toMatchObject({ marketingEnabled: false, transactionalEnabled: true, email: 'contact@example.invalid' })
    expect(data.hosts.find((row: { organizationId: string }) => row.organizationId === orgB)).toMatchObject({ marketingEnabled: true, transactionalEnabled: false, email: '' })
    expect(await prisma.userNotificationPreference.count({ where: { userId: actor } })).toBe(0)
  })
  it('rejects a studio without an authenticated association before creating a preference', async () => {
    expect((await host('MARKETING', false, orgC)).status).toBe(403)
    expect(await db.userNotificationPreference.count({ where: { organizationId: orgC, userId: actor } })).toBe(0)
  })
  it('honors profile archive and membership revocation, retaining inactive customers history', async () => {
    await db.customerProfile.update({ where: { id: profileId }, data: { status: 'INACTIVE' } })
    expect((await host('MARKETING', false)).status).toBe(200)
    await db.customerProfile.update({ where: { id: profileId }, data: { status: 'ARCHIVED' } })
    await db.membership.update({ where: { id: memberId }, data: { deletedAt: new Date() } })
    expect((await host('MARKETING', true)).status).toBe(403)
    expect((await host('MARKETING', true, orgB)).status).toBe(403)
    expect((await (await account(request())).json()).data.hosts).toEqual([])
  })
  it('rejects a selector that conflicts with the studio in the body', async () => {
    expect((await put({ organizationId: orgA, notificationType: 'MARKETING', enabled: false }, { 'x-tenant-id': orgB })).status).toBe(400)
  })
  it.each([{}, null, [], { feedNotification: 'false' }, { feedNotification: false, organizationId: 'forbidden', notificationType: 'MARKETING', enabled: false }, { feedNotification: false, userId: 'other' }, { organizationId: 'org', enabled: false }])('rejects an invalid or ambiguous payload %# without storing a partial update', async body => {
    expect((await put(body)).status).toBe(400)
    expect(await db.accountNotificationSettings.count({ where: { userId: actor } })).toBe(0)
    expect(await db.userNotificationPreference.count({ where: { userId: actor } })).toBe(0)
  })
  it('requires a session for both reading and updating account settings', async () => {
    userId = ''
    expect((await put({ feedNotification: false })).status).toBe(401)
    expect((await account(request())).status).toBe(401)
  })
  it('does not return a successful write or expose SQL errors when persistence fails', async () => {
    try {
      await owner.$executeRawUnsafe(`CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."userId" = '${actor}' THEN RAISE EXCEPTION 'STUVIN isolated account preference fault'; END IF; RETURN NEW; END $$`)
      await owner.$executeRawUnsafe(`CREATE TRIGGER ${fault} BEFORE INSERT ON account_notification_settings FOR EACH ROW EXECUTE FUNCTION ${fault}()`)
      const response = await put({ feedNotification: false })
      expect(response.status).toBe(500)
      expect(await response.json()).toEqual({ error: 'Internal server error' })
      expect(await db.accountNotificationSettings.count({ where: { userId: actor } })).toBe(0)
    } finally {
      await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${fault} ON account_notification_settings`)
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`)
    }
  })

  async function queued(type: string) {
    const notification = await db.notification.create({ data: { organizationId: orgA, recipientUserId: actor, type, title: 'STUVIN recorded notification', body: 'Recorded preference gate' } })
    return db.notificationDelivery.create({ data: { organizationId: orgA, notificationId: notification.id, channel: 'EMAIL', destination: `${actor}@example.invalid`, idempotencyKey: randomUUID() } })
  }
  const provider: ChannelAdapter = { channel: 'EMAIL', providerName: 'RESEND', send: async () => ({ providerMessageId: 'controlled-provider-acceptance' }) }
  async function processDelivery(id: string) {
    return processNotificationDeliveryJob({ data: { organizationId: orgA, deliveryId: id } } as Parameters<typeof processNotificationDeliveryJob>[0], { EMAIL: provider })
  }
  it.each([['TRANSACTIONAL', 'INVOICE_CREATED'], ['MARKETING', 'CAMPAIGN_OFFER']] as const)('applies the saved %s opt-out to an already queued %s delivery', async (category, type) => {
    const row = await queued(type)
    expect((await host(category, false)).status).toBe(200)
    const send = vi.spyOn(provider, 'send')
    try {
      expect(await processDelivery(row.id)).toEqual({ outcome: 'skipped' })
      expect(send).not.toHaveBeenCalled()
      expect(await db.notificationDelivery.findUnique({ where: { id: row.id } })).toMatchObject({ status: 'SKIPPED', lastError: 'RECIPIENT_PREFERENCE_DISABLED', sentAt: null })
    } finally { send.mockRestore() }
  })
  it('applies the global feed opt-out even when the host preference is explicitly enabled', async () => {
    const row = await queued('FEED_NEW_POST')
    await host('FEED_NEW_POST', true)
    await put({ feedNotification: false })
    const send = vi.spyOn(provider, 'send')
    try { expect(await processDelivery(row.id)).toEqual({ outcome: 'skipped' }); expect(send).not.toHaveBeenCalled() }
    finally { send.mockRestore() }
  })
  it('does not apply a marketing email opt-out to a transactional notification', async () => {
    await host('MARKETING', false)
    const row = await queued('INVOICE_CREATED')
    expect(await processDelivery(row.id)).toEqual({ outcome: 'sent' })
  })

  it('suppresses a previously scheduled campaign after an account marketing opt-out without contacting its provider', async () => {
    await db.marketingConsentRecord.create({ data: { organizationId: orgA, subjectType: 'CUSTOMER', subjectId: profileId, channel: 'EMAIL', status: 'GRANTED', source: 'ISOLATED_ACCOUNT_PREFERENCE_GATE' } })
    const campaign = await db.marketingCampaign.create({ data: { organizationId: orgA, name: 'STUVIN opt-out campaign fixture', status: 'SCHEDULED' } })
    const recipient = await db.campaignRecipient.create({ data: {
      organizationId: orgA, campaignId: campaign.id, subjectType: 'CUSTOMER', subjectId: profileId,
      destination: `${actor}@example.invalid`, destinationHash: 'a'.repeat(64),
    } })
    await host('MARKETING', false)
    const sendEmail = vi.fn(async () => { throw new Error('Opted-out recipient must not reach the provider') })
    const service = new CampaignExecutionService(undefined, { providerName: 'ISOLATED_TEST', sendEmail, verifyWebhookSignature: () => false })
    const result = await service.executeCampaignDispatch({ organizationId: orgA, userId: actor, permissions: ['marketing.send'] }, campaign.id)
    expect(result).toMatchObject({ sentCount: 0, suppressedCount: 1, failedCount: 0 })
    expect(sendEmail).not.toHaveBeenCalled()
    expect(await db.campaignRecipient.findUniqueOrThrow({ where: { id: recipient.id } })).toMatchObject({ status: 'SUPPRESSED', lastError: 'RECIPIENT_PREFERENCE_DISABLED' })
    expect(await db.campaignDeliveryAttempt.count({ where: { campaignRecipientId: recipient.id } })).toBe(0)
  })
})
