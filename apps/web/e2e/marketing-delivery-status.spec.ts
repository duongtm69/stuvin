import { createHash, createHmac, randomUUID } from 'node:crypto'
import { test, expect } from '@playwright/test'
import { platformPrisma as db } from '@stuvin/db'

const isolated = (() => {
  try {
    const url = new URL(process.env.DATABASE_URL ?? '')
    return process.env.STUVIN_TEST_SERVER_ENV === 'production' && ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname)
  } catch { return false }
})()
test.skip(!isolated, 'Requires production Web and an isolated PostgreSQL clone')

test('Marketing displays unconfirmed outcomes and updates only from a verified provider event', async ({ page, context, request }) => {
  const webhookSecret = process.env.STUVIN_TEST_MARKETING_WEBHOOK_SECRET, authSecret = process.env.BETTER_AUTH_SECRET
  if (!webhookSecret || !authSecret) throw new Error('Isolated auth/webhook secrets are required')
  const suffix = randomUUID().replaceAll('-', ''), org = `mkt-browser-${suffix}`, userId = `mkt_browser_${suffix}`
  const port = process.env.STUVIN_TEST_SERVER_PORT || '4100', base = `http://localhost:${port}`, host = `http://${org}.localhost:${port}`
  const token = randomUUID(), messageId = randomUUID(), destination = `${suffix}@example.invalid`
  await db.organization.create({ data: { id: org, slug: org, name: 'STUVIN Marketing Browser Gate', onboardingCompleted: true } })
  await db.user.create({ data: { id: userId, name: 'STUVIN Marketing Owner', email: `${userId}@example.invalid`, emailVerified: true } })
  await db.membership.create({ data: { userId, organizationId: org, role: 'ADMIN' } })
  await db.session.create({ data: { userId, token, expiresAt: new Date(Date.now() + 3_600_000) } })
  const campaign = await db.marketingCampaign.create({ data: { organizationId: org, name: 'STUVIN verified outcome', status: 'NEEDS_RECONCILIATION', unknownCount: 1, expectedRecipientCount: 1, scheduleAt: new Date(Date.now() - 60_000) } })
  const recipient = await db.campaignRecipient.create({ data: { organizationId: org, campaignId: campaign.id, subjectType: 'CUSTOMER', subjectId: randomUUID(), destination, destinationHash: createHash('sha256').update(destination).digest('hex'), status: 'UNKNOWN_RECONCILIATION_REQUIRED', attemptCount: 1 } })
  const deliveryKey = `marketing-${createHash('sha256').update(JSON.stringify([org, `campaign:${recipient.id}`])).digest('hex')}`
  await db.campaignRecipient.update({ where: { id: recipient.id }, data: { deliveryKey } })
  await db.campaignDeliveryAttempt.create({ data: { organizationId: org, campaignRecipientId: recipient.id, attemptNumber: 1, provider: 'RESEND', status: 'UNKNOWN' } })
  const cookie = `${token}.${encodeURIComponent(createHmac('sha256', authSecret).update(token).digest('base64'))}`
  await context.addCookies([{ name: 'better-auth.session_token', value: cookie, domain: `${org}.localhost`, path: '/' }, { name: 'stuvin_locale', value: 'en', domain: `${org}.localhost`, path: '/' }])
  try {
    await page.goto(`${host}/marketing/campaigns/${campaign.id}`)
    await expect(page.getByRole('status')).toContainText('unconfirmed outcome')
    const row = page.getByTestId(`recipient-row-${recipient.id}`)
    await expect(row).toContainText('Unconfirmed')
    const unchanged = await context.request.post(`${host}/api/marketing/campaigns/${campaign.id}/send-batch`)
    expect(unchanged.status()).toBe(200)
    expect((await unchanged.json()).data).toMatchObject({ totalProcessed: 0, sentCount: 0, finalStatus: 'NEEDS_RECONCILIATION' })
    expect(await db.campaignDeliveryAttempt.count({ where: { campaignRecipientId: recipient.id } })).toBe(1)
    const body = JSON.stringify({ type: 'email.delivered', created_at: new Date().toISOString(), data: { email_id: messageId, to: [destination], tags: { stuvin_delivery: deliveryKey } } })
    const id = `event_${randomUUID()}`, timestamp = String(Math.floor(Date.now() / 1000))
    const headers = { 'content-type': 'application/json', 'svix-id': id, 'svix-timestamp': timestamp, 'svix-signature': `v1,${createHmac('sha256', Buffer.from(webhookSecret.slice(6), 'base64')).update(`${id}.${timestamp}.${body}`).digest('base64')}` }
    const response = await request.post(`${base}/api/webhooks/marketing/delivery`, { data: body, headers })
    expect(response.status()).toBe(200)
    await page.reload()
    await expect(page.getByRole('status')).toHaveCount(0)
    await expect(row).toContainText('Delivered')
    await expect(row).toContainText(messageId)
    expect(await db.marketingCampaign.findUnique({ where: { id: campaign.id } })).toMatchObject({ sentCount: 1, unknownCount: 0, status: 'SENT' })
  } finally {
    const where = { organizationId: org }
    await db.marketingDeliveryWebhookEvent.deleteMany({ where }); await db.campaignDeliveryAttempt.deleteMany({ where }); await db.campaignRecipient.deleteMany({ where }); await db.marketingCampaign.deleteMany({ where })
    await db.membership.deleteMany({ where }); await db.organization.deleteMany({ where: { id: org } }); await db.user.deleteMany({ where: { id: userId } })
  }
})
