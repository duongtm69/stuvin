import { createHmac, randomUUID } from 'node:crypto'
import { test, expect } from '@playwright/test'
import { PrismaClient } from '@stuvin/db'

const isolated = (() => {
  try {
    const url = new URL(process.env.DATABASE_URL ?? '')
    return (
      ['localhost', '127.0.0.1'].includes(url.hostname) &&
      /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) &&
      process.env.STUVIN_TEST_SERVER_ENV === 'production'
    )
  } catch {
    return false
  }
})()
test.skip(
  !isolated,
  'Requires a production server with the isolated member-webhook-signature profile',
)

test.describe('Production HTTP Connect webhook persistence', () => {
  const db = new PrismaClient({
    datasources: { db: { url: process.env.DATABASE_URL ?? '' } },
  })
  const suffix = randomUUID().replaceAll('-', ''),
    org = `http_webhook_${suffix}`
  const subId = `sub_${suffix}`,
    account = 'acct_HttpVerification'
  const base = `http://localhost:${process.env.STUVIN_TEST_SERVER_PORT || '4100'}`
  const secret = 'whsec_isolated_member_http_signature_only'
  let customerId = '',
    offeringId = '',
    subscriptionId = ''
  test.beforeAll(async () => {
    await db.organization.create({
      data: { id: org, slug: org, name: 'HTTP webhook verification' },
    })
    customerId = (
      await db.customerProfile.create({
        data: { organizationId: org, fullName: 'HTTP verification member' },
      })
    ).id
    offeringId = (
      await db.offering.create({
        data: {
          organizationId: org,
          name: 'HTTP verification membership',
          type: 'MEMBERSHIP',
        },
      })
    ).id
    subscriptionId = (
      await db.memberSubscription.create({
        data: {
          organizationId: org,
          customerProfileId: customerId,
          offeringId,
          billingExecutionMode: 'PROVIDER_MANAGED',
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(Date.now() + 31 * 86400_000),
        },
      })
    ).id
    await db.memberProviderSubscriptionMapping.create({
      data: {
        organizationId: org,
        memberSubscriptionId: subscriptionId,
        provider: 'STRIPE',
        externalSubscriptionId: subId,
        isAuthoritative: true,
        metadata: { stripeAccountId: account },
      },
    })
  })
  test.afterAll(async () => {
    const events = await db.memberProviderWebhookEvent.findMany({
      where: { providerEventId: { contains: suffix } },
      select: { id: true },
    })
    await db.outboxEvent.deleteMany({ where: { organizationId: org } })
    await db.auditLogBusiness.deleteMany({
      where: { entityId: { in: events.map((event) => event.id) } },
    })
    await db.memberProviderWebhookEvent.deleteMany({
      where: { providerEventId: { contains: suffix } },
    })
    await db.memberProviderSubscriptionMapping.deleteMany({
      where: { organizationId: org },
    })
    await db.memberSubscription.deleteMany({ where: { organizationId: org } })
    await db.offering.deleteMany({ where: { id: offeringId } })
    await db.customerProfile.deleteMany({ where: { id: customerId } })
    await db.organization.deleteMany({ where: { id: org } })
    await db.$disconnect()
  })
  function payload(label: string, subscription = subId) {
    return JSON.stringify({
      id: `evt_${label}_${suffix}`,
      object: 'event',
      account,
      type: 'invoice.paid',
      api_version: '2025-02-24.acacia',
      livemode: false,
      created: Math.floor(Date.now() / 1000),
      data: {
        object: {
          id: `in_${suffix}`,
          object: 'invoice',
          subscription,
          metadata: { organizationId: 'forged-studio' },
        },
      },
    })
  }
  const signature = (body: string, key = secret) => {
    const timestamp = Math.floor(Date.now() / 1000)
    return `t=${timestamp},v1=${createHmac('sha256', key).update(`${timestamp}.${body}`).digest('hex')}`
  }
  test('returns 400 for an invalid signature over real HTTP without writing an inbox event', async ({
    request,
  }) => {
    const body = payload('Invalid')
    const response = await request.post(`${base}/api/webhooks/stripe/member`, {
      headers: {
        'content-type': 'application/json',
        'stripe-signature': signature(body, 'wrong-secret'),
      },
      data: body,
    })
    expect(response.status()).toBe(400)
    expect(
      await db.memberProviderWebhookEvent.count({
        where: { providerEventId: `evt_Invalid_${suffix}` },
      }),
    ).toBe(0)
  })
  test('persists a signed event and one dispatch before acknowledging twenty duplicate deliveries', async ({
    request,
  }) => {
    const body = payload('Mapped')
    const responses = await Promise.all(
      Array.from({ length: 20 }, () =>
        request.post(`${base}/api/webhooks/stripe/member`, {
          headers: {
            'content-type': 'application/json',
            'stripe-signature': signature(body),
            'x-org-id': 'forged-studio',
          },
          data: body,
        }),
      ),
    )
    expect(responses.every((response) => response.status() === 200)).toBe(true)
    const saved = await db.memberProviderWebhookEvent.findFirstOrThrow({
      where: { providerEventId: `evt_Mapped_${suffix}` },
    })
    expect(saved).toMatchObject({
      organizationId: org,
      processingStatus: 'RECEIVED',
    })
    expect(
      await db.outboxEvent.count({
        where: {
          aggregateId: saved.id,
          organizationId: org,
          status: 'PENDING',
        },
      }),
    ).toBe(1)
    expect(await db.payment.count({ where: { organizationId: org } })).toBe(0)
    expect(await db.entitlement.count({ where: { organizationId: org } })).toBe(
      0,
    )
    const repeated = await request.post(`${base}/api/webhooks/stripe/member`, {
      headers: {
        'content-type': 'application/json',
        'stripe-signature': signature(body),
      },
      data: body,
    })
    expect((await repeated.json()).duplicate).toBe(true)
  })
  test('retains a valid unmapped event for recovery without guessing the tenant', async ({
    request,
  }) => {
    const body = payload('Unmapped', 'sub_NotMapped')
    const response = await request.post(`${base}/api/webhooks/stripe/member`, {
      headers: {
        'content-type': 'application/json',
        'stripe-signature': signature(body),
      },
      data: body,
    })
    expect(response.status()).toBe(200)
    const saved = await db.memberProviderWebhookEvent.findFirstOrThrow({
      where: { providerEventId: `evt_Unmapped_${suffix}` },
    })
    expect(saved).toMatchObject({
      organizationId: null,
      processingStatus: 'WAITING_MAPPING',
    })
    expect(
      await db.outboxEvent.count({ where: { aggregateId: saved.id } }),
    ).toBe(0)
  })
})
