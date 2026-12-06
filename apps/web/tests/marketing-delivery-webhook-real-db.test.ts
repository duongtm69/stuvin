import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, platformPrisma as db, prisma, withTenantContext } from '@stuvin/db'
import { POST } from '../app/api/webhooks/marketing/delivery/route'

const enabled = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[1]?.username === 'stuvin_app' && urls[2]?.username === 'stuvin_platform_admin' && urls.every(url => ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname)
  } catch { return false }
})()

describe.skipIf(!enabled)('Public Marketing webhook with PostgreSQL and signed events', () => {
  const suffix = randomUUID().replaceAll('-', ''), org = `mkt_webhook_${suffix}`, other = `mkt_webhook_b_${suffix}`
  const secret = `whsec_${randomBytes(32).toString('base64')}`, fault = `mkt_webhook_fault_${suffix}`
  const owner = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  beforeAll(async () => {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    vi.stubEnv('MARKETING_RESEND_WEBHOOK_SECRET', secret)
    await db.organization.createMany({ data: [org, other].map(id => ({ id, slug: id, name: 'STUVIN Public Webhook Gate' })) })
  })
  afterAll(async () => {
    vi.unstubAllEnvs()
    await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${fault} ON marketing_delivery_webhook_events`)
    await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`)
    const where = { organizationId: { in: [org, other] } }
    await db.marketingDeliveryWebhookEvent.deleteMany({ where }); await db.marketingSuppression.deleteMany({ where }); await db.campaignDeliveryAttempt.deleteMany({ where }); await db.campaignRecipient.deleteMany({ where }); await db.marketingCampaign.deleteMany({ where })
    await db.organization.deleteMany({ where: { id: { in: [org, other] } } }); await owner.$disconnect()
  })
  async function fixture() {
    const campaign = await db.marketingCampaign.create({ data: { organizationId: org, name: 'STUVIN verified event', status: 'SENT', expectedRecipientCount: 1, sentCount: 1 } })
    const destination = `${randomUUID()}@example.invalid`, providerMessageId = randomUUID()
    const recipient = await db.campaignRecipient.create({ data: { organizationId: org, campaignId: campaign.id, subjectType: 'CUSTOMER', subjectId: randomUUID(), destination, destinationHash: 'a'.repeat(64), status: 'SENT', deliveryStatus: 'ACCEPTED', providerMessageId, attemptCount: 1 } })
    await db.campaignDeliveryAttempt.create({ data: { organizationId: org, campaignRecipientId: recipient.id, attemptNumber: 1, provider: 'RESEND', status: 'SUCCESS', providerMessageId } })
    return { recipient, body: JSON.stringify({ type: 'email.bounced', created_at: new Date().toISOString(), data: { email_id: providerMessageId, to: [destination], bounce: { type: 'Permanent' } } }) }
  }
  function headers(body: string, id = `event_${randomUUID()}`, timestamp = String(Math.floor(Date.now() / 1000))) {
    return { 'content-type': 'application/json', 'svix-id': id, 'svix-timestamp': timestamp, 'svix-signature': `v1,${createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(`${id}.${timestamp}.${body}`).digest('base64')}` }
  }
  const call = (body: string, supplied: Record<string, string> = headers(body)) => POST(new NextRequest('http://localhost:4000/api/webhooks/marketing/delivery', { method: 'POST', headers: supplied, body }))
  it('rejects missing headers, fake, expired and changed signatures', async () => {
    const { body } = await fixture()
    expect((await call(body, {})).status).toBe(401)
    expect((await call(body, { ...headers(body), 'svix-signature': 'sig_fake_valid_signature' })).status).toBe(401)
    expect((await call(body, headers(body, 'stale-event', String(Math.floor(Date.now() / 1000) - 301)))).status).toBe(401)
    expect((await call(`${body} `, headers(body))).status).toBe(401)
  })
  it('needs no user session, ignores unsigned tenant selectors and deduplicates concurrent callbacks', async () => {
    const { recipient, body } = await fixture(), signed = { ...headers(body), 'x-org-id': other, 'x-tenant-id': other }
    const responses = await Promise.all([call(body, signed), call(body, signed)])
    expect(responses.map(response => response.status)).toEqual([200, 200])
    const results = await Promise.all(responses.map(response => response.json()))
    expect(results.map(result => result.data.status).sort()).toEqual(['DUPLICATE', 'SUPPRESSED'])
    expect(await db.marketingSuppression.count({ where: { organizationId: org, destination: recipient.destination } })).toBe(1)
    expect(await db.marketingSuppression.count({ where: { organizationId: other } })).toBe(0)
    expect(await withTenantContext(other, tx => tx.marketingDeliveryWebhookEvent.count({ where: { organizationId: org } }))).toBe(0)
  })
  it('rejects a reused event ID with changed signed content', async () => {
    const { body } = await fixture(), id = `event_${randomUUID()}`
    expect((await call(body, headers(body, id))).status).toBe(200)
    expect((await call(`${body} `, headers(`${body} `, id))).status).toBe(409)
  })
  it('requests retry for a valid callback that precedes its registered delivery', async () => {
    const body = JSON.stringify({ type: 'email.delivered', created_at: new Date().toISOString(), data: { email_id: randomUUID(), to: ['unknown@example.invalid'] } })
    const response = await call(body)
    expect(response.status).toBe(503); expect(response.headers.get('retry-after')).toBe('5')
  })
  it('rejects oversized bodies before parsing or verification', async () => { expect((await call(' '.repeat(262145), {})).status).toBe(413) })
  it('reports missing signing configuration as unavailable', async () => {
    const { body } = await fixture(); vi.stubEnv('MARKETING_RESEND_WEBHOOK_SECRET', '')
    try {
      const response = await call(body)
      expect(response.status).toBe(503)
      expect(await response.json()).toMatchObject({ code: 'MARKETING_PROVIDER_UNAVAILABLE' })
    } finally { vi.stubEnv('MARKETING_RESEND_WEBHOOK_SECRET', secret) }
  })
  it('rolls back recipient, suppression and receipt together when persistence fails', async () => {
    const { recipient, body } = await fixture()
    try {
      await owner.$executeRawUnsafe(`CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId" = '${org}' THEN RAISE EXCEPTION 'STUVIN webhook receipt fault'; END IF; RETURN NEW; END $$`)
      await owner.$executeRawUnsafe(`CREATE TRIGGER ${fault} BEFORE INSERT ON marketing_delivery_webhook_events FOR EACH ROW EXECUTE FUNCTION ${fault}()`)
      const response = await call(body)
      expect(response.status).toBe(500)
      expect(await response.json()).toEqual({ error: 'Internal server error', code: 'INTERNAL_ERROR' })
      expect(await db.campaignRecipient.findUnique({ where: { id: recipient.id } })).toMatchObject({ deliveryStatus: 'ACCEPTED' })
      expect(await db.marketingSuppression.count({ where: { organizationId: org, destination: recipient.destination } })).toBe(0)
    } finally {
      await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${fault} ON marketing_delivery_webhook_events`)
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`)
    }
  })
})
