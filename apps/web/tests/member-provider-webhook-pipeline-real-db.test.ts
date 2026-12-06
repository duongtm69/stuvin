import { randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Stripe } from '../../../packages/finance/tests/helpers/stripe-sdk'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { PrismaClient, withTenantContext } from '@stuvin/db'

const transport = vi.hoisted(() => ({ stripe: null as unknown as Stripe }))
vi.mock('../../../packages/finance/src/stripe/stripe-client.ts', async (original) => ({
  ...(await original<typeof import('../../../packages/finance/src/stripe/stripe-client.ts')>()),
  getStripeClient: () => transport.stripe,
}))
import { MemberProviderWebhookService, MemberProviderSubscriptionService } from '@stuvin/finance'
import { POST } from '../app/api/webhooks/stripe/member/route'
import { pollAndProcessOutboxEvents } from '../../../services/worker/src/outbox-poller.worker.ts'

const isolated = (() => {
  try {
    const urls = [
      'DATABASE_URL',
      'APP_DATABASE_URL',
      'PLATFORM_DATABASE_URL',
    ].map((key) => new URL(process.env[key] ?? ''))
    return (
      process.env.TEST_USE_APP_ROLE === 'true' &&
      urls.every(
        (u) =>
          ['localhost', '127.0.0.1'].includes(u.hostname) &&
          /^\/stuvin_web_gate_[a-z0-9_]+$/.test(u.pathname) &&
          u.pathname === urls[0]!.pathname,
      ) &&
      urls[1]!.username === 'stuvin_app' &&
      urls[2]!.username === 'stuvin_platform_admin'
    )
  } catch {
    return false
  }
})()

describe.skipIf(!isolated)(
  'Signed member webhook HTTP → PostgreSQL outbox → actual worker → payment/access',
  () => {
    const admin = new PrismaClient({
      datasources: { db: { url: process.env.DATABASE_URL ?? '' } },
    })
    const app = new PrismaClient({
      datasources: { db: { url: process.env.APP_DATABASE_URL ?? '' } },
    })
    const discovery = new PrismaClient({
      datasources: { db: { url: process.env.PLATFORM_DATABASE_URL ?? '' } },
    })
    const suffix = randomUUID().replaceAll('-', ''),
      org = `webhook_${suffix}`,
      orgB = `webhook_b_${suffix}`
    const account = 'acct_WebhookAlpha',
      subId = `sub_${suffix}`,
      invoiceId = `in_${suffix}`,
      intentId = `pi_${suffix}`,
      chargeId = `ch_${suffix}`
    const secret = 'whsec_member_isolated_verification',
      previousSecret = 'whsec_member_previous_verification'
    const envKeys = [
      'STRIPE_SECRET_KEY',
      'STRIPE_MEMBER_WEBHOOK_SECRET',
      'STRIPE_MEMBER_WEBHOOK_PREVIOUS_SECRET',
      'STRIPE_MEMBER_WEBHOOK_MODE',
    ]
    const originalEnv = Object.fromEntries(
      envKeys.map((key) => [key, process.env[key]]),
    )
    const start = Math.floor(Date.now() / 1000) - 86400,
      end = start + 31 * 86400
    const events = new Map<string, Record<string, unknown>>()
    let server: Server,
      service: MemberProviderWebhookService,
      customerId = '',
      subscriptionId = '',
      mappingId = '',
      offeringId = '',
      priceId = ''
    let remoteCalls = 0,
      paymentValid = true,
      refundStatus = 'pending'
    beforeAll(async () => {
      process.env.STRIPE_SECRET_KEY = 'sk_test_isolated_member_webhook'
      process.env.STRIPE_MEMBER_WEBHOOK_SECRET = secret
      process.env.STRIPE_MEMBER_WEBHOOK_MODE = 'test'
      delete process.env.STRIPE_MEMBER_WEBHOOK_PREVIOUS_SECRET
      for (const id of [org, orgB])
        await admin.organization.create({
          data: {
            id,
            slug: id,
            name: 'Webhook verification',
            currency: 'AUD',
            settings: {
              finance: {
                stripeConnectedAccountId:
                  id === org ? account : 'acct_WebhookBeta',
                stripeAccountStatus: 'active',
                chargesEnabled: true,
                payoutsEnabled: true,
              },
            },
          },
        })
      customerId = (
        await admin.customerProfile.create({
          data: { organizationId: org, fullName: 'Webhook member' },
        })
      ).id
      offeringId = (
        await admin.offering.create({
          data: {
            organizationId: org,
            name: 'Verified recurring',
            type: 'MEMBERSHIP',
            status: 'ACTIVE',
            intervalUnit: 'MONTH',
            intervalCount: 1,
            entitlementType: 'CREDIT_BASED',
            creditsPerPeriod: 9,
            rolloverPolicy: 'EXPIRE',
          },
        })
      ).id
      priceId = (
        await admin.offeringPrice.create({
          data: {
            organizationId: org,
            offeringId,
            amount: 150,
            currency: 'AUD',
            effectiveFrom: new Date(0),
            stripePriceId: 'price_Verified',
            stripeAccountId: account,
          },
        })
      ).id
      subscriptionId = (
        await admin.memberSubscription.create({
          data: {
            organizationId: org,
            customerProfileId: customerId,
            offeringId,
            canonicalPriceId: priceId,
            status: 'PENDING',
            billingProvider: 'STRIPE',
            billingExecutionMode: 'PROVIDER_MANAGED',
            collectionMode: 'PROVIDER_SUBSCRIPTION',
            commercialModel: 'CONNECTED_MERCHANT',
            currentPeriodStart: new Date(start * 1000),
            currentPeriodEnd: new Date(end * 1000),
            entitlementType: 'CREDIT_BASED',
            creditsPerPeriod: 9,
          },
        })
      ).id
      mappingId = (
        await admin.memberProviderSubscriptionMapping.create({
          data: {
            organizationId: org,
            memberSubscriptionId: subscriptionId,
            provider: 'STRIPE',
            externalSubscriptionId: subId,
            isAuthoritative: true,
            metadata: {
              stripeAccountId: account,
              externalPriceId: 'price_Verified',
              externalCustomerId: 'cus_WebhookMember',
            },
          },
        })
      ).id
      server = createServer((req, res) => {
        remoteCalls++
        if (req.headers['stripe-account'] !== account) {
          res.statusCode = 403
          res.end(
            JSON.stringify({
              error: {
                message: 'Wrong account',
                type: 'invalid_request_error',
              },
            }),
          )
          return
        }
        res.setHeader('Content-Type', 'application/json')
        const path = (req.url ?? '').split('?')[0]!
        let response: Record<string, unknown> | undefined
        if (path.startsWith('/v1/events/'))
          response = events.get(path.split('/').pop()!)
        if (path === `/v1/subscriptions/${subId}`)
          response = {
            id: subId,
            object: 'subscription',
            customer: 'cus_WebhookMember',
            status: 'active',
            cancel_at_period_end: false,
            current_period_start: start,
            current_period_end: end,
            metadata: {
              organizationId: org,
              memberSubscriptionId: subscriptionId,
              customerProfileId: customerId,
            },
          }
        if (path === `/v1/invoices/${invoiceId}`)
          response = {
            id: invoiceId,
            object: 'invoice',
            subscription: subId,
            customer: 'cus_WebhookMember',
            paid: true,
            status: 'paid',
            paid_out_of_band: false,
            currency: 'aud',
            amount_paid: 15000,
            amount_due: 15000,
            amount_remaining: 0,
            starting_balance: 0,
            ending_balance: 0,
            subtotal: 15000,
            total: 15000,
            status_transitions: { paid_at: start + 100 },
            payment_intent: intentId,
            lines: {
              has_more: false,
              data: [
                {
                  id: 'il_Webhook',
                  type: 'subscription',
                  subscription: subId,
                  price: { id: 'price_Verified' },
                  quantity: 1,
                  proration: false,
                  amount: 15000,
                  tax_amounts: [],
                  discount_amounts: [],
                  period: { start, end },
                },
              ],
            },
          }
        if (path === `/v1/payment_intents/${intentId}`)
          response = {
            id: intentId,
            object: 'payment_intent',
            customer: 'cus_WebhookMember',
            status: paymentValid ? 'succeeded' : 'processing',
            amount_received: paymentValid ? 15000 : 0,
            currency: 'aud',
            latest_charge: chargeId,
          }
        if (path === `/v1/charges/${chargeId}`)
          response = {
            id: chargeId,
            object: 'charge',
            customer: 'cus_WebhookMember',
            payment_intent: intentId,
            paid: true,
            captured: true,
            amount_refunded: 0,
          }
        if (path === '/v1/refunds/re_Webhook')
          response = {
            id: 're_Webhook',
            object: 'refund',
            payment_intent: intentId,
            amount: 15000,
            currency: 'aud',
            status: refundStatus,
            created: Math.floor(Date.now() / 1000),
          }
        if (!response) {
          res.statusCode = 404
          response = {
            error: {
              message: 'Unknown fixture resource',
              type: 'invalid_request_error',
            },
          }
        }
        res.end(JSON.stringify(response))
      })
      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      )
      transport.stripe = new Stripe('sk_test_isolated_member_webhook', {
        apiVersion: '2025-02-24.acacia',
        host: '127.0.0.1',
        port: (server.address() as AddressInfo).port,
        protocol: 'http',
        maxNetworkRetries: 0,
      })
      service = new MemberProviderWebhookService(
        discovery,
        app,
        () => transport.stripe,
      )
    }, 30_000)
    afterAll(async () => {
      const where = { organizationId: { in: [org, orgB] } }
      await admin.outboxEvent.deleteMany({ where })
      await admin.auditLogBusiness.deleteMany({
        where: {
          OR: [
            { organizationId: { in: [org, orgB] } },
            {
              entityId: {
                in: (
                  await admin.memberProviderWebhookEvent.findMany({
                    where: { providerEventId: { contains: suffix } },
                    select: { id: true },
                  })
                ).map((e) => e.id),
              },
            },
          ],
        },
      })
      await admin.memberProviderWebhookEvent.deleteMany({
        where: { OR: [{ providerEventId: { contains: suffix } }, where] },
      })
      await admin.creditLedgerEntry.deleteMany({ where })
      await admin.entitlement.deleteMany({ where })
      await admin.memberSubscriptionPeriod.deleteMany({ where })
      await admin.memberProviderInvoiceSettlement.deleteMany({ where })
      await admin.paymentAllocation.deleteMany({ where })
      await admin.refund.deleteMany({ where })
      await admin.payment.deleteMany({ where })
      await admin.invoice.deleteMany({ where })
      await admin.memberProviderOperation.deleteMany({ where })
      await admin.memberProviderSubscriptionMapping.deleteMany({ where })
      await admin.memberSubscription.deleteMany({ where })
      await admin.offeringPrice.deleteMany({ where })
      await admin.offering.deleteMany({ where })
      await admin.customerProfile.deleteMany({ where })
      await admin.organization.deleteMany({
        where: { id: { in: [org, orgB] } },
      })
      await Promise.all([
        admin.$disconnect(),
        app.$disconnect(),
        discovery.$disconnect(),
      ])
      if (server)
        await new Promise<void>((resolve) => server.close(() => resolve()))
      for (const key of envKeys) {
        if (originalEnv[key] === undefined) delete process.env[key]
        else process.env[key] = originalEnv[key]
      }
    }, 30_000)
    function event(label: string, override: Record<string, unknown> = {}) {
      const value = {
        id: `evt_${label.replaceAll('-', '_')}_${suffix}`,
        object: 'event',
        api_version: '2025-02-24.acacia',
        account,
        created: Math.floor(Date.now() / 1000),
        livemode: false,
        type: 'invoice.paid',
        data: {
          object: {
            id: invoiceId,
            object: 'invoice',
            subscription: subId,
            metadata: { organizationId: orgB },
            customer_email: 'never-store@example.test',
            card: { number: 'never-store-card' },
          },
        },
        ...override,
      }
      events.set(value.id, value)
      return value
    }
    async function post(
      value: Record<string, unknown>,
      signingSecret = secret,
      timestamp = Math.floor(Date.now() / 1000),
      extra: Record<string, string> = {},
    ) {
      const raw = JSON.stringify(value)
      const signature = transport.stripe.webhooks.generateTestHeaderString({
        payload: raw,
        secret: signingSecret,
        timestamp,
      })
      return POST(
        new Request('http://localhost/api/webhooks/stripe/member', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'stripe-signature': signature,
            'x-org-id': orgB,
            ...extra,
          },
          body: raw,
        }) as Parameters<typeof POST>[0],
      )
    }
    const find = (id: string) =>
      admin.memberProviderWebhookEvent.findUniqueOrThrow({
        where: {
          providerAccountId_providerEventId: {
            providerAccountId: account,
            providerEventId: id,
          },
        },
      })
    const poll = () =>
      pollAndProcessOutboxEvents(
        `webhook-worker-${randomUUID()}`,
        50,
        60,
        discovery,
        org,
        service,
      )

    it('rejects wrong/missing/stale signatures and wrong mode before inserting data', async () => {
      const value = event('bad-signature')
      expect((await post(value, 'whsec_wrong')).status).toBe(400)
      expect(
        (await post(value, secret, Math.floor(Date.now() / 1000) - 600)).status,
      ).toBe(400)
      expect(
        (
          await post(value, secret, Math.floor(Date.now() / 1000), {
            'stripe-signature': '',
          })
        ).status,
      ).toBe(400)
      expect((await post(event('wrong-mode', { livemode: true }))).status).toBe(
        400,
      )
      expect(
        await admin.memberProviderWebhookEvent.count({
          where: {
            providerEventId: { in: [value.id, `evt_wrong_mode_${suffix}`] },
          },
        }),
      ).toBe(0)
    })
    it('requires a dedicated member endpoint configuration and does not fall back to Platform signing secret', async () => {
      delete process.env.STRIPE_MEMBER_WEBHOOK_SECRET
      expect((await post(event('unconfigured'))).status).toBe(503)
      process.env.STRIPE_MEMBER_WEBHOOK_SECRET = secret
      const value = event('rotated')
      process.env.STRIPE_MEMBER_WEBHOOK_PREVIOUS_SECRET = previousSecret
      expect((await post(value, previousSecret)).status).toBe(200)
      delete process.env.STRIPE_MEMBER_WEBHOOK_PREVIOUS_SECRET
      expect(
        (await post(event('old-secret-invalid'), previousSecret)).status,
      ).toBe(400)
      await poll()
    })
    it('ACKs only durable event/outbox, ignores forged tenant metadata and stores no PII or card payload', async () => {
      const value = event('durable')
      const before = remoteCalls
      const response = await post(value)
      expect(response.status).toBe(200)
      const saved = await find(value.id)
      expect(saved).toMatchObject({
        organizationId: org,
        processingStatus: 'RECEIVED',
      })
      const dispatch = await admin.outboxEvent.findUniqueOrThrow({
        where: { idempotencyKey: `member-stripe:${saved.id}` },
      })
      expect(dispatch).toMatchObject({
        organizationId: org,
        status: 'PENDING',
        eventType: 'member.stripe_webhook',
      })
      expect(remoteCalls).toBe(before)
      expect(JSON.stringify(saved)).not.toContain('never-store')
      expect(await app.memberProviderWebhookEvent.count()).toBe(0)
      expect(
        await withTenantContext(
          orgB,
          (tx) => tx.memberProviderWebhookEvent.count(),
          app,
        ),
      ).toBe(0)
      const currentPayments = await admin.payment.count({
        where: { organizationId: org },
      })
      const stats = await poll()
      expect(stats.failed).toBe(0)
      expect((await find(value.id)).processingStatus).toBe('PROCESSED')
      expect(
        await admin.payment.count({ where: { organizationId: org } }),
      ).toBe(Math.max(1, currentPayments))
      expect(
        (
          await admin.entitlement.findFirstOrThrow({
            where: { memberSubscriptionId: subscriptionId },
          })
        ).remainingCredits,
      ).toBe(9)
    })
    it('deduplicates twenty signed deliveries into one event and one dispatch', async () => {
      const value = event('duplicate')
      const responses = await Promise.all(
        Array.from({ length: 20 }, () => post(value)),
      )
      expect(responses.every((r) => r.status === 200)).toBe(true)
      const saved = await find(value.id)
      expect(
        await admin.memberProviderWebhookEvent.count({
          where: { providerEventId: value.id },
        }),
      ).toBe(1)
      expect(
        await admin.outboxEvent.count({
          where: { idempotencyKey: `member-stripe:${saved.id}` },
        }),
      ).toBe(1)
      await Promise.all([poll(), poll()])
      expect((await find(value.id)).processingStatus).toBe('PROCESSED')
      expect(
        await admin.payment.count({
          where: { organizationId: org, amount: { gt: 0 } },
        }),
      ).toBe(1)
      expect(
        await admin.creditLedgerEntry.count({
          where: { organizationId: org, type: 'CREDIT_GRANTED' },
        }),
      ).toBe(1)
    }, 30_000)
    it('retains an unmapped signed event and dispatches it after the server mapping arrives', async () => {
      await admin.memberProviderSubscriptionMapping.update({
        where: { id: mappingId },
        data: { isAuthoritative: false },
      })
      const value = event('mapping-late')
      const response = await post(value)
      expect(response.status).toBe(200)
      const saved = await find(value.id)
      expect(saved).toMatchObject({
        organizationId: null,
        processingStatus: 'WAITING_MAPPING',
      })
      expect(
        await admin.outboxEvent.count({ where: { aggregateId: saved.id } }),
      ).toBe(0)
      await admin.memberProviderSubscriptionMapping.update({
        where: { id: mappingId },
        data: { isAuthoritative: true },
      })
      await Promise.all([service.recoverWaiting(), service.recoverWaiting()])
      expect(await find(value.id)).toMatchObject({
        organizationId: org,
        processingStatus: 'RECEIVED',
      })
      expect(
        await admin.outboxEvent.count({ where: { aggregateId: saved.id } }),
      ).toBe(1)
      await poll()
      expect((await find(value.id)).processingStatus).toBe('PROCESSED')
    })
    it('quarantines mismatched account events and never routes them to another studio', async () => {
      const value = event('account-mismatch', { account: 'acct_WebhookBeta' })
      expect((await post(value)).status).toBe(200)
      const saved = await admin.memberProviderWebhookEvent.findFirstOrThrow({
        where: { providerEventId: value.id },
      })
      expect(saved).toMatchObject({
        organizationId: null,
        processingStatus: 'WAITING_MAPPING',
      })
      expect(
        await admin.outboxEvent.count({ where: { aggregateId: saved.id } }),
      ).toBe(0)
      await expect(service.process(orgB, saved.id)).rejects.toMatchObject({
        code: 'MEMBER_WEBHOOK_NOT_FOUND',
      })
    })
    it('rejects conflicting signed event identities, ignores unsupported types and quarantines incompatible API versions', async () => {
      const value = event('identity-conflict')
      expect((await post(value)).status).toBe(200)
      expect(
        (await post({ ...value, type: 'invoice.payment_failed' })).status,
      ).toBe(409)
      const ignored = event('unsupported', {
        type: 'customer.created',
        data: {
          object: {
            id: 'cus_Other',
            object: 'customer',
            email: 'never-store@example.test',
          },
        },
      })
      expect((await post(ignored)).status).toBe(200)
      expect((await find(ignored.id)).processingStatus).toBe('IGNORED')
      const version = event('new-version', { api_version: '2026-01-01.new' })
      expect((await post(version)).status).toBe(200)
      expect(await find(version.id)).toMatchObject({
        processingStatus: 'DEAD_LETTER',
        lastErrorCode: 'PROVIDER_API_VERSION_UNSUPPORTED',
      })
      await poll()
    })
    it('limits the streamed body even without Content-Length and rejects unsupported encoding', async () => {
      const response = await POST(
        new Request('http://localhost/api/webhooks/stripe/member', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: 'x'.repeat(256 * 1024 + 1),
        }) as Parameters<typeof POST>[0],
      )
      expect(response.status).toBe(413)
      expect(
        (
          await post(
            event('compressed'),
            secret,
            Math.floor(Date.now() / 1000),
            { 'content-encoding': 'gzip' },
          )
        ).status,
      ).toBe(415)
    })
    it('retries safely, reaches dead letter, and records an audited replay without duplicate payment/access', async () => {
      const value = event('replay')
      await post(value)
      const saved = await find(value.id)
      paymentValid = false
      for (let attempt = 1; attempt <= 5; attempt++) {
        await admin.outboxEvent.update({
          where: { idempotencyKey: `member-stripe:${saved.id}` },
          data: { nextAttemptAt: null },
        })
        expect((await poll()).failed).toBe(1)
        const status = attempt < 5 ? 'RETRY' : 'DEAD_LETTER'
        expect((await find(value.id)).processingStatus).toBe(status)
        expect(
          (
            await admin.outboxEvent.findUniqueOrThrow({
              where: { idempotencyKey: `member-stripe:${saved.id}` },
            })
          ).status,
        ).toBe(status)
      }
      paymentValid = true
      await service.replay(
        org,
        saved.id,
        'operator-verification',
        'Provider payment was reconciled',
      )
      expect((await poll()).failed).toBe(0)
      expect((await find(value.id)).processingStatus).toBe('PROCESSED')
      expect(
        await admin.auditLogBusiness.count({
          where: {
            organizationId: org,
            entityId: saved.id,
            action: 'member_provider_webhook_replay_requested',
          },
        }),
      ).toBe(1)
      expect(
        await admin.payment.count({
          where: { organizationId: org, amount: { gt: 0 } },
        }),
      ).toBe(1)
      expect(
        await admin.creditLedgerEntry.count({
          where: { organizationId: org, type: 'CREDIT_GRANTED' },
        }),
      ).toBe(1)
      await expect(
        service.replay(orgB, saved.id, 'operator', 'Forbidden studio'),
      ).rejects.toMatchObject({ code: 'MEMBER_WEBHOOK_NOT_FOUND' })
    }, 30_000)
    it('does not ACK or keep a partial inbox record if the outbox insert fails', async () => {
      const value = event('atomic-dispatch')
      const functionName = `webhook_fail_${suffix}`,
        triggerName = `webhook_fail_trigger_${suffix}`
      await admin.$executeRawUnsafe(
        `CREATE FUNCTION ${functionName}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId" = '${org}' AND NEW."eventType" = 'member.stripe_webhook' THEN RAISE EXCEPTION 'isolated outbox failure'; END IF; RETURN NEW; END $$`,
      )
      await admin.$executeRawUnsafe(
        `CREATE TRIGGER ${triggerName} BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION ${functionName}()`,
      )
      try {
        expect((await post(value)).status).toBe(503)
        expect(
          await admin.memberProviderWebhookEvent.count({
            where: { providerEventId: value.id },
          }),
        ).toBe(0)
      } finally {
        await admin.$executeRawUnsafe(
          `DROP TRIGGER IF EXISTS ${triggerName} ON outbox_events`,
        )
        await admin.$executeRawUnsafe(
          `DROP FUNCTION IF EXISTS ${functionName}()`,
        )
      }
      expect((await post(value)).status).toBe(200)
      expect((await poll()).failed).toBe(0)
    })
    it('quarantines unmapped events beyond the provider retrieval window without guessing a studio', async () => {
      const value = event('too-old', {
        account: 'acct_UnknownWebhook',
        created: Math.floor(Date.now() / 1000) - 31 * 86400,
      })
      expect((await post(value)).status).toBe(200)
      await service.recoverWaiting()
      const saved = await admin.memberProviderWebhookEvent.findFirstOrThrow({
        where: { providerEventId: value.id },
      })
      expect(saved).toMatchObject({
        organizationId: null,
        processingStatus: 'DEAD_LETTER',
        lastErrorCode: 'PROVIDER_EVENT_RETRIEVAL_WINDOW_EXPIRED',
      })
      expect(
        await admin.outboxEvent.count({ where: { aggregateId: saved.id } }),
      ).toBe(0)
    })
    it('rechecks test/live mode against the provider before applying a saved event', async () => {
      const value = event('provider-mode-change')
      await post(value)
      events.get(value.id)!.livemode = true
      expect((await poll()).failed).toBe(1)
      const saved = await find(value.id)
      expect(saved).toMatchObject({
        processingStatus: 'RETRY',
        lastErrorCode: 'PROVIDER_EVENT_INVALID',
      })
      events.get(value.id)!.livemode = false
      await admin.outboxEvent.update({
        where: { idempotencyKey: `member-stripe:${saved.id}` },
        data: { nextAttemptAt: null },
      })
      expect((await poll()).failed).toBe(0)
    })
    it('replays after a crash between financial commit and marking the inbox processed without repeating money or credits', async () => {
      const value = event('crash-after-finance')
      await post(value)
      const saved = await find(value.id)
      await new MemberProviderSubscriptionService(
        app,
        () => transport.stripe,
      ).handleProviderWebhook({
        organizationId: org,
        id: value.id,
        type: value.type,
        providerAccountId: account,
        externalSubscriptionId: subId,
        expectedLivemode: false,
      })
      expect((await find(value.id)).processingStatus).toBe('RECEIVED')
      const before = await admin.payment.count({
        where: { organizationId: org },
      })
      await poll()
      expect((await find(value.id)).processingStatus).toBe('PROCESSED')
      expect(
        await admin.payment.count({ where: { organizationId: org } }),
      ).toBe(before)
      expect(
        await admin.creditLedgerEntry.count({
          where: { organizationId: org, type: 'CREDIT_GRANTED' },
        }),
      ).toBe(1)
      expect(
        await admin.outboxEvent.count({
          where: { aggregateId: saved.id, status: 'PROCESSED' },
        }),
      ).toBe(1)
    })
    it('records refund.updated only after provider settlement and compensates the original payment once', async () => {
      const make = (label: string, type: string) =>
        event(label, {
          type,
          data: {
            object: {
              id: 're_Webhook',
              object: 'refund',
              payment_intent: intentId,
            },
          },
        })
      const pending = make('refund-pending', 'refund.created')
      await post(pending)
      await poll()
      expect((await find(pending.id)).outcome).toBe('REFUND_NOT_SETTLED')
      expect(await admin.refund.count({ where: { organizationId: org } })).toBe(
        0,
      )
      refundStatus = 'succeeded'
      const paid = make('refund-paid', 'refund.updated')
      await post(paid)
      await Promise.all([poll(), poll()])
      expect((await find(paid.id)).outcome).toBe('REFUND_RECORDED')
      expect(await admin.refund.count({ where: { organizationId: org } })).toBe(
        1,
      )
      expect(
        (
          await admin.payment.aggregate({
            where: { organizationId: org },
            _sum: { amount: true },
          })
        )._sum.amount?.toString(),
      ).toBe('0')
      expect(
        (
          await admin.entitlement.findFirstOrThrow({
            where: { memberSubscriptionId: subscriptionId },
          })
        ).status,
      ).toBe('REVOKED')
    }, 30_000)
  },
)
