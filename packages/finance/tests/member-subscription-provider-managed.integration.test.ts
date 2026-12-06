/** PostgreSQL app role + real Stripe SDK against an isolated HTTP contract fixture.
 * This suite does not certify a live Stripe account or production deployment.
 */
import { createHash, randomUUID } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import Stripe from 'stripe'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Prisma, PrismaClient, withTenantContext } from '@stuvin/db'
import {
  MemberProviderCustomerService,
  MemberProviderSubscriptionService,
} from '../src/subscription/member-provider-subscription.service.ts'
import { MemberStripeCommands } from '../src/subscription/member-stripe-commands.service.ts'
import { MemberSubscriptionService } from '../src/subscription/member-subscription.service.ts'

const isolated = (() => {
  try {
    const urls = [
      new URL(process.env.DATABASE_URL ?? ''),
      new URL(process.env.APP_DATABASE_URL ?? ''),
    ]
    return (
      process.env.TEST_USE_APP_ROLE === 'true' &&
      urls.every(
        (u) =>
          ['localhost', '127.0.0.1'].includes(u.hostname) &&
          /^\/stuvin_web_gate_[a-z0-9_]+$/.test(u.pathname),
      ) &&
      urls[0]!.pathname === urls[1]!.pathname &&
      urls[1]!.username === 'stuvin_app'
    )
  } catch {
    return false
  }
})()

describe.skipIf(!isolated)(
  'Member recurring commands: PostgreSQL/RLS and Stripe HTTP protocol',
  () => {
    const admin = new PrismaClient({
      datasources: { db: { url: process.env.DATABASE_URL ?? '' } },
    })
    const app = new PrismaClient({
      datasources: { db: { url: process.env.APP_DATABASE_URL ?? '' } },
    })
    const suffix = randomUUID().replaceAll('-', '')
    const org = `member_stripe_${suffix}`,
      orgB = `member_stripe_b_${suffix}`
    const account = 'acct_StudioAlpha'
    let profile = '',
      profileB = '',
      offering = '',
      price = '',
      secondProfile = ''
    let upgradeOffering = '',
      upgradePrice = '',
      downgradeOffering = '',
      downgradePrice = ''
    let server: Server,
      service: MemberProviderSubscriptionService,
      customers: MemberProviderCustomerService,
      commands: MemberStripeCommands
    const requests: {
      method: string
      path: string
      account: string
      key: string
      body: URLSearchParams
    }[] = []
    const responses = new Map<string, Record<string, unknown>>()
    const lostResponses = new Set<string>()
    const remoteCustomers = new Map<string, Record<string, unknown>>()
    const remoteSubscriptions = new Map<string, Record<string, unknown>>()
    const remoteEvents = new Map<string, Record<string, unknown>>()
    const remoteInvoices = new Map<string, Record<string, unknown>>()
    const remotePayments = new Map<string, Record<string, unknown>>()
    const remoteCharges = new Map<string, Record<string, unknown>>()
    const remoteRefunds = new Map<string, Record<string, unknown>>()
    const nativeRefundLockTasks = new Set<Promise<unknown>>()
    const remoteSchedules = new Map<string, Record<string, unknown>>()
    const pendingChanges = new Map<
      string,
      { price: string; start: number; end: number; invoiceId: string }
    >()
    let requirePlanAction = false,
      dropPlanResponse = false,
      dropScheduleResponse = false,
      dropScheduleUpdateResponse = false
    let priceMinor = 15000,
      methodOwner: string | null = null,
      dropSubscription = false,
      dropCustomer = false,
      dropCancellation = false
    // Keep the declared provider fixture current without changing the runtime
    // clock or replacing calendar billing boundaries with 30-day arithmetic.
    const fixtureMonth = new Date()
    const monthBoundary = (offset: number) => Math.floor(Date.UTC(
      fixtureMonth.getUTCFullYear(), fixtureMonth.getUTCMonth() + offset, 1,
    ) / 1000)
    const periodStart = monthBoundary(0), periodEnd = monthBoundary(1), nextPeriodEnd = monthBoundary(2)
    const context = <T>(fn: Parameters<typeof withTenantContext<T>>[1]) =>
      withTenantContext(org, fn, app)
    const input = (key: string) => ({
      organizationId: org,
      customerProfileId: profile,
      offeringId: offering,
      priceId: price,
      businessOperationId: key,
    })
    function phase(priceId: string, start: number, end: number) {
      return {
        items: [
          {
            price: priceId,
            quantity: 1,
            tax_rates: [{ id: 'txr_Existing' }],
            discounts: [],
            billing_thresholds: null,
          },
        ],
        start_date: start,
        end_date: end,
        application_fee_percent: null,
        automatic_tax: { enabled: false, liability: null },
        billing_cycle_anchor: 'automatic',
        billing_thresholds: null,
        collection_method: 'charge_automatically',
        coupon: null,
        currency: 'aud',
        default_payment_method: null,
        default_tax_rates: [],
        description: 'Preserved studio billing',
        discounts: [
          { discount: 'di_Existing', coupon: null, promotion_code: null },
        ],
        invoice_settings: {
          account_tax_ids: ['txi_Existing'],
          days_until_due: null,
          issuer: { type: 'self' },
        },
        metadata: { retained: 'true' },
        on_behalf_of: null,
        proration_behavior: 'none',
        transfer_data: null,
        trial_end: null,
        add_invoice_items: [],
      }
    }
    function planInvoice(subId: string, targetPrice: string) {
      const remote = remoteSubscriptions.get(subId)!
      const oldItem = (
        remote.items as {
          data: { id: string; price: { id: string }; quantity: number }[]
        }
      ).data[0]!
      const start = Math.floor(Date.now() / 1000),
        endDate = new Date(start * 1000)
      endDate.setUTCMonth(endDate.getUTCMonth() + 1)
      const end = Math.floor(endDate.getTime() / 1000)
      const key = `${subId}Plan${remoteInvoices.size}`
      const fullAmount = targetPrice === 'price_Upgrade' ? 30000 : 5000,
        total = fullAmount - 7500
      const invoiceId = `in_${key}`,
        paymentId = `pi_${key}`
      const paid = !requirePlanAction
      const cash = Math.max(0, total)
      const line = (
        id: string,
        priceId: string,
        amount: number,
        proration: boolean,
        lineEnd: number,
      ) => ({
        id,
        type: proration ? 'invoiceitem' : 'subscription',
        subscription: subId,
        price: { id: priceId },
        amount,
        tax_amounts: [],
        discount_amounts: [],
        quantity: 1,
        proration,
        period: { start, end: lineEnd },
      })
      remoteInvoices.set(invoiceId, {
        id: invoiceId,
        object: 'invoice',
        subscription: subId,
        customer: remote.customer,
        currency: 'aud',
        paid_out_of_band: false,
        starting_balance: 0,
        ending_balance: paid ? Math.min(total, 0) : null,
        subtotal: total,
        total,
        amount_due: cash,
        amount_paid: paid ? cash : 0,
        amount_remaining: paid ? 0 : cash,
        paid,
        status: paid ? 'paid' : 'open',
        status_transitions: { paid_at: paid ? start : null },
        payment_intent: cash > 0 ? paymentId : null,
        lines: {
          has_more: false,
          data: [
            line(`il_${key}new`, targetPrice, fullAmount, false, end),
            line(
              `il_${key}old`,
              oldItem.price.id,
              -7500,
              true,
              Number(remote.current_period_end),
            ),
          ],
        },
      })
      if (cash > 0) {
        remotePayments.set(paymentId, {
          id: paymentId,
          object: 'payment_intent',
          customer: remote.customer,
          amount_received: paid ? cash : 0,
          currency: 'aud',
          status: paid ? 'succeeded' : 'requires_action',
          latest_charge: `ch_${key}`,
        })
        remoteCharges.set(`ch_${key}`, {
          id: `ch_${key}`,
          object: 'charge',
          paid,
          captured: paid,
          amount_refunded: 0,
          payment_intent: paymentId,
          customer: remote.customer,
        })
      }
      pendingChanges.set(subId, { price: targetPrice, start, end, invoiceId })
      return { invoiceId, start, end, oldItem, paid }
    }
    function invoiceEvent(subId: string, invoiceId: string, eventId: string) {
      remoteEvents.set(eventId, {
        id: eventId,
        object: 'event',
        type: 'invoice.paid',
        account,
        created: Math.floor(Date.now() / 1000),
        data: {
          object: { id: invoiceId, object: 'invoice', subscription: subId },
        },
      })
      return {
        organizationId: org,
        id: eventId,
        type: 'invoice.paid',
        providerAccountId: account,
        externalSubscriptionId: subId,
      }
    }
    function payPending(subId: string) {
      const pending = pendingChanges.get(subId)!,
        remote = remoteSubscriptions.get(subId)!,
        invoice = remoteInvoices.get(pending.invoiceId)!
      invoice.paid = true
      invoice.status = 'paid'
      invoice.amount_paid = invoice.amount_due
      invoice.amount_remaining = 0
      invoice.ending_balance = Math.min(0, Number(invoice.total))
      invoice.status_transitions = { paid_at: Math.floor(Date.now() / 1000) }
      const payment = remotePayments.get(String(invoice.payment_intent))
      if (payment) {
        payment.status = 'succeeded'
        payment.amount_received = invoice.amount_paid
        const charge = remoteCharges.get(String(payment.latest_charge))!
        charge.paid = true
        charge.captured = true
      }
      const item = (remote.items as { data: { id: string }[] }).data[0]!
      remote.items = {
        has_more: false,
        data: [{ id: item.id, quantity: 1, price: { id: pending.price } }],
      }
      remote.current_period_start = pending.start
      remote.current_period_end = pending.end
      remote.pending_update = null
    }
    beforeAll(async () => {
      server = createServer(async (req, res) => {
        let raw = ''
        for await (const chunk of req) raw += chunk
        const method = req.method ?? 'GET',
          path = (req.url ?? '').split('?')[0]!,
          body = new URLSearchParams(raw)
        const key = String(req.headers['idempotency-key'] ?? ''),
          requestAccount = String(req.headers['stripe-account'] ?? '')
        requests.push({ method, path, account: requestAccount, key, body })
        const cacheKey = `${method}:${path}:${requestAccount}:${key}`
        const send = (json: Record<string, unknown>) => {
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(json))
        }
        if (requestAccount !== account) {
          res.statusCode = 403
          return send({
            error: {
              type: 'invalid_request_error',
              message: 'Wrong connected account',
            },
          })
        }
        if (key && responses.has(cacheKey)) {
          // stripe-node retries one connection reset even with maxNetworkRetries=0.
          if (lostResponses.delete(cacheKey)) {
            req.socket.destroy()
            return
          }
          return send(responses.get(cacheKey)!)
        }
        let result: Record<string, unknown>
        if (path === '/v1/customers' && method === 'POST') {
          result = {
            id: `cus_${remoteCustomers.size + 1}`,
            object: 'customer',
            name: body.get('name'),
            email: body.get('email'),
            metadata: {
              organizationId: body.get('metadata[organizationId]'),
              customerProfileId: body.get('metadata[customerProfileId]'),
              domain: 'MEMBER',
            },
          }
          remoteCustomers.set(String(result.id), result)
        } else if (path.startsWith('/v1/customers/') && method === 'GET') {
          result = remoteCustomers.get(path.split('/').pop()!) ?? {
            deleted: true,
          }
        } else if (path.startsWith('/v1/prices/') && method === 'GET') {
          const id = path.split('/').pop()!
          result = {
            id,
            object: 'price',
            active: true,
            billing_scheme: 'per_unit',
            transform_quantity: null,
            currency: 'aud',
            unit_amount:
              id === 'price_Upgrade'
                ? 30000
                : id === 'price_Downgrade'
                  ? 5000
                  : priceMinor,
            type: 'recurring',
            recurring: {
              interval: 'month',
              interval_count: 1,
              usage_type: 'licensed',
            },
          }
        } else if (
          path.startsWith('/v1/payment_methods/') &&
          method === 'GET'
        ) {
          result = {
            id: path.split('/').pop(),
            object: 'payment_method',
            customer: methodOwner,
          }
        } else if (path === '/v1/subscriptions' && method === 'POST') {
          result = {
            id: `sub_${remoteSubscriptions.size + 1}`,
            object: 'subscription',
            customer: body.get('customer'),
            status: 'incomplete',
            current_period_start: periodStart,
            current_period_end: periodEnd,
            cancel_at_period_end: false,
            canceled_at: null,
            collection_method: 'charge_automatically',
            pending_update: null,
            schedule: null,
            pause_collection: null,
            items: {
              has_more: false,
              data: [
                {
                  id: `si_${remoteSubscriptions.size + 1}`,
                  price: { id: body.get('items[0][price]') },
                  quantity: 1,
                },
              ],
            },
            metadata: {
              organizationId: body.get('metadata[organizationId]'),
              customerProfileId: body.get('metadata[customerProfileId]'),
              memberSubscriptionId: body.get('metadata[memberSubscriptionId]'),
            },
          }
          remoteSubscriptions.set(String(result.id), result)
        } else if (path.startsWith('/v1/events/')) {
          const event = remoteEvents.get(path.split('/').pop()!)
          if (!event) {
            res.statusCode = 404
            return send({
              error: {
                type: 'invalid_request_error',
                message: 'Unknown event',
              },
            })
          }
          result = event
        } else if (path.startsWith('/v1/invoices/')) {
          const parts = path.split('/'),
            invoiceId = parts[3]!
          result = remoteInvoices.get(invoiceId)!
          if (parts[4] === 'void') {
            result.status = 'void'
            result.paid = false
            result.amount_remaining = 0
            remoteSubscriptions.get(
              String(result.subscription),
            )!.pending_update = null
          }
        } else if (path.startsWith('/v1/payment_intents/')) {
          result = remotePayments.get(path.split('/').pop()!)!
        } else if (path.startsWith('/v1/charges/')) {
          result = remoteCharges.get(path.split('/').pop()!)!
        } else if (path.startsWith('/v1/refunds/')) {
          result = remoteRefunds.get(path.split('/').pop()!)!
        } else if (path === '/v1/subscription_schedules' && method === 'POST') {
          const subId = body.get('from_subscription')!,
            remote = remoteSubscriptions.get(subId)!
          const item = (remote.items as { data: { price: { id: string } }[] })
            .data[0]!
          result = {
            id: `sub_sched_${remoteSchedules.size + 1}`,
            object: 'subscription_schedule',
            subscription: subId,
            status: 'active',
            current_phase: {
              start_date: remote.current_period_start,
              end_date: remote.current_period_end,
            },
            phases: [
              phase(
                item.price.id,
                Number(remote.current_period_start),
                Number(remote.current_period_end),
              ),
            ],
            end_behavior: 'release',
            metadata: {},
          }
          remoteSchedules.set(String(result.id), result)
          remote.schedule = result.id
        } else if (path.startsWith('/v1/subscription_schedules/')) {
          const parts = path.split('/'),
            id = parts[3]!,
            current = remoteSchedules.get(id)!
          result = { ...current }
          if (parts[4] === 'release') {
            result.status = 'released'
            remoteSubscriptions.get(String(current.subscription))!.schedule =
              null
          } else if (method === 'POST') {
            const previousPhase = (
              current.phases as Record<string, unknown>[]
            )[0]!
            const nextStart = Number(body.get('phases[1][start_date]')),
              end = new Date(nextStart * 1000)
            end.setUTCMonth(end.getUTCMonth() + 1)
            result.phases = [
              previousPhase,
              phase(
                body.get('phases[1][items][0][price]')!,
                nextStart,
                Math.floor(end.getTime() / 1000),
              ),
            ]
            result.end_behavior = body.get('end_behavior')
            result.metadata = {
              organizationId: body.get('metadata[organizationId]'),
              memberSubscriptionId: body.get('metadata[memberSubscriptionId]'),
              operationId: body.get('metadata[operationId]'),
            }
          }
          remoteSchedules.set(id, result)
        } else if (path.startsWith('/v1/subscriptions/')) {
          const id = path.split('/').pop()!
          const current = remoteSubscriptions.get(id)
          if (!current) {
            res.statusCode = 404
            return send({
              error: {
                type: 'invalid_request_error',
                message: 'Unknown subscription',
              },
            })
          }
          result = { ...current }
          if (method === 'DELETE') {
            result.status = 'canceled'
            result.canceled_at = Math.floor(Date.now() / 1000)
            result.cancel_at_period_end = false
          }
          if (method === 'POST' && body.has('cancel_at_period_end'))
            result.cancel_at_period_end =
              body.get('cancel_at_period_end') === 'true'
          if (method === 'POST' && body.has('items[0][price]')) {
            const change = planInvoice(id, body.get('items[0][price]')!)
            result.latest_invoice = change.invoiceId
            if (change.paid) {
              result.items = {
                has_more: false,
                data: [
                  {
                    id: change.oldItem.id,
                    quantity: 1,
                    price: { id: body.get('items[0][price]') },
                  },
                ],
              }
              result.current_period_start = change.start
              result.current_period_end = change.end
              result.pending_update = null
            } else {
              result.pending_update = {
                expires_at: Math.floor(Date.now() / 1000) + 23 * 3600,
                subscription_items: [
                  { id: change.oldItem.id, price: body.get('items[0][price]') },
                ],
              }
            }
          }
          remoteSubscriptions.set(id, result)
        } else {
          res.statusCode = 404
          return send({
            error: {
              type: 'invalid_request_error',
              message: `Unexpected ${method} ${path}`,
            },
          })
        }
        if (key) responses.set(cacheKey, structuredClone(result))
        if (
          (dropSubscription && path === '/v1/subscriptions') ||
          (dropCustomer && path === '/v1/customers') ||
          (dropCancellation && method === 'DELETE') ||
          (dropPlanResponse && body.has('items[0][price]')) ||
          (dropScheduleResponse && path === '/v1/subscription_schedules') ||
          (dropScheduleUpdateResponse &&
            path.startsWith('/v1/subscription_schedules/') &&
            body.has('phases[1][start_date]'))
        ) {
          dropSubscription = false
          dropCustomer = false
          dropCancellation = false
          dropPlanResponse = false
          dropScheduleResponse = false
          dropScheduleUpdateResponse = false
          lostResponses.add(cacheKey)
          req.socket.destroy()
          return
        }
        send(result)
      })
      await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve),
      )
      const stripe = new Stripe('sk_test_isolated_http_fixture', {
        apiVersion: '2025-02-24.acacia',
        host: '127.0.0.1',
        port: (server.address() as AddressInfo).port,
        protocol: 'http',
        maxNetworkRetries: 0,
      })
      service = new MemberProviderSubscriptionService(app, () => stripe)
      customers = new MemberProviderCustomerService(app, () => stripe)
      commands = new MemberStripeCommands(app, () => stripe)
      for (const id of [org, orgB])
        await admin.organization.create({
          data: {
            id,
            slug: id,
            name: 'Member protocol verification',
            currency: 'AUD',
            country: 'AU',
            settings: {
              finance: {
                stripeConnectedAccountId:
                  id === org ? account : 'acct_StudioBeta',
                stripeAccountStatus: 'active',
                chargesEnabled: true,
                payoutsEnabled: true,
              },
            },
          },
        })
      profile = (
        await admin.customerProfile.create({
          data: {
            organizationId: org,
            fullName: 'Member Alpha',
            email: 'member@example.test',
          },
        })
      ).id
      secondProfile = (
        await admin.customerProfile.create({
          data: { organizationId: org, fullName: 'Member Retry' },
        })
      ).id
      profileB = (
        await admin.customerProfile.create({
          data: { organizationId: orgB, fullName: 'Member Beta' },
        })
      ).id
      offering = (
        await admin.offering.create({
          data: {
            organizationId: org,
            name: 'Monthly real catalog',
            type: 'MEMBERSHIP',
            status: 'ACTIVE',
            intervalUnit: 'MONTH',
            intervalCount: 1,
            entitlementType: 'CREDIT_BASED',
            creditsPerPeriod: 7,
            rolloverPolicy: 'EXPIRE',
          },
        })
      ).id
      price = (
        await admin.offeringPrice.create({
          data: {
            organizationId: org,
            offeringId: offering,
            amount: 150,
            currency: 'AUD',
            effectiveFrom: new Date(0),
            stripePriceId: 'price_Alpha',
            stripeAccountId: account,
          },
        })
      ).id
      for (const [name, externalId, amount, credits] of [
        ['Upgrade', 'price_Upgrade', 300, 11],
        ['Downgrade', 'price_Downgrade', 50, 2],
      ] as const) {
        const targetOffering = await admin.offering.create({
          data: {
            organizationId: org,
            name,
            type: 'MEMBERSHIP',
            status: 'ACTIVE',
            intervalUnit: 'MONTH',
            intervalCount: 1,
            entitlementType: 'CREDIT_BASED',
            creditsPerPeriod: credits,
            rolloverPolicy: 'EXPIRE',
          },
        })
        const targetPrice = await admin.offeringPrice.create({
          data: {
            organizationId: org,
            offeringId: targetOffering.id,
            amount,
            currency: 'AUD',
            effectiveFrom: new Date(0),
            stripePriceId: externalId,
            stripeAccountId: account,
          },
        })
        if (name === 'Upgrade') {
          upgradeOffering = targetOffering.id
          upgradePrice = targetPrice.id
        } else {
          downgradeOffering = targetOffering.id
          downgradePrice = targetPrice.id
        }
      }
    }, 30_000)
    afterAll(async () => {
      await Promise.allSettled([...nativeRefundLockTasks])
      const where = { organizationId: { in: [org, orgB] } }
      await admin.auditLogBusiness.deleteMany({ where })
      await admin.creditLedgerEntry.deleteMany({ where })
      await admin.outboxEvent.deleteMany({ where })
      await admin.entitlement.deleteMany({ where })
      await admin.memberSubscriptionPeriod.deleteMany({ where })
      await admin.memberProviderInvoiceSettlement.deleteMany({ where })
      await admin.paymentAllocation.deleteMany({ where })
      await admin.refund.deleteMany({ where })
      await admin.payment.deleteMany({ where })
      await admin.invoice.deleteMany({ where })
      await admin.memberProviderSubscriptionMapping.deleteMany({ where })
      await admin.memberSubscription.deleteMany({ where })
      await admin.memberProviderOperation.deleteMany({ where })
      await admin.providerCustomerMapping.deleteMany({
        where: { entityId: { in: [profile, profileB, secondProfile] } },
      })
      await admin.offeringPrice.deleteMany({ where })
      await admin.offering.deleteMany({ where })
      await admin.customerProfile.deleteMany({ where })
      await admin.organization.deleteMany({
        where: { id: { in: [org, orgB] } },
      })
      await Promise.all([admin.$disconnect(), app.$disconnect()])
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }, 30_000)

    it('rejects cross-tenant members and a forged merchant before creating provider customers', async () => {
      await expect(
        customers.getOrCreateMemberCustomer({
          organizationId: org,
          customerProfileId: profileB,
        }),
      ).rejects.toMatchObject({ code: 'CROSS_TENANT_CUSTOMER_VIOLATION' })
      await expect(
        service.createProviderManagedSubscription({
          ...input('forged'),
          requestedStripeAccountId: 'acct_StudioBeta',
        }),
      ).rejects.toMatchObject({ code: 'MERCHANT_BOUNDARY_VIOLATION' })
      expect(remoteCustomers.size).toBe(0)
    })
    it('serializes eight customer requests and stores only the actual provider ID and account', async () => {
      const records = await Promise.all(
        Array.from({ length: 8 }, () =>
          customers.getOrCreateMemberCustomer({
            organizationId: org,
            customerProfileId: profile,
          }),
        ),
      )
      expect(new Set(records.map((r) => r.id)).size).toBe(1)
      expect(records[0]!.externalCustomerId).toBe('cus_1')
      expect(records[0]!.metadata).toMatchObject({
        organizationId: org,
        stripeAccountId: account,
      })
      expect(
        requests.filter(
          (r) => r.method === 'POST' && r.path === '/v1/customers',
        ),
      ).toHaveLength(1)
      expect(await app.memberProviderOperation.count()).toBe(0)
      expect(
        await withTenantContext(
          orgB,
          (tx) => tx.memberProviderOperation.count(),
          app,
        ),
      ).toBe(0)
    }, 30_000)
    it('rejects absent and mismatched canonical price mappings without creating a subscription', async () => {
      await admin.offeringPrice.update({
        where: { id: price },
        data: { stripePriceId: null, stripeAccountId: null },
      })
      await expect(
        service.createProviderManagedSubscription(input('no-price')),
      ).rejects.toMatchObject({ code: 'PROVIDER_PRICE_MAPPING_REQUIRED' })
      await admin.offeringPrice.update({
        where: { id: price },
        data: { stripePriceId: 'price_Alpha', stripeAccountId: account },
      })
      priceMinor = 14999
      await expect(
        service.createProviderManagedSubscription(input('wrong-price')),
      ).rejects.toMatchObject({ code: 'PROVIDER_PRICE_MISMATCH' })
      priceMinor = 15000
      expect(remoteSubscriptions.size).toBe(0)
    })
    it('requires a recurring interval and explicit credit configuration from the catalog', async () => {
      await admin.offering.update({
        where: { id: offering },
        data: { intervalUnit: null },
      })
      await expect(commands.price(org, offering, price)).rejects.toMatchObject({
        code: 'BILLING_INTERVAL_REQUIRED',
      })
      await admin.offering.update({
        where: { id: offering },
        data: { intervalUnit: 'MONTH', creditsPerPeriod: null },
      })
      await expect(commands.price(org, offering, price)).rejects.toMatchObject({
        code: 'ENTITLEMENT_CONFIGURATION_REQUIRED',
      })
      await admin.offering.update({
        where: { id: offering },
        data: { creditsPerPeriod: 7 },
      })
    })
    it('rejects raw cards, unattached methods and methods belonging to another customer', async () => {
      await expect(
        service.createProviderManagedSubscription({
          ...input('raw'),
          paymentMethodToken: '4242424242424242',
        }),
      ).rejects.toMatchObject({ code: 'INVALID_PAYMENT_METHOD' })
      for (const owner of [null, 'cus_someoneElse']) {
        methodOwner = owner
        await expect(
          service.createProviderManagedSubscription({
            ...input(`invalid-method-${String(owner)}`),
            paymentMethodToken: 'pm_Alpha',
          }),
        ).rejects.toMatchObject({ code: 'INVALID_PAYMENT_METHOD' })
      }
      expect(remoteSubscriptions.size).toBe(0)
    })
    it('creates one real provider subscription under twelve retries and grants no unpaid access', async () => {
      methodOwner = 'cus_1'
      const results = await Promise.all(
        Array.from({ length: 12 }, () =>
          service.createProviderManagedSubscription({
            ...input('create-12'),
            paymentMethodToken: 'pm_Alpha',
          }),
        ),
      )
      expect(new Set(results.map((r) => r.subscription.id)).size).toBe(1)
      expect(remoteSubscriptions.size).toBe(1)
      const { subscription, mapping } = results[0]!
      expect(subscription).toMatchObject({
        status: 'PENDING',
        creditsPerPeriod: 7,
        currentPeriodStart: new Date(periodStart * 1000),
        currentPeriodEnd: new Date(periodEnd * 1000),
      })
      expect(mapping.externalSubscriptionId).toBe('sub_1')
      expect(
        await admin.entitlement.count({
          where: { memberSubscriptionId: subscription.id },
        }),
      ).toBe(0)
      expect(
        await admin.payment.count({ where: { organizationId: org } }),
      ).toBe(0)
      const request = requests.find(
        (r) => r.path === '/v1/subscriptions' && r.method === 'POST',
      )!
      expect(request.body.get('items[0][price]')).toBe('price_Alpha')
      expect(request.body.get('payment_behavior')).toBe('default_incomplete')
      expect(requests.every((r) => r.account === account)).toBe(true)
    }, 40_000)
    it('rejects reused operation IDs with changed input', async () => {
      await expect(
        service.createProviderManagedSubscription(input('create-12')),
      ).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' })
      expect(remoteSubscriptions.size).toBe(1)
    })
    it('recovers a lost customer response using the same committed request after a profile edit', async () => {
      dropCustomer = true
      await expect(
        customers.getOrCreateMemberCustomer({
          organizationId: org,
          customerProfileId: secondProfile,
        }),
      ).rejects.toThrow()
      const intent = await context((tx) =>
        tx.memberProviderOperation.findFirstOrThrow({
          where: { kind: 'CUSTOMER_CREATE', businessKey: secondProfile },
        }),
      )
      expect(intent.status).toBe('UNKNOWN')
      await admin.customerProfile.update({
        where: { id: secondProfile },
        data: { fullName: 'Edited while retrying' },
      })
      const recovered = await customers.getOrCreateMemberCustomer({
        organizationId: org,
        customerProfileId: secondProfile,
      })
      expect(remoteCustomers.size).toBe(2)
      expect(recovered.externalCustomerId).toBe('cus_2')
      expect(
        (
          await admin.memberProviderOperation.findUniqueOrThrow({
            where: { id: intent.id },
          })
        ).status,
      ).toBe('COMPLETED')
    }, 20_000)
    it('recovers a lost subscription response without duplicate provider/local subscriptions', async () => {
      dropSubscription = true
      await expect(
        service.createProviderManagedSubscription(input('lost-response')),
      ).rejects.toThrow()
      expect(remoteSubscriptions.size).toBe(2)
      const intent = await context((tx) =>
        tx.memberProviderOperation.findFirstOrThrow({
          where: { kind: 'SUBSCRIPTION_CREATE', businessKey: 'lost-response' },
        }),
      )
      expect(intent.status).toBe('UNKNOWN')
      expect(
        await admin.memberSubscription.count({
          where: { organizationId: org },
        }),
      ).toBe(1)
      const recovered = await service.createProviderManagedSubscription(
        input('lost-response'),
      )
      expect(recovered.mapping.externalSubscriptionId).toBe('sub_2')
      expect(remoteSubscriptions.size).toBe(2)
      expect(
        await admin.memberSubscription.count({
          where: { organizationId: org },
        }),
      ).toBe(2)
      const calls = requests.filter(
        (r) =>
          r.path === '/v1/subscriptions' &&
          r.key === `member-subscription:${intent.id}`,
      )
      expect(calls).toHaveLength(3)
      expect(
        calls.every(
          (call) => call.body.toString() === calls[0]!.body.toString(),
        ),
      ).toBe(true)
    }, 20_000)
    it('requires tenant context and rejects cancellation of another studio subscription', async () => {
      const { subscription } = await service.createProviderManagedSubscription(
        input('cancel-scope'),
      )
      await expect(
        service.cancelProviderSubscription({
          subscriptionId: subscription.id,
          businessOperationId: 'missing-org',
        }),
      ).rejects.toMatchObject({ code: 'ORGANIZATION_REQUIRED' })
      await expect(
        service.cancelProviderSubscription({
          organizationId: orgB,
          subscriptionId: subscription.id,
          businessOperationId: 'cross-org',
        }),
      ).rejects.toMatchObject({ code: 'NOT_FOUND' })
    })
    it('keeps PAST_DUE and paid access until provider-confirmed period-end cancellation', async () => {
      const { subscription, mapping } =
        await service.createProviderManagedSubscription(input('cancel-later'))
      await admin.memberSubscription.update({
        where: { id: subscription.id },
        data: { status: 'PAST_DUE' },
      })
      const result = await service.cancelProviderSubscription({
        organizationId: org,
        subscriptionId: subscription.id,
        businessOperationId: 'cancel-later-op',
      })
      expect(result.subscription).toMatchObject({
        status: 'PAST_DUE',
        cancelAtPeriodEnd: true,
      })
      expect(
        remoteSubscriptions.get(mapping.externalSubscriptionId)
          ?.cancel_at_period_end,
      ).toBe(true)
    })
    it('does not cancel locally after a lost provider response, then reconciles and revokes access', async () => {
      const { subscription, mapping } =
        await service.createProviderManagedSubscription(input('cancel-now'))
      await admin.memberSubscription.update({
        where: { id: subscription.id },
        data: { status: 'ACTIVE' },
      })
      const entitlement = await admin.entitlement.create({
        data: {
          organizationId: org,
          customerId: profile,
          offeringId: offering,
          memberSubscriptionId: subscription.id,
          status: 'ACTIVE',
          remainingCredits: 7,
          initialCredits: 7,
          validFrom: subscription.currentPeriodStart,
          validUntil: subscription.currentPeriodEnd,
        },
      })
      const cancel = {
        organizationId: org,
        subscriptionId: subscription.id,
        immediately: true,
        businessOperationId: 'cancel-now-op',
      }
      dropCancellation = true
      await expect(service.cancelProviderSubscription(cancel)).rejects.toThrow()
      expect(
        (
          await admin.memberSubscription.findUniqueOrThrow({
            where: { id: subscription.id },
          })
        ).status,
      ).toBe('ACTIVE')
      expect(
        remoteSubscriptions.get(mapping.externalSubscriptionId)?.status,
      ).toBe('canceled')
      const result = await service.cancelProviderSubscription(cancel)
      expect(result.subscription.status).toBe('CANCELED')
      expect(
        (
          await admin.entitlement.findUniqueOrThrow({
            where: { id: entitlement.id },
          })
        ).status,
      ).toBe('CANCELLED')
      const again = await service.cancelProviderSubscription(cancel)
      expect(again.subscription.version).toBe(result.subscription.version)
    }, 20_000)
    it('refuses to repeat an UNKNOWN creation after the provider idempotency retention window', async () => {
      dropSubscription = true
      await expect(
        service.createProviderManagedSubscription(input('expired-intent')),
      ).rejects.toThrow()
      await admin.memberProviderOperation.updateMany({
        where: {
          organizationId: org,
          kind: 'SUBSCRIPTION_CREATE',
          businessKey: 'expired-intent',
        },
        data: { createdAt: new Date(Date.now() - 25 * 60 * 60_000) },
      })
      const before = requests.filter(
        (r) => r.path === '/v1/subscriptions' && r.method === 'POST',
      ).length
      await expect(
        service.createProviderManagedSubscription(input('expired-intent')),
      ).rejects.toMatchObject({ code: 'PROVIDER_RECONCILIATION_REQUIRED' })
      expect(
        requests.filter(
          (r) => r.path === '/v1/subscriptions' && r.method === 'POST',
        ),
      ).toHaveLength(before)
    }, 20_000)
    it('denies a merchant with absent readiness flags instead of assuming it can charge', async () => {
      await admin.organization.update({
        where: { id: orgB },
        data: {
          settings: {
            finance: { stripeConnectedAccountId: 'acct_StudioBeta' },
          },
        },
      })
      await expect(commands.merchant(orgB)).rejects.toMatchObject({
        code: 'STUDIO_MERCHANT_NOT_READY',
      })
    })

    function paidEvent(
      externalSubscriptionId: string,
      key: string,
      start = periodStart,
      end = periodEnd,
    ) {
      const invoiceId = `in_${key}`,
        paymentId = `pi_${key}`,
        eventId = `evt_${key}`
      const now = Math.floor(Date.now() / 1000)
      remoteSubscriptions.get(externalSubscriptionId)!.status = 'active'
      const invoice = {
        id: invoiceId,
        object: 'invoice',
        subscription: externalSubscriptionId,
        customer: 'cus_1',
        currency: 'aud',
        paid_out_of_band: false,
        starting_balance: 0,
        ending_balance: 0,
        subtotal: 15000,
        amount_paid: 15000,
        amount_due: 15000,
        amount_remaining: 0,
        total: 15000,
        paid: true,
        status: 'paid',
        status_transitions: { paid_at: now },
        payment_intent: paymentId,
        lines: {
          has_more: false,
          data: [
            {
              id: `il_${key}`,
              subscription: externalSubscriptionId,
              amount: 15000,
              tax_amounts: [],
              discount_amounts: [],
              type: 'subscription',
              price: { id: 'price_Alpha' },
              quantity: 1,
              proration: false,
              period: { start, end },
            },
          ],
        },
      }
      remoteInvoices.set(invoiceId, invoice)
      remotePayments.set(paymentId, {
        id: paymentId,
        object: 'payment_intent',
        customer: 'cus_1',
        amount_received: 15000,
        currency: 'aud',
        status: 'succeeded',
        latest_charge: `ch_${key}`,
      })
      remoteCharges.set(`ch_${key}`, {
        id: `ch_${key}`,
        object: 'charge',
        paid: true,
        captured: true,
        amount_refunded: 0,
        payment_intent: paymentId,
        customer: 'cus_1',
      })
      remoteEvents.set(eventId, {
        id: eventId,
        object: 'event',
        type: 'invoice.paid',
        account,
        created: now,
        data: {
          object: {
            id: invoiceId,
            object: 'invoice',
            subscription: externalSubscriptionId,
          },
        },
      })
      return {
        organizationId: org,
        id: eventId,
        type: 'invoice.paid',
        providerAccountId: account,
        externalSubscriptionId,
      }
    }
    it('does not treat a provider active status as settlement or trust caller-supplied event data', async () => {
      const created = await service.createProviderManagedSubscription(
        input('active-is-not-money'),
      )
      const remote = remoteSubscriptions.get(
        created.mapping.externalSubscriptionId,
      )!
      remote.status = 'active'
      remoteEvents.set('evt_active', {
        id: 'evt_active',
        object: 'event',
        type: 'customer.subscription.updated',
        account,
        created: Math.floor(Date.now() / 1000),
        data: { object: { id: remote.id } },
      })
      const result = await service.handleProviderWebhook({
        organizationId: org,
        id: 'evt_active',
        type: 'customer.subscription.updated',
        providerAccountId: account,
        externalSubscriptionId: String(remote.id),
        amount: 999999,
        status: 'paid',
      })
      expect(result.subscription.status).toBe('PENDING')
      expect(
        await admin.invoice.count({
          where: { sourceId: created.subscription.id },
        }),
      ).toBe(0)
      expect(
        await admin.entitlement.count({
          where: { memberSubscriptionId: created.subscription.id },
        }),
      ).toBe(0)
      await expect(
        service.handleProviderWebhook({
          organizationId: org,
          id: 'evt_doesNotExist',
          type: 'invoice.paid',
          providerAccountId: account,
          externalSubscriptionId: String(remote.id),
          amount: 150,
          status: 'paid',
        }),
      ).rejects.toThrow()
    })
    it('settles only verified invoice/payment facts and grants the actual seven-credit contract once', async () => {
      const created = await service.createProviderManagedSubscription(
        input('paid-real-facts'),
      )
      const event = paidEvent(
        created.mapping.externalSubscriptionId,
        'PaidAlpha',
      )
      const results = await Promise.all(
        Array.from({ length: 12 }, () =>
          service.handleProviderWebhook({
            ...event,
            amount: 1,
            currency: 'VND',
          }),
        ),
      )
      expect(results.filter((r) => r.outcome === 'SETTLED')).toHaveLength(1)
      expect(
        await admin.invoice.count({
          where: { sourceId: created.subscription.id },
        }),
      ).toBe(1)
      const invoice = await admin.invoice.findFirstOrThrow({
        where: { sourceId: created.subscription.id },
      })
      expect(invoice.amount.toString()).toBe('150')
      expect(invoice.currency).toBe('AUD')
      const payment = await admin.payment.findFirstOrThrow({
        where: { invoiceId: invoice.id },
      })
      expect(payment.amount.toString()).toBe('150')
      expect(payment.externalTransactionId).toBe(`${account}:pi_PaidAlpha`)
      const entitlement = await admin.entitlement.findFirstOrThrow({
        where: { memberSubscriptionId: created.subscription.id },
      })
      expect(entitlement.remainingCredits).toBe(7)
      expect(
        await admin.creditLedgerEntry.count({
          where: { entitlementId: entitlement.id, type: 'CREDIT_GRANTED' },
        }),
      ).toBe(1)
      const secondEvent = { ...event, id: 'evt_AnotherDelivery' }
      remoteEvents.set(secondEvent.id, {
        ...remoteEvents.get(event.id)!,
        id: secondEvent.id,
      })
      expect((await service.handleProviderWebhook(secondEvent)).outcome).toBe(
        'DUPLICATE_IGNORED',
      )
      expect(
        await admin.payment.count({ where: { invoiceId: invoice.id } }),
      ).toBe(1)
    }, 30_000)
    it('rejects an unpaid invoice and a payment belonging to another customer without ledger writes', async () => {
      const created = await service.createProviderManagedSubscription(
        input('not-paid'),
      )
      const event = paidEvent(created.mapping.externalSubscriptionId, 'NotPaid')
      remoteInvoices.get('in_NotPaid')!.paid = false
      await expect(service.handleProviderWebhook(event)).rejects.toMatchObject({
        code: 'PROVIDER_INVOICE_RECONCILIATION_REQUIRED',
      })
      remoteInvoices.get('in_NotPaid')!.paid = true
      remotePayments.get('pi_NotPaid')!.customer = 'cus_someoneElse'
      await expect(service.handleProviderWebhook(event)).rejects.toMatchObject({
        code: 'PROVIDER_PAYMENT_REQUIRED',
      })
      expect(
        await admin.invoice.count({
          where: { sourceId: created.subscription.id },
        }),
      ).toBe(0)
      expect(
        await admin.entitlement.count({
          where: { memberSubscriptionId: created.subscription.id },
        }),
      ).toBe(0)
    })
    it('rejects an event invoice from another contract even when its envelope claims this contract', async () => {
      const created = await service.createProviderManagedSubscription(
        input('forged-invoice'),
      )
      const event = paidEvent(
        created.mapping.externalSubscriptionId,
        'WrongSub',
      )
      remoteInvoices.get('in_WrongSub')!.subscription = 'sub_other'
      await expect(service.handleProviderWebhook(event)).rejects.toMatchObject({
        code: 'PROVIDER_EVENT_INVALID',
      })
      expect(
        await admin.invoice.count({
          where: { sourceId: created.subscription.id },
        }),
      ).toBe(0)
    })
    it('does not reactivate a canceled contract when a historical paid invoice arrives late', async () => {
      const created = await service.createProviderManagedSubscription(
        input('late-payment'),
      )
      const event = paidEvent(
        created.mapping.externalSubscriptionId,
        'LatePaid',
      )
      await service.cancelProviderSubscription({
        organizationId: org,
        subscriptionId: created.subscription.id,
        immediately: true,
        businessOperationId: 'late-payment-cancel',
      })
      const result = await service.handleProviderWebhook(event)
      expect(result.subscription.status).toBe('CANCELED')
      expect(result.period?.activatedAt).toBeNull()
      expect(
        await admin.entitlement.count({
          where: {
            memberSubscriptionId: created.subscription.id,
            status: 'ACTIVE',
          },
        }),
      ).toBe(0)
      const activation = await new MemberSubscriptionService(
        app,
      ).activateSettledPeriod({
        organizationId: org,
        periodId: result.period!.id,
      })
      expect(activation.outcome).not.toBe('ACTIVATED')
    })
    it.each(['EXPIRE', 'ROLLOVER_ALL'] as const)(
      'activates prepaid access only at its boundary with %s credits',
      async (policy) => {
        const created = await service.createProviderManagedSubscription(
          input(`prepaid-${policy}`),
        )
        await admin.memberSubscription.update({
          where: { id: created.subscription.id },
          data: { rolloverPolicy: policy },
        })
        await service.handleProviderWebhook(
          paidEvent(created.mapping.externalSubscriptionId, `Current${policy}`),
        )
        const entitlement = await admin.entitlement.findFirstOrThrow({
          where: { memberSubscriptionId: created.subscription.id },
        })
        await admin.entitlement.update({
          where: { id: entitlement.id },
          data: { remainingCredits: 2 },
        })
        const future = await service.handleProviderWebhook(
          paidEvent(
            created.mapping.externalSubscriptionId,
            `Future${policy}`,
            periodEnd,
            nextPeriodEnd,
          ),
        )
        expect(future.period?.status).toBe('SETTLED')
        expect(
          (
            await admin.entitlement.findUniqueOrThrow({
              where: { id: entitlement.id },
            })
          ).remainingCredits,
        ).toBe(2)
        const activationService = new MemberSubscriptionService(app)
        expect(
          (
            await activationService.activateSettledPeriod({
              organizationId: org,
              periodId: future.period!.id,
            })
          ).outcome,
        ).toBe('NOT_YET_DUE')
        const atBoundary = new Date(periodEnd * 1000)
        const activated = await activationService.activateSettledPeriod({
          organizationId: org,
          periodId: future.period!.id,
          asOf: atBoundary,
        })
        expect(activated.outcome).toBe('ACTIVATED')
        expect(activated.entitlement?.remainingCredits).toBe(
          policy === 'EXPIRE' ? 7 : 9,
        )
        expect(activated.entitlement?.validUntil).toEqual(
          new Date(nextPeriodEnd * 1000),
        )
        const replay = await activationService.activateSettledPeriod({
          organizationId: org,
          periodId: future.period!.id,
          asOf: atBoundary,
        })
        expect(replay.outcome).toBe('ALREADY_ACTIVATED')
        expect(
          await admin.creditLedgerEntry.count({
            where: { entitlementId: entitlement.id, type: 'CREDIT_FORFEITED' },
          }),
        ).toBe(policy === 'EXPIRE' ? 1 : 0)
      },
    )
    it('returns a committed creation on retry without depending on an available provider', async () => {
      const offline = new MemberProviderSubscriptionService(app, () => {
        throw new Error('Provider must not be called')
      })
      const saved = await offline.createProviderManagedSubscription({
        ...input('create-12'),
        paymentMethodToken: 'pm_Alpha',
      })
      expect(saved.alreadyExists).toBe(true)
      expect(saved.mapping.externalSubscriptionId).toBe('sub_1')
    })
    it('reconciles only provider state and never fabricates payment or activates an unpaid contract', async () => {
      const created = await service.createProviderManagedSubscription(
        input('reconcile-unpaid'),
      )
      remoteSubscriptions.get(created.mapping.externalSubscriptionId)!.status =
        'active'
      const result = await service.reconcileProviderSubscription({
        organizationId: org,
        subscriptionId: created.subscription.id,
        providerStatus: 'canceled',
        providerCurrentPeriodStart: new Date('2040-01-01'),
        providerCurrentPeriodEnd: new Date('2040-02-01'),
      })
      expect(result.needsManualReview).toBe(true)
      const local = await admin.memberSubscription.findUniqueOrThrow({
        where: { id: created.subscription.id },
      })
      expect(local.status).toBe('PENDING')
      expect(local.currentPeriodEnd).toEqual(new Date(periodEnd * 1000))
      expect(
        await admin.payment.count({
          where: { invoice: { sourceId: local.id } },
        }),
      ).toBe(0)
    })
    it('allows confirmed cancellation when Stripe charges become restricted, while rejecting new sales', async () => {
      const created = await service.createProviderManagedSubscription(
        input('restricted-cancel'),
      )
      await admin.organization.update({
        where: { id: org },
        data: {
          settings: {
            finance: {
              stripeConnectedAccountId: account,
              stripeAccountStatus: 'restricted',
              chargesEnabled: false,
            },
          },
        },
      })
      try {
        await expect(
          service.createProviderManagedSubscription(input('restricted-sale')),
        ).rejects.toMatchObject({ code: 'STUDIO_MERCHANT_NOT_READY' })
        const canceled = await service.cancelProviderSubscription({
          organizationId: org,
          subscriptionId: created.subscription.id,
          immediately: true,
          businessOperationId: 'restricted-cancel-op',
        })
        expect(canceled.subscription.status).toBe('CANCELED')
      } finally {
        await admin.organization.update({
          where: { id: org },
          data: {
            settings: {
              finance: {
                stripeConnectedAccountId: account,
                stripeAccountStatus: 'active',
                chargesEnabled: true,
                payoutsEnabled: true,
              },
            },
          },
        })
      }
    })
    it('rejects legacy synthesized customer mappings instead of treating them as provider resources', async () => {
      const mapping = await admin.providerCustomerMapping.findUniqueOrThrow({
        where: {
          domain_entityId_provider: {
            domain: 'MEMBER',
            entityId: secondProfile,
            provider: 'STRIPE',
          },
        },
      })
      await admin.providerCustomerMapping.update({
        where: { id: mapping.id },
        data: { externalCustomerId: 'cus_mem_legacy_synthetic' },
      })
      try {
        await expect(
          customers.getOrCreateMemberCustomer({
            organizationId: org,
            customerProfileId: secondProfile,
          }),
        ).rejects.toMatchObject({ code: 'PROVIDER_CUSTOMER_MAPPING_INVALID' })
      } finally {
        await admin.providerCustomerMapping.update({
          where: { id: mapping.id },
          data: { externalCustomerId: mapping.externalCustomerId },
        })
      }
    })
    it('fails without Stripe configuration and creates no local subscription or payment', async () => {
      const before = await admin.memberSubscription.count({
        where: { organizationId: org },
      })
      await expect(
        new MemberProviderSubscriptionService(
          app,
        ).createProviderManagedSubscription(input('missing-provider-config')),
      ).rejects.toThrow('STRIPE_SECRET_KEY')
      expect(
        await admin.memberSubscription.count({
          where: { organizationId: org },
        }),
      ).toBe(before)
    })
    it('rejects late settlement for an already-refunded charge without granting access', async () => {
      const created = await service.createProviderManagedSubscription(
        input('already-refunded'),
      )
      const event = paidEvent(
        created.mapping.externalSubscriptionId,
        'AlreadyRefunded',
      )
      remoteCharges.get('ch_AlreadyRefunded')!.amount_refunded = 15000
      await expect(service.handleProviderWebhook(event)).rejects.toMatchObject({
        code: 'PROVIDER_PAYMENT_RECONCILIATION_REQUIRED',
      })
      expect(
        await admin.invoice.count({
          where: { sourceId: created.subscription.id },
        }),
      ).toBe(0)
      expect(
        await admin.entitlement.count({
          where: { memberSubscriptionId: created.subscription.id },
        }),
      ).toBe(0)
    })
    it('records only succeeded provider refunds, compensates cash once and revokes fully-refunded access', async () => {
      const created = await service.createProviderManagedSubscription(
        input('verified-refund'),
      )
      await service.handleProviderWebhook(
        paidEvent(created.mapping.externalSubscriptionId, 'Refundable'),
      )
      const invoice = await admin.invoice.findFirstOrThrow({
        where: { sourceId: created.subscription.id },
      })
      const payment = await admin.payment.findFirstOrThrow({
        where: { invoiceId: invoice.id, amount: { gt: 0 } },
      })
      const request = {
        organizationId: org,
        paymentId: payment.id,
        amount: 50,
        currency: 'AUD',
        providerRefundId: 're_Partial',
        idempotencyKey: 'caller-key',
      }
      remoteRefunds.set('re_Partial', {
        id: 're_Partial',
        object: 'refund',
        amount: 5000,
        currency: 'aud',
        status: 'pending',
        payment_intent: 'pi_Refundable',
        created: Math.floor(Date.now() / 1000),
      })
      await expect(service.handleProviderRefund(request)).rejects.toMatchObject(
        { code: 'PROVIDER_REFUND_INVALID' },
      )
      expect(
        await admin.refund.count({ where: { paymentId: payment.id } }),
      ).toBe(0)
      remoteRefunds.get('re_Partial')!.status = 'succeeded'
      const results = await Promise.all(
        Array.from({ length: 8 }, () => service.handleProviderRefund(request)),
      )
      expect(new Set(results.map((r) => r.id)).size).toBe(1)
      expect(
        (
          await admin.payment.aggregate({
            where: { invoiceId: invoice.id },
            _sum: { amount: true },
          })
        )._sum.amount?.toString(),
      ).toBe('100')
      expect(
        (await admin.invoice.findUniqueOrThrow({ where: { id: invoice.id } }))
          .status,
      ).toBe('PAID')
      remoteRefunds.set('re_Remaining', {
        id: 're_Remaining',
        object: 'refund',
        amount: 10000,
        currency: 'aud',
        status: 'succeeded',
        payment_intent: 'pi_Refundable',
        created: Math.floor(Date.now() / 1000),
      })
      await service.handleProviderRefund({
        ...request,
        amount: 100,
        providerRefundId: 're_Remaining',
      })
      expect(
        (
          await admin.payment.aggregate({
            where: { invoiceId: invoice.id },
            _sum: { amount: true },
          })
        )._sum.amount?.toString(),
      ).toBe('0')
      expect(
        (await admin.invoice.findUniqueOrThrow({ where: { id: invoice.id } }))
          .status,
      ).toBe('REFUNDED')
      expect(
        (
          await admin.payment.findUniqueOrThrow({ where: { id: payment.id } })
        ).amount.toString(),
      ).toBe('150')
      const entitlement = await admin.entitlement.findFirstOrThrow({
        where: { memberSubscriptionId: created.subscription.id },
      })
      expect(entitlement).toMatchObject({
        status: 'REVOKED',
        remainingCredits: 0,
      })
      expect(
        await admin.creditLedgerEntry.count({
          where: { entitlementId: entitlement.id, type: 'CREDIT_FORFEITED' },
        }),
      ).toBe(1)
    }, 30_000)
    it('locks the invoice before the Stripe payment while a competing collector holds its invoice', async () => {
      const operation = (async () => {
        const created = await service.createProviderManagedSubscription(input('refund-lock-order'))
        await service.handleProviderWebhook(paidEvent(created.mapping.externalSubscriptionId, 'RefundLockOrder'))
        const invoice = await admin.invoice.findFirstOrThrow({ where: { sourceId: created.subscription.id } })
        const payment = await admin.payment.findFirstOrThrow({ where: { invoiceId: invoice.id, amount: { gt: 0 } } })
        remoteRefunds.set('re_RefundLockOrder', { id: 're_RefundLockOrder', object: 'refund', amount: 5000, currency: 'aud', status: 'succeeded', payment_intent: 'pi_RefundLockOrder', created: Math.floor(Date.now() / 1000) })
        const url = new URL(process.env.APP_DATABASE_URL!); url.searchParams.set('connection_limit', '1')
        const worker = new PrismaClient({ datasourceUrl: url.toString() }), observer = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL! })
        const stripe = new Stripe('sk_test_isolated_http_fixture', { apiVersion: '2025-02-24.acacia', host: '127.0.0.1', port: (server.address() as AddressInfo).port, protocol: 'http', maxNetworkRetries: 0 })
        const competing = new MemberProviderSubscriptionService(worker, () => stripe)
        let release!: () => void, ready!: () => void, settled = false
        const gate = new Promise<void>(resolve => { release = resolve }), acquired = new Promise<void>(resolve => { ready = resolve })
        const keeper = withTenantContext(org, async tx => { await tx.$queryRaw`SELECT id FROM invoices WHERE id=${invoice.id} FOR UPDATE`; ready(); await gate }, observer)
        let attempt: ReturnType<MemberProviderSubscriptionService['handleProviderRefund']> | undefined
        try {
          await Promise.race([acquired, keeper])
          const backend = await worker.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() pid`
          expect(backend).toHaveLength(1)
          const pid = backend[0]!.pid
          attempt = competing.handleProviderRefund({ organizationId: org, paymentId: payment.id, amount: 50, currency: 'AUD', providerRefundId: 're_RefundLockOrder', idempotencyKey: 'refund-lock-order' })
          void attempt.then(() => { settled = true }, () => { settled = true })
          const deadline = Date.now() + 3000
          let blocked = false
          while (!settled && Date.now() < deadline) {
            const rows = await app.$queryRaw<Array<{ waiting: boolean }>>`SELECT wait_event_type='Lock' AS waiting FROM pg_stat_activity WHERE pid=${pid!}`
            if (rows[0]?.waiting) { blocked = true; break }
            await new Promise(resolve => setTimeout(resolve, 10))
          }
          expect(blocked).toBe(true)
          await context(tx => tx.$queryRaw`SELECT id FROM payments WHERE id=${payment.id} FOR UPDATE NOWAIT`)
          release(); await keeper; await attempt
          expect(await admin.refund.count({ where: { paymentId: payment.id, status: 'SUCCEEDED' } })).toBe(1)
          expect((await admin.payment.findUniqueOrThrow({ where: { id: payment.id } })).amount.toString()).toBe('150')
          expect((await admin.payment.aggregate({ where: { invoiceId: invoice.id }, _sum: { amount: true } }))._sum.amount?.toString()).toBe('100')
          expect((await admin.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('PAID')
        } finally {
          release(); await Promise.allSettled([keeper, ...(attempt ? [attempt] : [])]); await worker.$disconnect(); await observer.$disconnect()
        }
      })()
      nativeRefundLockTasks.add(operation)
      try { await operation } finally { nativeRefundLockTasks.delete(operation) }
    })
    it('finishes a cash refund when an earlier confirmed refund has no legacy negative payment', async () => {
      const created = await service.createProviderManagedSubscription(input('canonical-refund-balance'))
      await service.handleProviderWebhook(paidEvent(created.mapping.externalSubscriptionId, 'CanonicalRefundBalance'))
      const invoice = await admin.invoice.findFirstOrThrow({ where: { sourceId: created.subscription.id } })
      const payment = await admin.payment.findFirstOrThrow({ where: { invoiceId: invoice.id, amount: { gt: 0 } } })
      // Declared persisted canonical fact: an earlier accepted refund has no signed Payment adjustment.
      const first = await admin.refund.create({ data: { organizationId: org, paymentId: payment.id,
        amount: 50, currency: 'AUD', provider: 'STRIPE', providerRefundId: 're_CanonicalFirst', status: 'SUCCEEDED',
        idempotencyKey: `member-refund:${account}:re_CanonicalFirst`, metadata: { stripeAccountId: account } } })
      remoteRefunds.set('re_CanonicalRemaining', { id: 're_CanonicalRemaining', object: 'refund', amount: 10000,
        currency: 'aud', status: 'succeeded', payment_intent: 'pi_CanonicalRefundBalance', created: Math.floor(Date.now() / 1000) })
      await service.handleProviderRefund({ organizationId: org, paymentId: payment.id, amount: 100, currency: 'AUD',
        providerRefundId: 're_CanonicalRemaining', idempotencyKey: 'canonical-refund-balance' })
      expect((await admin.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('REFUNDED')
      expect(await admin.entitlement.findFirstOrThrow({ where: { memberSubscriptionId: created.subscription.id } }))
        .toMatchObject({ status: 'REVOKED', remainingCredits: 0 })
      expect((await admin.payment.findUniqueOrThrow({ where: { id: payment.id } })).amount.toString()).toBe('150')
      expect(await admin.refund.count({ where: { paymentId: payment.id, status: 'SUCCEEDED' } })).toBe(2)
      expect((await admin.refund.findUniqueOrThrow({ where: { id: first.id } })).amount.toString()).toBe('50')
    })

    it('rejects a retrieved refund object whose ID differs from the requested provider proof', async () => {
      const created = await service.createProviderManagedSubscription(input('refund-proof-id'))
      await service.handleProviderWebhook(paidEvent(created.mapping.externalSubscriptionId, 'RefundProofId'))
      const invoice = await admin.invoice.findFirstOrThrow({ where: { sourceId: created.subscription.id } })
      const payment = await admin.payment.findFirstOrThrow({ where: { invoiceId: invoice.id, amount: { gt: 0 } } })
      remoteRefunds.set('re_RequestedProof', { id: 're_DifferentProof', object: 'refund', amount: 15000,
        currency: 'aud', status: 'succeeded', payment_intent: 'pi_RefundProofId', created: Math.floor(Date.now() / 1000) })
      await expect(service.handleProviderRefund({ organizationId: org, paymentId: payment.id, amount: 150,
        currency: 'AUD', providerRefundId: 're_RequestedProof', idempotencyKey: 'refund-proof-id' }))
        .rejects.toMatchObject({ code: 'PROVIDER_REFUND_INVALID' })
      expect(await admin.refund.count({ where: { paymentId: payment.id } })).toBe(0)
      expect((await admin.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('PAID')
      expect(await admin.payment.count({ where: { invoiceId: invoice.id, amount: { lt: 0 } } })).toBe(0)
    })

    it('rolls back refund money and access when its audit fails, then records one audit on retry', async () => {
      const created = await service.createProviderManagedSubscription(input('refund-audit-rollback'))
      await service.handleProviderWebhook(paidEvent(created.mapping.externalSubscriptionId, 'RefundAuditRollback'))
      const invoice = await admin.invoice.findFirstOrThrow({ where: { sourceId: created.subscription.id } })
      const payment = await admin.payment.findFirstOrThrow({ where: { invoiceId: invoice.id, amount: { gt: 0 } } })
      const entitlement = await admin.entitlement.findFirstOrThrow({ where: { memberSubscriptionId: created.subscription.id } })
      const request = { organizationId: org, paymentId: payment.id, amount: 150, currency: 'AUD',
        providerRefundId: 're_AuditRollback', idempotencyKey: 'refund-audit-rollback' }
      remoteRefunds.set(request.providerRefundId, { id: request.providerRefundId, object: 'refund', amount: 15000,
        currency: 'aud', status: 'succeeded', payment_intent: 'pi_RefundAuditRollback', created: Math.floor(Date.now() / 1000) })
      const trigger = `refund_audit_${randomUUID().replaceAll('-', '')}`
      expect(org).toMatch(/^[A-Za-z0-9_]+$/); expect(invoice.id).toMatch(/^[A-Za-z0-9_]+$/)
      await admin.$executeRawUnsafe(`CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId" = '${org}' AND NEW.action = 'MEMBER_PROVIDER_REFUND_RECORDED' AND NEW.metadata->>'invoiceId' = '${invoice.id}' THEN RAISE EXCEPTION 'STUVIN isolated refund audit fault'; END IF; RETURN NEW; END $$`)
      try {
        await admin.$executeRawUnsafe(`CREATE TRIGGER ${trigger} BEFORE INSERT ON audit_logs_business FOR EACH ROW EXECUTE FUNCTION ${trigger}()`)
        await expect(service.handleProviderRefund(request)).rejects.toThrow('STUVIN isolated refund audit fault')
        expect(await admin.refund.count({ where: { paymentId: payment.id } })).toBe(0)
        expect(await admin.payment.count({ where: { invoiceId: invoice.id, amount: { lt: 0 } } })).toBe(0)
        expect((await admin.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('PAID')
        expect(await admin.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } }))
          .toMatchObject({ status: entitlement.status, remainingCredits: entitlement.remainingCredits })
        expect(await admin.memberProviderOperation.findUniqueOrThrow({ where: {
          organizationId_kind_businessKey: { organizationId: org, kind: 'REFUND', businessKey: request.providerRefundId },
        } })).toMatchObject({ status: 'UNKNOWN' })
      } finally {
        await admin.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${trigger} ON audit_logs_business`)
        await admin.$executeRawUnsafe(`DROP FUNCTION ${trigger}()`)
      }
      const recorded = await service.handleProviderRefund(request)
      expect((await service.handleProviderRefund(request)).id).toBe(recorded.id)
      expect(await admin.refund.count({ where: { paymentId: payment.id } })).toBe(1)
      const audits = await admin.auditLogBusiness.findMany({ where: { organizationId: org, entity: 'Refund',
        entityId: recorded.id, action: 'MEMBER_PROVIDER_REFUND_RECORDED' } })
      expect(audits).toHaveLength(1)
      expect(audits[0]!.metadata).toMatchObject({ paymentId: payment.id, invoiceId: invoice.id,
        providerRefundId: request.providerRefundId, providerAccountId: account, amount: '150', currency: 'AUD',
        capturedCash: '150', refundedCash: '150', netCash: '0', fullInvoiceRefund: true })
      expect((await admin.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('REFUNDED')
      expect((await admin.payment.findUniqueOrThrow({ where: { id: payment.id } })).amount.toString()).toBe('150')
    })

    it('keeps an ambiguous invoice and access unchanged instead of treating opaque negative payments as a full refund', async () => {
      const created = await service.createProviderManagedSubscription(input('refund-ledger-review'))
      await service.handleProviderWebhook(paidEvent(created.mapping.externalSubscriptionId, 'RefundLedgerReview'))
      const invoice = await admin.invoice.findFirstOrThrow({ where: { sourceId: created.subscription.id } })
      const payment = await admin.payment.findFirstOrThrow({ where: { invoiceId: invoice.id, amount: { gt: 0 } } })
      const entitlement = await admin.entitlement.findFirstOrThrow({ where: { memberSubscriptionId: created.subscription.id } })
      await admin.payment.create({ data: { organizationId: org, invoiceId: invoice.id, amount: -200, provider: 'MANUAL',
        externalTransactionId: `opaque:${randomUUID()}`, receivedAt: new Date() } })
      remoteRefunds.set('re_LedgerReview', { id: 're_LedgerReview', object: 'refund', amount: 5000,
        currency: 'aud', status: 'succeeded', payment_intent: 'pi_RefundLedgerReview', created: Math.floor(Date.now() / 1000) })
      await expect(service.handleProviderRefund({ organizationId: org, paymentId: payment.id, amount: 50, currency: 'AUD',
        providerRefundId: 're_LedgerReview', idempotencyKey: 'refund-ledger-review' }))
        .rejects.toMatchObject({ code: 'PROVIDER_REFUND_RECONCILIATION_REQUIRED' })
      expect(await admin.refund.count({ where: { paymentId: payment.id } })).toBe(0)
      expect(await admin.payment.count({ where: { invoiceId: invoice.id, amount: { lt: 0 } } })).toBe(1)
      expect((await admin.invoice.findUniqueOrThrow({ where: { id: invoice.id } })).status).toBe('PAID')
      expect(await admin.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } }))
        .toMatchObject({ status: entitlement.status, remainingCredits: entitlement.remainingCredits })
      expect(await admin.memberProviderOperation.findUniqueOrThrow({ where: {
        organizationId_kind_businessKey: { organizationId: org, kind: 'REFUND', businessKey: 're_LedgerReview' },
      } })).toMatchObject({ status: 'UNKNOWN' })
      expect(await admin.auditLogBusiness.count({ where: { organizationId: org, action: 'MEMBER_PROVIDER_REFUND_RECORDED',
        metadata: { path: ['invoiceId'], equals: invoice.id } } })).toBe(0)
    })

    it('recovers a completed legacy refund only when persisted amount, currency and reason match', async () => {
      const created = await service.createProviderManagedSubscription(input('legacy-refund-replay'))
      await service.handleProviderWebhook(paidEvent(created.mapping.externalSubscriptionId, 'LegacyRefundReplay'))
      const invoice = await admin.invoice.findFirstOrThrow({ where: { sourceId: created.subscription.id } })
      const payment = await admin.payment.findFirstOrThrow({ where: { invoiceId: invoice.id, amount: { gt: 0 } } })
      remoteRefunds.set('re_LegacyRefundReplay', { id: 're_LegacyRefundReplay', object: 'refund', amount: 5000, currency: 'aud', status: 'succeeded', payment_intent: 'pi_LegacyRefundReplay', created: Math.floor(Date.now() / 1000) })
      const request = { organizationId: org, paymentId: payment.id, amount: 50, currency: 'AUD', providerRefundId: 're_LegacyRefundReplay', idempotencyKey: 'legacy-refund-replay', reason: 'Customer requested refund' }
      const recorded = await service.handleProviderRefund(request)
      // Declared historical protocol fixture: retain actual recorded money and result, restore the old three-field intent.
      const legacy = { paymentId: payment.id, providerRefundId: request.providerRefundId, stripeAccountId: account }
      const requestHash = createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(legacy).sort(([a], [b]) => a.localeCompare(b))))).digest('hex')
      await admin.memberProviderOperation.update({ where: { organizationId_kind_businessKey: { organizationId: org, kind: 'REFUND', businessKey: request.providerRefundId } }, data: { request: legacy, requestHash } })
      const offline = new MemberProviderSubscriptionService(app, () => { throw new Error('Completed refund replay must not query the provider') })
      expect((await offline.handleProviderRefund(request)).id).toBe(recorded.id)
      for (const altered of [{ amount: 51 }, { currency: 'USD' }, { reason: 'A different refund decision' }]) {
        await expect(offline.handleProviderRefund({ ...request, ...altered })).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' })
      }
      expect(await admin.refund.count({ where: { paymentId: payment.id } })).toBe(1)
      expect((await admin.payment.aggregate({ where: { invoiceId: invoice.id }, _sum: { amount: true } }))._sum.amount?.toString()).toBe('100')
    })
    it('validates completed refund receipts offline and refuses inconsistent cached results or ledger bindings', async () => {
      const created = await service.createProviderManagedSubscription(input('refund-replay-integrity'))
      await service.handleProviderWebhook(paidEvent(created.mapping.externalSubscriptionId, 'RefundReplayIntegrity'))
      const invoice = await admin.invoice.findFirstOrThrow({ where: { sourceId: created.subscription.id } })
      const payment = await admin.payment.findFirstOrThrow({ where: { invoiceId: invoice.id, amount: { gt: 0 } } })
      const request = { organizationId: org, paymentId: payment.id, amount: 50, currency: 'AUD',
        providerRefundId: 're_ReplayIntegrity', idempotencyKey: 'refund-replay-integrity', reason: 'Verified refund decision' }
      remoteRefunds.set(request.providerRefundId, { id: request.providerRefundId, object: 'refund', amount: 5000,
        currency: 'aud', status: 'succeeded', payment_intent: 'pi_RefundReplayIntegrity', created: Math.floor(Date.now() / 1000) })
      const recorded = await service.handleProviderRefund(request)
      const operation = await admin.memberProviderOperation.findUniqueOrThrow({ where: {
        organizationId_kind_businessKey: { organizationId: org, kind: 'REFUND', businessKey: request.providerRefundId },
      } })
      const otherPayment = await admin.payment.create({ data: { organizationId: org, invoiceId: invoice.id, amount: 1,
        provider: 'STRIPE', externalTransactionId: `replay-other:${randomUUID()}`, receivedAt: new Date(),
        metadata: { stripeAccountId: account, providerPaymentIntentId: 'pi_ReplayOther' } } })
      const foreign = randomUUID()
      await admin.$transaction([
        admin.invoice.create({ data: { id: foreign, organizationId: orgB, customerProfileId: profileB,
          sourceType: 'MANUAL', sourceId: foreign, sourceKey: foreign, paymentCode: foreign,
          pricingSourceType: 'MANUAL', pricingSourceId: foreign, description: 'STUVIN foreign replay fixture',
          amount: 50, currency: 'AUD', status: 'PAID' } }),
        admin.payment.create({ data: { id: foreign, organizationId: orgB, invoiceId: foreign, amount: 50,
          provider: 'STRIPE', externalTransactionId: `replay-foreign:${foreign}`, receivedAt: new Date(),
          metadata: { stripeAccountId: 'acct_Foreign', providerPaymentIntentId: `pi_${foreign}` } } }),
        admin.refund.create({ data: { id: foreign, organizationId: orgB, paymentId: foreign, amount: 50,
          currency: 'AUD', provider: 'STRIPE', providerRefundId: `re_${foreign}`, status: 'SUCCEEDED',
          idempotencyKey: foreign, metadata: { stripeAccountId: 'acct_Foreign' } } }),
      ])
      const offline = new MemberProviderSubscriptionService(app, () => { throw new Error('Receipt replay must not contact Stripe') })
      const httpCount = requests.length
      // Schema-owner-only forensic fixtures exercise replay defense even when a privileged
      // importer has bypassed triggers. Normal application and owner writes stay protected.
      const forceRefundFixture = async (data: Prisma.RefundUncheckedUpdateInput) => {
        if (!isolated || !org.startsWith('member_stripe_')) throw new Error('Owned corruption fixture required')
        await admin.$transaction(async tx => {
          const [database] = await tx.$queryRaw<Array<{ ownership: string | null }>>`
            SELECT shobj_description(oid, 'pg_database') ownership FROM pg_database WHERE datname=current_database()
          `
          if (!database?.ownership?.startsWith('STUVIN isolated ')) throw new Error('Owned clone required')
          await tx.$executeRawUnsafe('SET LOCAL session_replication_role = replica')
          await tx.refund.update({ where: { id: recorded.id }, data })
        })
      }
      const corruptRefundFixture = async (data: Prisma.RefundUncheckedUpdateInput) => {
        await expect(admin.refund.update({ where: { id: recorded.id }, data })).rejects.toThrow('IMMUTABLE_REFUND_RECORD')
        await forceRefundFixture(data)
      }
      const variants = ['amount', 'currency', 'reason', 'refund-status', 'refund-provider', 'provider-proof', 'refund-account',
        'refund-payment', 'capture-account', 'capture-provider', 'capture-amount', 'capture-detached', 'capture-intent',
        'invoice-currency', 'external-id', 'missing-result-id', 'result-json-null', 'result-array', 'result-id-number', 'foreign-result'] as const
      for (const variant of variants) {
        try {
          switch (variant) {
            case 'amount': await corruptRefundFixture({ amount: 51 }); break
            case 'currency': await corruptRefundFixture({ currency: 'USD' }); break
            case 'reason': await corruptRefundFixture({ reason: 'Different decision' }); break
            case 'refund-status': await corruptRefundFixture({ status: 'FAILED' }); break
            case 'refund-provider': await corruptRefundFixture({ provider: 'MANUAL' }); break
            case 'provider-proof': await corruptRefundFixture({ providerRefundId: 're_Other' }); break
            case 'refund-account': await corruptRefundFixture({ metadata: { stripeAccountId: 'acct_Other' } }); break
            case 'refund-payment': await corruptRefundFixture({ paymentId: otherPayment.id }); break
            case 'capture-account': await admin.payment.update({ where: { id: payment.id }, data: { metadata: { stripeAccountId: 'acct_Other', providerPaymentIntentId: 'pi_RefundReplayIntegrity' } } }); break
            case 'capture-provider': await admin.payment.update({ where: { id: payment.id }, data: { provider: 'MANUAL' } }); break
            case 'capture-amount': await admin.payment.update({ where: { id: payment.id }, data: { amount: 49 } }); break
            case 'capture-detached': await admin.payment.update({ where: { id: payment.id }, data: { invoiceId: null } }); break
            case 'capture-intent': await admin.payment.update({ where: { id: payment.id }, data: { metadata: { stripeAccountId: account } } }); break
            case 'invoice-currency': await admin.invoice.update({ where: { id: invoice.id }, data: { currency: 'USD' } }); break
            case 'external-id': await admin.memberProviderOperation.update({ where: { id: operation.id }, data: { externalId: 're_Other' } }); break
            case 'missing-result-id': await admin.memberProviderOperation.update({ where: { id: operation.id }, data: { result: {} } }); break
            case 'result-json-null': await admin.memberProviderOperation.update({ where: { id: operation.id }, data: { result: Prisma.JsonNull } }); break
            case 'result-array': await admin.memberProviderOperation.update({ where: { id: operation.id }, data: { result: [] } }); break
            case 'result-id-number': await admin.memberProviderOperation.update({ where: { id: operation.id }, data: { result: { refundId: 50 } } }); break
            case 'foreign-result': await admin.memberProviderOperation.update({ where: { id: operation.id }, data: { result: { refundId: foreign } } }); break
          }
          await expect(offline.handleProviderRefund(request), variant).rejects.toMatchObject({ code: 'PROVIDER_REFUND_RECONCILIATION_REQUIRED' })
        } finally {
          // Restore only this declared corruption fixture; replay itself must never repair financial facts.
          await forceRefundFixture({ paymentId: payment.id, amount: recorded.amount,
            currency: recorded.currency, reason: recorded.reason, status: recorded.status, provider: recorded.provider,
            providerRefundId: recorded.providerRefundId, metadata: recorded.metadata ?? Prisma.JsonNull })
          await admin.$transaction([
            admin.memberProviderOperation.update({ where: { id: operation.id }, data: { externalId: operation.externalId, result: { refundId: recorded.id } } }),
            admin.payment.update({ where: { id: payment.id }, data: { invoiceId: invoice.id, provider: payment.provider,
              amount: payment.amount, metadata: payment.metadata ?? Prisma.JsonNull } }),
            admin.invoice.update({ where: { id: invoice.id }, data: { currency: invoice.currency } }),
          ])
        }
        const replayed = await offline.handleProviderRefund(request)
        expect(replayed.id).toBe(recorded.id)
        expect(replayed).not.toHaveProperty('payment')
      }
      expect(requests).toHaveLength(httpCount)
      expect(await admin.refund.count({ where: { paymentId: payment.id } })).toBe(1)
      expect(await admin.auditLogBusiness.count({ where: { organizationId: org, entityId: recorded.id,
        action: 'MEMBER_PROVIDER_REFUND_RECORDED' } })).toBe(1)
    }, 30_000)

    it('never activates a refunded future period even though its original settlement timestamp is retained', async () => {
      const created = await service.createProviderManagedSubscription(
        input('refund-before-boundary'),
      )
      await service.handleProviderWebhook(
        paidEvent(created.mapping.externalSubscriptionId, 'BeforeRefund'),
      )
      const future = await service.handleProviderWebhook(
        paidEvent(
          created.mapping.externalSubscriptionId,
          'RefundFuture',
          periodEnd,
          nextPeriodEnd,
        ),
      )
      const payment = await admin.payment.findFirstOrThrow({
        where: { invoiceId: future.period!.invoiceId!, amount: { gt: 0 } },
      })
      remoteRefunds.set('re_Future', {
        id: 're_Future',
        object: 'refund',
        amount: 15000,
        currency: 'aud',
        status: 'succeeded',
        payment_intent: 'pi_RefundFuture',
        created: Math.floor(Date.now() / 1000),
      })
      await service.handleProviderRefund({
        organizationId: org,
        paymentId: payment.id,
        amount: 150,
        currency: 'AUD',
        providerRefundId: 're_Future',
        idempotencyKey: 'future-refund',
      })
      const result = await new MemberSubscriptionService(
        app,
      ).activateSettledPeriod({
        organizationId: org,
        periodId: future.period!.id,
        asOf: new Date(periodEnd * 1000),
      })
      expect(result.outcome).toBe('NOT_SETTLED')
      expect(
        (
          await admin.memberSubscriptionPeriod.findUniqueOrThrow({
            where: { id: future.period!.id },
          })
        ).status,
      ).toBe('REFUNDED')
      expect(
        (
          await admin.entitlement.findFirstOrThrow({
            where: { memberSubscriptionId: created.subscription.id },
          })
        ).remainingCredits,
      ).toBe(7)
    })
    async function activeMember(key: string) {
      const created = await service.createProviderManagedSubscription(
        input(`plan-${key}`),
      )
      await service.handleProviderWebhook(
        paidEvent(created.mapping.externalSubscriptionId, `Base${key}`),
      )
      return created
    }
    const change = (
      subscriptionId: string,
      key: string,
      immediate = true,
      down = false,
    ) => ({
      organizationId: org,
      subscriptionId,
      newOfferingId: down ? downgradeOffering : upgradeOffering,
      newPriceId: down ? downgradePrice : upgradePrice,
      immediate,
      businessOperationId: key,
    })
    it('requires tenant context and a verified paid active period for provider plan changes', async () => {
      const created = await service.createProviderManagedSubscription(
        input('plan-unpaid'),
      )
      await expect(
        service.changeProviderSubscriptionPlan({
          ...change(created.subscription.id, 'missing-context'),
          organizationId: undefined,
        }),
      ).rejects.toMatchObject({ code: 'ORGANIZATION_REQUIRED' })
      await expect(
        service.changeProviderSubscriptionPlan(
          change(created.subscription.id, 'unpaid-plan'),
        ),
      ).rejects.toMatchObject({
        code: 'PROVIDER_PLAN_REQUIRES_ACTIVE_SUBSCRIPTION',
      })
      await admin.memberSubscription.update({
        where: { id: created.subscription.id },
        data: { status: 'ACTIVE' },
      })
      await expect(
        service.changeProviderSubscriptionPlan(
          change(created.subscription.id, 'legacy-unsettled'),
        ),
      ).rejects.toMatchObject({ code: 'PROVIDER_CURRENT_PERIOD_UNSETTLED' })
    })
    it('keeps the paid old plan during SCA and applies the upgrade only after verified settlement', async () => {
      const created = await activeMember('Sca')
      requirePlanAction = true
      const request = change(created.subscription.id, 'sca-upgrade')
      const changed = await service.changeProviderSubscriptionPlan(request)
      requirePlanAction = false
      expect(changed.outcome).toBe('AWAITING_PROVIDER_SETTLEMENT')
      expect(changed.subscription.canonicalPriceId).toBe(price)
      expect(
        (
          await admin.entitlement.findFirstOrThrow({
            where: { memberSubscriptionId: created.subscription.id },
          })
        ).remainingCredits,
      ).toBe(7)
      const invoiceId = String(changed.providerInvoiceId)
      expect(
        await admin.invoice.count({
          where: { sourceKey: `stripe:${account}:${invoiceId}` },
        }),
      ).toBe(0)
      expect(
        (await service.changeProviderSubscriptionPlan(request)).outcome,
      ).toBe('AWAITING_PROVIDER_SETTLEMENT')
      payPending(created.mapping.externalSubscriptionId)
      await service.handleProviderWebhook(
        invoiceEvent(
          created.mapping.externalSubscriptionId,
          invoiceId,
          'evt_PlanScaPaid',
        ),
      )
      const local = await admin.memberSubscription.findUniqueOrThrow({
        where: { id: created.subscription.id },
      })
      expect(local).toMatchObject({
        canonicalPriceId: upgradePrice,
        offeringId: upgradeOffering,
        creditsPerPeriod: 11,
        pendingPriceId: null,
      })
      const entitlement = await admin.entitlement.findFirstOrThrow({
        where: { memberSubscriptionId: local.id },
      })
      expect(entitlement).toMatchObject({
        offeringId: upgradeOffering,
        remainingCredits: 11,
      })
      const invoice = await admin.invoice.findUniqueOrThrow({
        where: { sourceKey: `stripe:${account}:${invoiceId}` },
        include: { memberProviderSettlement: true, payments: true },
      })
      expect(invoice.amount.toString()).toBe('225')
      expect(invoice.payments[0]!.amount.toString()).toBe('225')
      expect(invoice.memberProviderSettlement?.pricingSnapshot).toMatchObject({
        totalMinor: 22500,
      })
      expect(
        (await service.changeProviderSubscriptionPlan(request)).outcome,
      ).toBe('APPLIED')
      await service.handleProviderWebhook(
        invoiceEvent(
          created.mapping.externalSubscriptionId,
          invoiceId,
          'evt_PlanScaDuplicate',
        ),
      )
      expect(
        (
          await admin.entitlement.findUniqueOrThrow({
            where: { id: entitlement.id },
          })
        ).remainingCredits,
      ).toBe(11)
      await service.handleProviderWebhook(
        invoiceEvent(
          created.mapping.externalSubscriptionId,
          'in_BaseSca',
          'evt_OldPriceDelivery',
        ),
      )
      expect(
        (
          await admin.memberSubscription.findUniqueOrThrow({
            where: { id: local.id },
          })
        ).canonicalPriceId,
      ).toBe(upgradePrice)
    })
    it('records a downgrade credit balance without inventing a cash refund or cash payment', async () => {
      const created = await activeMember('Downgrade')
      const changed = await service.changeProviderSubscriptionPlan(
        change(created.subscription.id, 'downgrade-now', true, true),
      )
      expect(changed.subscription.canonicalPriceId).toBe(price)
      const invoiceId = String(changed.providerInvoiceId)
      await service.handleProviderWebhook(
        invoiceEvent(
          created.mapping.externalSubscriptionId,
          invoiceId,
          'evt_DowngradePaid',
        ),
      )
      const invoice = await admin.invoice.findUniqueOrThrow({
        where: { sourceKey: `stripe:${account}:${invoiceId}` },
        include: { payments: true, memberProviderSettlement: true },
      })
      expect(invoice.amount.toString()).toBe('-25')
      expect(invoice.payments).toHaveLength(0)
      expect(invoice.memberProviderSettlement?.cashPaid.toString()).toBe('0')
      expect(invoice.memberProviderSettlement?.balanceAfter.toString()).toBe(
        '-25',
      )
      expect(
        (
          await admin.entitlement.findFirstOrThrow({
            where: { memberSubscriptionId: created.subscription.id },
          })
        ).remainingCredits,
      ).toBe(2)
    })
    it('separates existing customer credit from cash and does not call a cash refund a complete invoice refund', async () => {
      const created = await activeMember('CreditCash')
      const changed = await service.changeProviderSubscriptionPlan(
        change(created.subscription.id, 'credit-cash-upgrade'),
      )
      const invoiceId = String(changed.providerInvoiceId),
        invoice = remoteInvoices.get(invoiceId)!
      invoice.starting_balance = -10000
      invoice.amount_due = 12500
      invoice.amount_paid = 12500
      remotePayments.get(String(invoice.payment_intent))!.amount_received =
        12500
      await service.handleProviderWebhook(
        invoiceEvent(
          created.mapping.externalSubscriptionId,
          invoiceId,
          'evt_CreditCashPaid',
        ),
      )
      const localInvoice = await admin.invoice.findUniqueOrThrow({
        where: { sourceKey: `stripe:${account}:${invoiceId}` },
        include: { payments: true, memberProviderSettlement: true },
      })
      expect(localInvoice.amount.toString()).toBe('225')
      expect(localInvoice.payments[0]!.amount.toString()).toBe('125')
      expect(
        localInvoice.memberProviderSettlement?.balanceBefore.toString(),
      ).toBe('-100')
      remoteRefunds.set('re_OnlyCash', {
        id: 're_OnlyCash',
        object: 'refund',
        amount: 12500,
        currency: 'aud',
        status: 'succeeded',
        payment_intent: invoice.payment_intent,
        created: Math.floor(Date.now() / 1000),
      })
      await service.handleProviderRefund({
        organizationId: org,
        paymentId: localInvoice.payments[0]!.id,
        amount: 125,
        currency: 'AUD',
        providerRefundId: 're_OnlyCash',
        idempotencyKey: 'only-cash',
      })
      expect(
        (
          await admin.invoice.findUniqueOrThrow({
            where: { id: localInvoice.id },
          })
        ).status,
      ).toBe('PAID')
      expect(
        (
          await admin.entitlement.findFirstOrThrow({
            where: { memberSubscriptionId: created.subscription.id },
          })
        ).status,
      ).toBe('ACTIVE')
    })
    it('schedules the new price with preserved billing settings and grants its credits only at the paid boundary', async () => {
      const created = await activeMember('Scheduled')
      const request = change(created.subscription.id, 'schedule-plan', false)
      const changed = await service.changeProviderSubscriptionPlan(request)
      expect(changed.outcome).toBe('SCHEDULED_AT_PERIOD_END')
      expect(changed.subscription.canonicalPriceId).toBe(price)
      const scheduleId = String(changed.providerScheduleId)
      const call = requests.find(
        (r) =>
          r.path === `/v1/subscription_schedules/${scheduleId}` &&
          r.method === 'POST',
      )!
      expect(call.body.get('phases[1][discounts][0][discount]')).toBe(
        'di_Existing',
      )
      expect(call.body.get('phases[1][items][0][tax_rates][0]')).toBe(
        'txr_Existing',
      )
      expect(
        call.body.get('phases[1][invoice_settings][account_tax_ids][0]'),
      ).toBe('txi_Existing')
      const event = paidEvent(
        created.mapping.externalSubscriptionId,
        'ScheduledNewPeriod',
        periodEnd,
        nextPeriodEnd,
      )
      const invoice = remoteInvoices.get('in_ScheduledNewPeriod')!
      invoice.total = 30000
      invoice.subtotal = 30000
      invoice.amount_due = 30000
      invoice.amount_paid = 30000
      const line = (
        invoice.lines as { data: { price: { id: string }; amount: number }[] }
      ).data[0]!
      line.price.id = 'price_Upgrade'
      line.amount = 30000
      remotePayments.get('pi_ScheduledNewPeriod')!.amount_received = 30000
      const settled = await service.handleProviderWebhook(event)
      expect(settled.period?.status).toBe('SETTLED')
      expect(
        (
          await admin.memberSubscription.findUniqueOrThrow({
            where: { id: created.subscription.id },
          })
        ).canonicalPriceId,
      ).toBe(price)
      const activated = await new MemberSubscriptionService(
        app,
      ).activateSettledPeriod({
        organizationId: org,
        periodId: settled.period!.id,
        asOf: new Date(periodEnd * 1000),
      })
      expect(activated.entitlement).toMatchObject({
        offeringId: upgradeOffering,
        remainingCredits: 11,
      })
      expect(
        (await service.changeProviderSubscriptionPlan(request)).outcome,
      ).toBe('APPLIED')
    })
    it('recovers a lost immediate-change response without creating another invoice', async () => {
      const created = await activeMember('LostPlan')
      const request = change(created.subscription.id, 'lost-plan')
      requirePlanAction = true
      dropPlanResponse = true
      const before = remoteInvoices.size
      await expect(
        service.changeProviderSubscriptionPlan(request),
      ).rejects.toThrow()
      requirePlanAction = false
      expect(remoteInvoices.size).toBe(before + 1)
      expect(
        (
          await admin.memberSubscription.findUniqueOrThrow({
            where: { id: created.subscription.id },
          })
        ).pendingPriceId,
      ).toBeNull()
      const recovered = await service.changeProviderSubscriptionPlan(request)
      expect(recovered.outcome).toBe('AWAITING_PROVIDER_SETTLEMENT')
      expect(remoteInvoices.size).toBe(before + 1)
    })
    it.each(['create', 'update'] as const)(
      'recovers a lost schedule %s response without duplicate schedules',
      async (stage) => {
        const created = await activeMember(`LostSchedule${stage}`)
        const request = change(
          created.subscription.id,
          `lost-schedule-${stage}`,
          false,
        )
        const before = remoteSchedules.size
        if (stage === 'create') dropScheduleResponse = true
        else dropScheduleUpdateResponse = true
        await expect(
          service.changeProviderSubscriptionPlan(request),
        ).rejects.toThrow()
        const recovered = await service.changeProviderSubscriptionPlan(request)
        expect(recovered.outcome).toBe('SCHEDULED_AT_PERIOD_END')
        expect(remoteSchedules.size).toBe(before + 1)
      },
    )
    it('serializes competing plan commands and does not leave a second unresolved journal', async () => {
      const created = await activeMember('Competing')
      requirePlanAction = true
      const result = await Promise.allSettled([
        service.changeProviderSubscriptionPlan(
          change(created.subscription.id, 'compete-one'),
        ),
        service.changeProviderSubscriptionPlan(
          change(created.subscription.id, 'compete-two', true, true),
        ),
      ])
      requirePlanAction = false
      expect(result.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
      expect(result.filter((r) => r.status === 'rejected')).toHaveLength(1)
      const journals = await admin.memberProviderOperation.findMany({
        where: {
          organizationId: org,
          kind: 'PLAN_CHANGE',
          request: {
            path: ['subscriptionId'],
            equals: created.subscription.id,
          },
        },
      })
      expect(journals).toHaveLength(1)
    })
    it('expires an unpaid update without changing the paid plan or its credit balance', async () => {
      const created = await activeMember('ExpirePlan')
      requirePlanAction = true
      const request = change(created.subscription.id, 'expires-plan')
      const changed = await service.changeProviderSubscriptionPlan(request)
      requirePlanAction = false
      remoteInvoices.get(String(changed.providerInvoiceId))!.status = 'void'
      const remote = remoteSubscriptions.get(
        created.mapping.externalSubscriptionId,
      )!
      remote.pending_update = null
      remoteEvents.set('evt_PlanExpired', {
        id: 'evt_PlanExpired',
        object: 'event',
        type: 'customer.subscription.pending_update_expired',
        account,
        created: Math.floor(Date.now() / 1000),
        data: { object: { id: remote.id } },
      })
      const result = await service.handleProviderWebhook({
        organizationId: org,
        id: 'evt_PlanExpired',
        type: 'customer.subscription.pending_update_expired',
        providerAccountId: account,
        externalSubscriptionId: String(remote.id),
      })
      expect(result.outcome).toBe('PLAN_CHANGE_EXPIRED')
      expect(result.subscription).toMatchObject({
        canonicalPriceId: price,
        pendingPriceId: null,
      })
      expect(
        (
          await admin.entitlement.findFirstOrThrow({
            where: { memberSubscriptionId: created.subscription.id },
          })
        ).remainingCredits,
      ).toBe(7)
      expect(
        (await service.changeProviderSubscriptionPlan(request)).outcome,
      ).toBe('EXPIRED')
    })
    it('releases a future schedule when canceling renewal and preserves paid current access', async () => {
      const created = await activeMember('CancelSchedule')
      const request = change(
        created.subscription.id,
        'cancel-scheduled-plan',
        false,
      )
      const planned = await service.changeProviderSubscriptionPlan(request)
      const canceled = await service.cancelProviderSubscription({
        organizationId: org,
        subscriptionId: created.subscription.id,
        businessOperationId: 'cancel-scheduled-renewal',
      })
      expect(canceled.subscription).toMatchObject({
        status: 'CANCELING',
        canonicalPriceId: price,
        pendingPriceId: null,
      })
      expect(
        remoteSchedules.get(String(planned.providerScheduleId))?.status,
      ).toBe('released')
      expect(
        remoteSubscriptions.get(created.mapping.externalSubscriptionId)
          ?.schedule,
      ).toBeNull()
      expect(
        (await service.changeProviderSubscriptionPlan(request)).outcome,
      ).toBe('CANCELED')
      expect(
        (
          await admin.entitlement.findFirstOrThrow({
            where: { memberSubscriptionId: created.subscription.id },
          })
        ).status,
      ).toBe('ACTIVE')
    })
    it('voids an unpaid pending-change invoice before canceling renewal', async () => {
      const created = await activeMember('VoidPending')
      requirePlanAction = true
      const planned = await service.changeProviderSubscriptionPlan(
        change(created.subscription.id, 'void-pending-plan'),
      )
      requirePlanAction = false
      await service.cancelProviderSubscription({
        organizationId: org,
        subscriptionId: created.subscription.id,
        businessOperationId: 'void-plan-cancel',
      })
      expect(
        remoteInvoices.get(String(planned.providerInvoiceId))?.status,
      ).toBe('void')
      expect(
        remoteSubscriptions.get(created.mapping.externalSubscriptionId)
          ?.pending_update,
      ).toBeNull()
      expect(
        (
          await admin.memberSubscription.findUniqueOrThrow({
            where: { id: created.subscription.id },
          })
        ).pendingPriceId,
      ).toBeNull()
    })
    it('rejects a modified commercial snapshot and can replay the real event after the snapshot is repaired', async () => {
      const created = await activeMember('Snapshot')
      const planned = await service.changeProviderSubscriptionPlan(
        change(created.subscription.id, 'snapshot-plan'),
      )
      const mapping =
        await admin.memberProviderSubscriptionMapping.findUniqueOrThrow({
          where: { id: created.mapping.id },
        })
      const metadata = mapping.metadata as Record<string, unknown>,
        pending = metadata.pendingPlanChange as Record<string, unknown>
      await admin.memberProviderSubscriptionMapping.update({
        where: { id: mapping.id },
        data: {
          metadata: {
            ...metadata,
            pendingPlanChange: { ...pending, creditsPerPeriod: 1000 },
          },
        },
      })
      const event = invoiceEvent(
        created.mapping.externalSubscriptionId,
        String(planned.providerInvoiceId),
        'evt_ValidateSnapshot',
      )
      await expect(service.handleProviderWebhook(event)).rejects.toMatchObject({
        code: 'INVALID_PROVIDER_PLAN_SNAPSHOT',
      })
      expect(
        (
          await admin.entitlement.findFirstOrThrow({
            where: { memberSubscriptionId: created.subscription.id },
          })
        ).remainingCredits,
      ).toBe(7)
      await admin.memberProviderSubscriptionMapping.update({
        where: { id: mapping.id },
        data: { metadata: mapping.metadata! },
      })
      await service.handleProviderWebhook(event)
      expect(
        (
          await admin.entitlement.findFirstOrThrow({
            where: { memberSubscriptionId: created.subscription.id },
          })
        ).remainingCredits,
      ).toBe(11)
    })
    it('accepts pending_update_applied only for the matching subscription and its paid invoice', async () => {
      const created = await activeMember('AppliedEvent')
      requirePlanAction = true
      const planned = await service.changeProviderSubscriptionPlan(
        change(created.subscription.id, 'applied-event'),
      )
      requirePlanAction = false
      payPending(created.mapping.externalSubscriptionId)
      const eventId = 'evt_PendingApplied'
      remoteEvents.set(eventId, {
        id: eventId,
        object: 'event',
        type: 'customer.subscription.pending_update_applied',
        account,
        created: Math.floor(Date.now() / 1000),
        data: { object: { id: 'sub_someoneElse' } },
      })
      const event = {
        organizationId: org,
        id: eventId,
        type: 'customer.subscription.pending_update_applied',
        providerAccountId: account,
        externalSubscriptionId: created.mapping.externalSubscriptionId,
      }
      await expect(service.handleProviderWebhook(event)).rejects.toMatchObject({
        code: 'PROVIDER_EVENT_INVALID',
      })
      remoteEvents.get(eventId)!.data = {
        object: { id: created.mapping.externalSubscriptionId },
      }
      await service.handleProviderWebhook(event)
      const invoice = await admin.invoice.findUniqueOrThrow({
        where: {
          sourceKey: `stripe:${account}:${String(planned.providerInvoiceId)}`,
        },
      })
      expect(invoice.status).toBe('PAID')
      expect(
        (
          await admin.memberSubscription.findUniqueOrThrow({
            where: { id: created.subscription.id },
          })
        ).canonicalPriceId,
      ).toBe(upgradePrice)
    })
    it('refuses a paid invoice while the provider still holds the plan update pending', async () => {
      const created = await activeMember('NotApplied')
      requirePlanAction = true
      const planned = await service.changeProviderSubscriptionPlan(
        change(created.subscription.id, 'not-applied'),
      )
      requirePlanAction = false
      const invoice = remoteInvoices.get(String(planned.providerInvoiceId))!
      invoice.paid = true
      invoice.status = 'paid'
      invoice.amount_paid = invoice.amount_due
      invoice.amount_remaining = 0
      invoice.ending_balance = 0
      invoice.status_transitions = { paid_at: Math.floor(Date.now() / 1000) }
      const event = invoiceEvent(
        created.mapping.externalSubscriptionId,
        String(planned.providerInvoiceId),
        'evt_NotApplied',
      )
      await expect(service.handleProviderWebhook(event)).rejects.toMatchObject({
        code: 'PROVIDER_PLAN_NOT_APPLIED',
      })
      expect(
        (
          await admin.entitlement.findFirstOrThrow({
            where: { memberSubscriptionId: created.subscription.id },
          })
        ).remainingCredits,
      ).toBe(7)
      payPending(created.mapping.externalSubscriptionId)
      await service.handleProviderWebhook(event)
      expect(
        (
          await admin.entitlement.findFirstOrThrow({
            where: { memberSubscriptionId: created.subscription.id },
          })
        ).remainingCredits,
      ).toBe(11)
    })
    it('rejects cross-studio prices, a forged subscription owner and an arbitrary extra invoice line', async () => {
      const created = await activeMember('Ownership')
      await admin.organization.update({
        where: { id: orgB },
        data: {
          settings: {
            finance: {
              stripeConnectedAccountId: 'acct_StudioBeta',
              stripeAccountStatus: 'active',
              chargesEnabled: true,
              payoutsEnabled: true,
            },
          },
        },
      })
      await expect(
        service.changeProviderSubscriptionPlan({
          ...change(created.subscription.id, 'cross-plan'),
          organizationId: orgB,
        }),
      ).rejects.toMatchObject({ code: 'OFFERING_NOT_FOUND' })
      const remote = remoteSubscriptions.get(
          created.mapping.externalSubscriptionId,
        )!,
        metadata = remote.metadata
      remote.metadata = {
        organizationId: orgB,
        memberSubscriptionId: created.subscription.id,
        customerProfileId: profileB,
      }
      await expect(
        service.changeProviderSubscriptionPlan(
          change(created.subscription.id, 'forged-plan-owner'),
        ),
      ).rejects.toMatchObject({ code: 'MERCHANT_BOUNDARY_VIOLATION' })
      remoteSubscriptions.get(
        created.mapping.externalSubscriptionId,
      )!.metadata = metadata
      const planned = await service.changeProviderSubscriptionPlan(
        change(created.subscription.id, 'forged-plan-owner'),
      )
      const invoice = remoteInvoices.get(String(planned.providerInvoiceId))!
      const lines = (invoice.lines as { data: Record<string, unknown>[] }).data
      lines.push({
        ...lines[0],
        id: 'il_Extra',
        type: 'invoiceitem',
        proration: false,
        subscription: null,
        amount: 1000,
      })
      await expect(
        service.handleProviderWebhook(
          invoiceEvent(
            created.mapping.externalSubscriptionId,
            String(planned.providerInvoiceId),
            'evt_ExtraLine',
          ),
        ),
      ).rejects.toMatchObject({
        code: 'PROVIDER_INVOICE_RECONCILIATION_REQUIRED',
      })
      expect(
        (
          await admin.entitlement.findFirstOrThrow({
            where: { memberSubscriptionId: created.subscription.id },
          })
        ).remainingCredits,
      ).toBe(7)
    })
    it('rejects inconsistent provider balance facts without persisting a false settlement', async () => {
      const created = await activeMember('BadBalance')
      const planned = await service.changeProviderSubscriptionPlan(
        change(created.subscription.id, 'bad-balance'),
      )
      const invoiceId = String(planned.providerInvoiceId)
      remoteInvoices.get(invoiceId)!.ending_balance = -100
      await expect(
        service.handleProviderWebhook(
          invoiceEvent(
            created.mapping.externalSubscriptionId,
            invoiceId,
            'evt_BadBalance',
          ),
        ),
      ).rejects.toMatchObject({
        code: 'PROVIDER_INVOICE_RECONCILIATION_REQUIRED',
      })
      expect(
        await admin.invoice.count({
          where: { sourceKey: `stripe:${account}:${invoiceId}` },
        }),
      ).toBe(0)
      expect(
        await context((tx) =>
          tx.memberProviderInvoiceSettlement.count({
            where: { externalInvoiceId: invoiceId },
          }),
        ),
      ).toBe(0)
    })
    it('serializes twelve retries of the same immediate plan command into one provider invoice', async () => {
      const created = await activeMember('SamePlan')
      const before = remoteInvoices.size
      requirePlanAction = true
      const request = change(created.subscription.id, 'same-plan-twelve')
      const results = await Promise.all(
        Array.from({ length: 12 }, () =>
          service.changeProviderSubscriptionPlan(request),
        ),
      )
      requirePlanAction = false
      expect(remoteInvoices.size).toBe(before + 1)
      expect(new Set(results.map((r) => r.providerInvoiceId)).size).toBe(1)
      expect(
        results.every((r) => r.outcome === 'AWAITING_PROVIDER_SETTLEMENT'),
      ).toBe(true)
    }, 30_000)
    it('refuses to repeat an unknown plan command after the provider key retention window', async () => {
      const created = await activeMember('OldPlan')
      const request = change(created.subscription.id, 'old-plan-intent')
      dropPlanResponse = true
      requirePlanAction = true
      await expect(
        service.changeProviderSubscriptionPlan(request),
      ).rejects.toThrow()
      requirePlanAction = false
      await admin.memberProviderOperation.updateMany({
        where: {
          organizationId: org,
          kind: 'PLAN_CHANGE',
          businessKey: request.businessOperationId,
        },
        data: { createdAt: new Date(Date.now() - 25 * 3600_000) },
      })
      const before = remoteInvoices.size
      await expect(
        service.changeProviderSubscriptionPlan(request),
      ).rejects.toMatchObject({ code: 'PROVIDER_RECONCILIATION_REQUIRED' })
      expect(remoteInvoices.size).toBe(before)
    })
    it('enforces settlement RLS, matching invoice studio and the cash/balance equation in PostgreSQL', async () => {
      expect(await app.memberProviderInvoiceSettlement.count()).toBe(0)
      expect(
        await withTenantContext(
          orgB,
          (tx) => tx.memberProviderInvoiceSettlement.count(),
          app,
        ),
      ).toBe(0)
      const data = {
        organizationId: orgB,
        invoiceId: 'assigned-after-create',
        providerAccountId: 'acct_StudioBeta',
        externalInvoiceId: 'in_WrongStudio',
        currency: 'AUD',
        totalAmount: 150,
        cashPaid: 150,
        balanceBefore: 0,
        balanceAfter: 0,
        pricingSnapshot: {},
        settledAt: new Date(),
      }
      const created = await service.createProviderManagedSubscription(
        input('invalid-settlement-check'),
      )
      const pendingInvoice = await admin.invoice.create({
        data: {
          organizationId: org,
          customerProfileId: profile,
          sourceType: 'MEMBER_SUBSCRIPTION',
          sourceId: created.subscription.id,
          sourceKey: `check:${suffix}`,
          amount: 150,
          currency: 'AUD',
          pricingSourceType: 'OFFERING_PRICE',
          pricingSourceId: price,
          description: 'Constraint verification',
          paymentCode: `STV${suffix}`,
        },
      })
      data.invoiceId = pendingInvoice.id
      await expect(
        admin.memberProviderInvoiceSettlement.create({ data }),
      ).rejects.toMatchObject({ code: 'P2003' })
      await expect(
        context((tx) =>
          tx.memberProviderInvoiceSettlement.create({
            data: {
              ...data,
              organizationId: org,
              invoiceId: pendingInvoice.id,
              externalInvoiceId: 'in_InvalidEquation',
              cashPaid: 140,
            },
          }),
        ),
      ).rejects.toThrow()
      expect(
        await context((tx) =>
          tx.memberProviderInvoiceSettlement.count({
            where: { invoiceId: pendingInvoice.id },
          }),
        ),
      ).toBe(0)
    })
    it('keeps a complete credit ledger when switching a credit plan to unlimited access', async () => {
      const created = await activeMember('UnlimitedPlan')
      await admin.offering.update({
        where: { id: upgradeOffering },
        data: { entitlementType: 'UNLIMITED', creditsPerPeriod: null },
      })
      try {
        const planned = await service.changeProviderSubscriptionPlan(
          change(created.subscription.id, 'switch-unlimited'),
        )
        await service.handleProviderWebhook(
          invoiceEvent(
            created.mapping.externalSubscriptionId,
            String(planned.providerInvoiceId),
            'evt_UnlimitedPaid',
          ),
        )
        const entitlement = await admin.entitlement.findFirstOrThrow({
          where: { memberSubscriptionId: created.subscription.id },
        })
        expect(entitlement).toMatchObject({
          remainingCredits: null,
          initialCredits: null,
          offeringId: upgradeOffering,
        })
        const total = await admin.creditLedgerEntry.aggregate({
          where: { entitlementId: entitlement.id },
          _sum: { amount: true },
        })
        expect(total._sum.amount).toBe(0)
        expect(
          await admin.creditLedgerEntry.count({
            where: {
              entitlementId: entitlement.id,
              type: 'CREDIT_FORFEITED',
              amount: -7,
            },
          }),
        ).toBe(1)
      } finally {
        await admin.offering.update({
          where: { id: upgradeOffering },
          data: { entitlementType: 'CREDIT_BASED', creditsPerPeriod: 11 },
        })
      }
    })
    it('rejects period drift and prepaid future periods before issuing provider plan mutations', async () => {
      const created = await activeMember('PeriodDrift')
      const remote = remoteSubscriptions.get(
        created.mapping.externalSubscriptionId,
      )!
      remote.current_period_end = periodEnd + 86400
      const before = requests.filter(
        (r) =>
          r.method === 'POST' &&
          r.path ===
            `/v1/subscriptions/${created.mapping.externalSubscriptionId}`,
      ).length
      await expect(
        service.changeProviderSubscriptionPlan(
          change(created.subscription.id, 'period-drift-plan'),
        ),
      ).rejects.toMatchObject({ code: 'PROVIDER_PERIOD_DRIFT' })
      expect(
        requests.filter(
          (r) =>
            r.method === 'POST' &&
            r.path ===
              `/v1/subscriptions/${created.mapping.externalSubscriptionId}`,
        ),
      ).toHaveLength(before)
      remoteSubscriptions.get(
        created.mapping.externalSubscriptionId,
      )!.current_period_end = periodEnd
      await service.handleProviderWebhook(
        paidEvent(
          created.mapping.externalSubscriptionId,
          'FuturePrepaidBlock',
          periodEnd,
          nextPeriodEnd,
        ),
      )
      await expect(
        service.changeProviderSubscriptionPlan(
          change(created.subscription.id, 'period-drift-plan'),
        ),
      ).rejects.toMatchObject({ code: 'PROVIDER_PREPAID_PERIOD_CONFLICT' })
    })
    it('refuses a changed plan payload on an already-committed operation key', async () => {
      const created = await activeMember('KeyConflict')
      const request = change(
        created.subscription.id,
        'plan-key-conflict',
        false,
      )
      await service.changeProviderSubscriptionPlan(request)
      const before = remoteSchedules.size
      await expect(
        service.changeProviderSubscriptionPlan({
          ...request,
          newPriceId: downgradePrice,
          newOfferingId: downgradeOffering,
        }),
      ).rejects.toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' })
      expect(remoteSchedules.size).toBe(before)
    })
    it('enforces RLS on journal writes and rejects journals without a real studio', async () => {
      const data = {
        organizationId: org,
        kind: 'CUSTOMER_CREATE',
        businessKey: 'invalid-boundary',
        requestHash: '0'.repeat(64),
        request: {},
      }
      await expect(
        withTenantContext(
          orgB,
          (tx) => tx.memberProviderOperation.create({ data }),
          app,
        ),
      ).rejects.toThrow()
      await expect(
        admin.memberProviderOperation.create({
          data: { ...data, organizationId: `nonexistent_${suffix}` },
        }),
      ).rejects.toMatchObject({ code: 'P2003' })
      expect(
        await context((tx) =>
          tx.memberProviderOperation.count({
            where: { businessKey: data.businessKey },
          }),
        ),
      ).toBe(0)
    })
  },
)
