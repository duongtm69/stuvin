/** Allocated TEST account/clone only. Declared-event cases do not certify SCA, signed ingress or refunds. */
import { describe, expect, beforeAll, afterAll } from 'vitest'
import type Stripe from 'stripe'
import { Prisma, type PrismaClient } from '@stuvin/db'
import { createStripeCertificationFixture } from './helpers/stripe-certification-fixture.ts'
import { drainedTest } from './helpers/drained-test.ts'
import {
  StripeCustomerService,
  StripeSubscriptionService,
  StripePriceService,
  StripeWebhookService,
  StripeWebhookProcessor,
  StripeReconciliationService,
  getPlatformPlanPrice,
} from '../src/index.ts'

const rawKey = process.env.STRIPE_SECRET_KEY

const hasValidTestKey = Boolean(
  rawKey &&
  typeof rawKey === 'string' &&
  (rawKey.startsWith('sk_test_') || rawKey.startsWith('rk_test_')) &&
  !rawKey.includes('placeholder'),
)

const describeLive = process.env.RUN_LIVE_STRIPE_CERTIFICATION === 'true' ? describe : describe.skip

describeLive('STUVIN allocated Stripe TEST API and declared-event checks — coverage is case-specific', () => {
  const fixture = createStripeCertificationFixture({ country: 'AU', currency: 'aud' }), { it, track, drain } = drainedTest()
  let prisma: PrismaClient
  let stripe: Stripe
  let customerService: StripeCustomerService
  let subscriptionService: StripeSubscriptionService
  let priceService: StripePriceService
  let webhookService: StripeWebhookService
  let reconciliationService: StripeReconciliationService
  let canonicalPriceId: string

  beforeAll(() => track((async () => {
    if (!hasValidTestKey) {
      throw new Error('REAL_STRIPE_TEST_CREDENTIALS_REQUIRED: Valid sk_test_ credentials not detected in environment')
    }
    await fixture.open()
    stripe = fixture.stripe
    // Owner is used only for declared fixture construction; runtime assertions below use fixture.app.
    prisma = fixture.owner
    customerService = new StripeCustomerService(fixture.platform)
    subscriptionService = new StripeSubscriptionService(fixture.platform)
    priceService = new StripePriceService(fixture.platform)
    webhookService = new StripeWebhookService(fixture.platform)
    reconciliationService = new StripeReconciliationService(fixture.platform)

    // Pre-seed canonical Stripe Product & Price for PROFESSIONAL / MONTHLY / AUD
    const product = await stripe.products.create({
      name: `STUVIN Studio Professional ${Date.now()}`,
      metadata: { planTier: 'PROFESSIONAL' },
    })
    const price = await stripe.prices.create({
      product: product.id,
      unit_amount: 9900,
      currency: 'aud',
      recurring: { interval: 'month' },
    })
    canonicalPriceId = price.id

    await fixture.assertAllocation()
    await priceService.registerStripePriceMapping({
      planTier: 'PROFESSIONAL',
      billingCycle: 'MONTHLY',
      currency: 'AUD',
      externalPriceId: price.id,
      externalProductId: product.id,
    })
  })()))
  afterAll(async () => { await drain(); await fixture.cleanup() }, 120000)

  // ============================================================
  // SECTION 1: CREDENTIAL MODE
  // ============================================================
  it('Section 1 & 2: verifies test credential mode, retrieves account metadata, captures Request-Ids', async () => {
    expect(rawKey!.startsWith('sk_test_') || rawKey!.startsWith('rk_test_')).toBe(true)
    expect(rawKey!.startsWith('sk_live_')).toBe(false)
    expect(rawKey!.startsWith('pk_live_')).toBe(false)

    const account = await stripe.accounts.retrieve()
    const reqId = (account as unknown as { lastResponse?: { requestId?: string } }).lastResponse?.requestId

    console.log(`[Cert Section 1] Stripe Mode: TEST`)
    console.log(`[Cert Section 1] Account ID: ${account.id} (req: ${reqId})`)
    console.log(`[Cert Section 1] Country: ${account.country}`)
    console.log(`[Cert Section 1] Default Currency: ${account.default_currency}`)

    expect(account.id).toMatch(/^acct_/)
    expect(account.country).toBe('AU')
    expect(account.default_currency).toBe('aud')
    expect(reqId).toMatch(/^req_/)
  })

  // ============================================================
  // SECTION 3: REAL STRIPE OBJECT CREATION AND RETRIEVAL
  // ============================================================
  it('Section 3: creates real TEST Customer, Price, Subscription, Invoice, PaymentIntent, Test Clock and retrieves every object', async () => {
    const frozenTime = Math.floor(Date.now() / 1000)

    // Clock
    const clock = await stripe.testHelpers.testClocks.create({
      frozen_time: frozenTime,
      name: `R3 Cert Clock ${Date.now()}`,
    })
    const clockRetrieved = await stripe.testHelpers.testClocks.retrieve(clock.id)
    expect(clockRetrieved.id).toBe(clock.id)

    // Customer
    const customer = await stripe.customers.create({
      name: 'R3 Cert Studio',
      email: `r3-cert-${Date.now()}@example.com`,
      test_clock: clock.id,
    })
    const customerRetrieved = await stripe.customers.retrieve(customer.id)
    expect(customerRetrieved.id).toBe(customer.id)

    // Product & Price
    const product = await stripe.products.create({ name: `R3 Cert Plan ${Date.now()}` })
    const price = await stripe.prices.create({
      product: product.id,
      unit_amount: 9900,
      currency: 'aud',
      recurring: { interval: 'month' },
    })
    const priceRetrieved = await stripe.prices.retrieve(price.id)
    expect(priceRetrieved.id).toBe(price.id)

    // Subscription
    const subscription = await stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: price.id }],
      payment_behavior: 'default_incomplete',
      expand: ['latest_invoice.payment_intent'],
    })
    const subRetrieved = await stripe.subscriptions.retrieve(subscription.id)
    expect(subRetrieved.id).toBe(subscription.id)

    // Invoice & PaymentIntent
    const latestInvoice = subscription.latest_invoice as Stripe.Invoice
    const invoiceRetrieved = await stripe.invoices.retrieve(latestInvoice.id)
    expect(invoiceRetrieved.id).toBe(latestInvoice.id)

    const paymentIntent = latestInvoice.payment_intent as Stripe.PaymentIntent
    const piRetrieved = await stripe.paymentIntents.retrieve(paymentIntent.id)
    expect(piRetrieved.id).toBe(paymentIntent.id)

    console.log(`[Cert Section 3] Verified real objects: clock=${clock.id}, cus=${customer.id}, price=${price.id}, sub=${subscription.id}, in=${latestInvoice.id}, pi=${paymentIntent.id}`)
  }, 60000)

  // ============================================================
  // SECTION 4: CUSTOMER MAPPING & CONCURRENCY
  // ============================================================
  it('Section 4: creates canonical Stripe Customer and guarantees single mapping across 20 concurrent getOrCreate requests', async () => {
    const testOrgId = fixture.organizationId('section_4')
    await prisma.organization.create({
      data: {
        id: testOrgId,
        name: 'Concurrency Test Studio',
        slug: `concurrency-test-${Date.now()}`,
        planTier: 'FREE',
      },
    })

    // Run 20 concurrent getOrCreate calls
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        customerService.getOrCreatePlatformCustomer({
          organizationId: testOrgId,
          orgName: 'Concurrency Test Studio',
          ownerEmail: `${testOrgId}@example.com`,
        }),
      ),
    )

    const firstId = results[0]!.externalCustomerId
    expect(results.every((r) => r.externalCustomerId === firstId)).toBe(true)

    // Verify DB count
    const mappingCount = await fixture.app(testOrgId, tx => tx.providerCustomerMapping.count({
      where: { domain: 'PLATFORM', entityId: testOrgId, provider: 'STRIPE' },
    }))
    expect(mappingCount).toBe(1)

    // Verify Stripe customer
    const stripeCust = await stripe.customers.retrieve(firstId)
    expect(stripeCust.id).toBe(firstId)
    console.log(`[Cert Section 4] Customer mapping safe: ${firstId} (count: 1 across 20 concurrent requests)`)
  }, 60000)

  // ============================================================
  // SECTION 5: CANONICAL PRICE RESOLUTION
  // ============================================================
  it('Section 5: resolves canonical STUVIN price server-side and matches Stripe Price attributes', async () => {
    // Canonical Professional monthly price: AUD 99.00
    const canonicalPriceDef = getPlatformPlanPrice('PROFESSIONAL', 'MONTHLY', 'AUD')
    expect(Number(canonicalPriceDef.amount.amount)).toBe(99)
    expect(canonicalPriceDef.currency).toBe('AUD')

    // Retrieve mapped Stripe price
    const retrievedPrice = await stripe.prices.retrieve(canonicalPriceId)
    expect(retrievedPrice.currency.toUpperCase()).toBe('AUD')
    expect(retrievedPrice.unit_amount).toBe(9900)
    expect(retrievedPrice.recurring?.interval).toBe('month')
    expect(retrievedPrice.active).toBe(true)
    console.log(`[Cert Section 5] Canonical price matched: ${retrievedPrice.id} AUD 99.00/month`)
  })

  // ============================================================
  // SECTION 6: INITIAL NATIVE SUBSCRIPTION & UNPAID SAFETY
  // ============================================================
  it('Section 6: creates native default_incomplete subscription; proves unpaid subscription grants NO paid tier', async () => {
    const testOrgId = fixture.organizationId('section_6')
    await prisma.organization.create({
      data: {
        id: testOrgId,
        name: 'Initial Sub Test Studio',
        slug: `init-sub-${Date.now()}`,
        planTier: 'FREE',
      },
    })

    await customerService.getOrCreatePlatformCustomer({
      organizationId: testOrgId,
      orgName: 'Initial Sub Studio',
      ownerEmail: `${testOrgId}@example.com`,
    })

    // Create native subscription using registered canonical price
    const subResult = await subscriptionService.createNativeStripeSubscription({
      organizationId: testOrgId,
      planTier: 'PROFESSIONAL',
      billingCycle: 'MONTHLY',
      currency: 'AUD',
      businessOperationId: fixture.id('biz_init'),
    })

    expect(subResult.status).toBe('incomplete')
    expect(subResult.stripeSubscriptionId).toMatch(/^sub_/)

    // Check DB state: entitlement must remain FREE before payment!
    const orgAfter = await fixture.app(testOrgId, tx => tx.organization.findUnique({ where: { id: testOrgId } }))
    expect(orgAfter?.planTier).toBe('FREE')

    const platformSub = await fixture.app(testOrgId, tx => tx.platformSubscription.findUnique({ where: { organizationId: testOrgId } }))
    expect(platformSub?.pendingPlanTier).toBe('PROFESSIONAL')
    expect(platformSub?.planTier).toBe('FREE')

    console.log(`[Cert Section 6] Unpaid subscription created: ${subResult.subscription.id}, org tier correctly remains FREE`)
  }, 60000)

  // ============================================================
  // SECTION 7: DECLARED OUT-OF-BAND SETTLEMENT (NOT SCA)
  // ============================================================
  it('Section 7: declared out-of-band invoice settlement; does not certify SCA challenge handling', async () => {
    const testOrgId = fixture.organizationId('section_7')
    await prisma.organization.create({
      data: {
        id: testOrgId,
        name: 'SCA Test Studio',
        slug: `sca-test-${Date.now()}`,
        planTier: 'FREE',
      },
    })

    await customerService.getOrCreatePlatformCustomer({
      organizationId: testOrgId,
      orgName: 'SCA Studio',
      ownerEmail: `${testOrgId}@example.com`,
    })

    // Native subscription creation
    await subscriptionService.createNativeStripeSubscription({
      organizationId: testOrgId,
      planTier: 'PROFESSIONAL',
      billingCycle: 'MONTHLY',
      currency: 'AUD',
      businessOperationId: fixture.id('biz_sca'),
    })

    const dbSub = await fixture.app(testOrgId, tx => tx.platformSubscription.findUnique({
      where: { organizationId: testOrgId },
      include: { invoices: true },
    }))
    expect(dbSub?.invoices.length).toBe(1)
    const dbInvoice = dbSub!.invoices[0]!
    expect(dbInvoice.status).toBe('PENDING')

    // 1. Before payment: no PlatformPayment, invoice not PAID, paid tier not active
    const paymentsBefore = await fixture.app(testOrgId, tx => tx.platformPayment.count({
      where: { organizationId: testOrgId },
    }))
    expect(paymentsBefore).toBe(0)
    // Owner independently checks true absence; app RLS filtering alone cannot prove it.
    expect(await prisma.platformPayment.count({ where: { organizationId: testOrgId } })).toBe(0)

    const orgBefore = await fixture.app(testOrgId, tx => tx.organization.findUnique({ where: { id: testOrgId } }))
    expect(orgBefore?.planTier).toBe('FREE')

    // 2. Out-of-band payment confirmed on Stripe
    const stripeInvoiceId = dbInvoice.stripeInvoiceId!
    const paidInvoice = await stripe.invoices.pay(stripeInvoiceId, { paid_out_of_band: true })
    expect(paidInvoice.status).toBe('paid')

    // 3. Process a declared invoice.paid event; this bypasses signed HTTP ingress.
    const paidEvent = {
      id: fixture.id('evt_sca_paid'),
      object: 'event',
      api_version: '2025-02-24.acacia',
      created: Math.floor(Date.now() / 1000),
      type: 'invoice.paid',
      data: {
        object: {
          ...paidInvoice,
          metadata: { organizationId: testOrgId, invoiceId: dbInvoice.id },
        },
      },
      livemode: false,
    } as unknown as Stripe.Event

    await fixture.declaredEvent(paidEvent, event => webhookService.processEvent(event))

    // 4. Verify canonical settlement
    const paymentsAfter = await fixture.app(testOrgId, tx => tx.platformPayment.findMany({
      where: { organizationId: testOrgId },
    }))
    expect(paymentsAfter.length).toBe(1)
    expect(Number(paymentsAfter[0]!.amount)).toBe(99)

    const pSubAfter = await fixture.app(testOrgId, tx => tx.platformSubscription.findUnique({ where: { organizationId: testOrgId } }))
    expect(pSubAfter?.status).toBe('ACTIVE')
    expect(pSubAfter?.planTier).toBe('PROFESSIONAL')

    const orgAfter = await fixture.app(testOrgId, tx => tx.organization.findUnique({ where: { id: testOrgId } }))
    expect(orgAfter?.planTier).toBe('PROFESSIONAL')

    console.log(`[Cert Section 7] Declared out-of-band event processed. Exactly 1 payment, plan activated: ${orgAfter?.planTier}`)
  }, 60000)

  // ============================================================
  // SECTION 8: DECLARED EVENT PROCESSOR (NOT SIGNED HTTP/WORKER CLAIM)
  // ============================================================
  it('Section 8: declared persisted event processor and duplicate idempotency; no signed HTTP or worker-claim proof', async () => {
    const testOrgId = fixture.organizationId('section_8')
    await prisma.organization.create({
      data: {
        id: testOrgId,
        name: 'Async Pipeline Studio',
        slug: `async-test-${Date.now()}`,
        planTier: 'FREE',
      },
    })

    await customerService.getOrCreatePlatformCustomer({
      organizationId: testOrgId,
      orgName: 'Async Pipeline Studio',
      ownerEmail: `${testOrgId}@example.com`,
    })

    await subscriptionService.createNativeStripeSubscription({
      organizationId: testOrgId,
      planTier: 'PROFESSIONAL',
      billingCycle: 'MONTHLY',
      currency: 'AUD',
      businessOperationId: fixture.id('biz_async'),
    })

    const dbSub = await fixture.app(testOrgId, tx => tx.platformSubscription.findUnique({
      where: { organizationId: testOrgId },
      include: { invoices: true },
    }))
    const dbInvoice = dbSub!.invoices[0]!
    const paidInvoice = await stripe.invoices.pay(dbInvoice.stripeInvoiceId!, { paid_out_of_band: true })

    // Declared event built from a remote invoice; provider signature/HTTP is not exercised.
    const eventId = fixture.id('evt_real_async')
    const stripeEvent = {
      id: eventId,
      object: 'event',
      api_version: '2025-02-24.acacia',
      created: Math.floor(Date.now() / 1000),
      type: 'invoice.paid',
      data: {
        object: {
          ...paidInvoice,
          metadata: { organizationId: testOrgId, invoiceId: dbInvoice.id },
        },
      },
      livemode: false,
    } as unknown as Stripe.Event

    // Ingest into PlatformPaymentEvent (PENDING) & OutboxEvent (PENDING) with correct schema
    const [persistedPaymentEvent, outboxEvent] = await prisma.$transaction([
      prisma.platformPaymentEvent.create({
        data: {
          organizationId: testOrgId,
          provider: 'STRIPE',
          providerEventId: eventId,
          transactionRef: paidInvoice.id,
          amount: new Prisma.Decimal('99.0000'),
          currency: 'AUD',
          rawPayload: stripeEvent as unknown as Prisma.InputJsonValue,
          processingStatus: 'PENDING',
          reconciliationStatus: 'PENDING',
        },
      }),
      prisma.outboxEvent.create({
        data: {
          organizationId: testOrgId,
          eventType: 'platform.stripe_webhook',
          aggregateType: 'PLATFORM_PAYMENT_EVENT',
          aggregateId: eventId,
          idempotencyKey: `stripe:event:${eventId}`,
          payload: {
            eventId,
            eventType: 'invoice.paid',
            providerEventId: eventId,
          },
          status: 'PENDING',
        },
      }),
    ])

    expect(persistedPaymentEvent.processingStatus).toBe('PENDING')
    expect(outboxEvent.status).toBe('PENDING')

    // Direct processor call; the separate Worker claim/dispatch path is not exercised.
    const processor = new StripeWebhookProcessor(fixture.platform)
    const processResult = await processor.processEventById(persistedPaymentEvent.id)
    expect(processResult.status).toBe('PROCESSED')

    // Replay identical webhook 20 times concurrently
    const replayResults = await Promise.all(
      Array.from({ length: 20 }, () => processor.processEventById(persistedPaymentEvent.id)),
    )
    expect(
      replayResults.every(
        (r) => r.status === 'PROCESSED' || r.status === 'ALREADY_PROCESSED' || r.status === 'SETTLEMENT_ALREADY_COMMITTED',
      ),
    ).toBe(true)

    // Exactly 1 PlatformPayment in DB
    const paymentCount = await fixture.app(testOrgId, tx => tx.platformPayment.count({
      where: { organizationId: testOrgId },
    }))
    expect(paymentCount).toBe(1)
    console.log(`[Cert Section 8] Direct declared-event processor: 20 replays produced exactly 1 payment.`)
  }, 60000)

  // ============================================================
  // SECTION 9: REAL TEST CLOCK SUCCESSFUL RENEWAL
  // ============================================================
  it('Section 9: remote test-clock renewal advances the provider subscription period', async () => {
    const frozenTime = Math.floor(Date.now() / 1000)
    const clock = await stripe.testHelpers.testClocks.create({
      frozen_time: frozenTime,
      name: `Renewal Clock ${Date.now()}`,
    })

    // Attach card payment method
    const customer = await stripe.customers.create({
      name: 'Renewal Studio',
      email: `renewal-${Date.now()}@example.com`,
      test_clock: clock.id,
      payment_method: 'pm_card_visa',
      invoice_settings: { default_payment_method: 'pm_card_visa' },
    })

    const product = await stripe.products.create({ name: `Renewal Plan ${Date.now()}` })
    const price = await stripe.prices.create({
      product: product.id,
      unit_amount: 9900,
      currency: 'aud',
      recurring: { interval: 'month' },
    })

    const sub = await stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: price.id }],
    })
    expect(sub.status).toBe('active')

    // Advance clock 31 days
    const nextMonth = frozenTime + 31 * 86400
    await stripe.testHelpers.testClocks.advance(clock.id, { frozen_time: nextMonth })

    // Poll until ready
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 2000))
      const check = await stripe.testHelpers.testClocks.retrieve(clock.id)
      if (check.status === 'ready') break
    }

    const renewedSub = await stripe.subscriptions.retrieve(sub.id)
    expect(renewedSub.id).toBe(sub.id)
    expect(renewedSub.status).toBe('active')
    expect(renewedSub.current_period_end).toBeGreaterThan(sub.current_period_end)

    console.log(`[Cert Section 9] Remote Test Clock period advanced: sub=${renewedSub.id}, status=${renewedSub.status}`)
  }, 120000)

  // ============================================================
  // SECTION 10 & 11: RENEWAL FAILURE & RECOVERY
  // ============================================================
  it('Section 10 & 11: declared synthetic failure/recovery events; not provider failure certification', async () => {
    const testOrgId = fixture.organizationId('section_10')
    await prisma.organization.create({
      data: {
        id: testOrgId,
        name: 'Failure Recovery Studio',
        slug: `fail-rec-${Date.now()}`,
        planTier: 'PROFESSIONAL',
      },
    })

    const platformSub = await prisma.platformSubscription.create({
      data: {
        organizationId: testOrgId,
        planTier: 'PROFESSIONAL',
        status: 'ACTIVE',
        preferredProvider: 'STRIPE',
        billingExecutionMode: 'PROVIDER_MANAGED',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
      },
    })

    const invoice = await prisma.platformInvoice.create({
      data: {
        subscriptionId: platformSub.id,
        organizationId: testOrgId,
        status: 'PENDING',
        currency: 'AUD',
        amount: 99.0,
        dueAt: new Date(Date.now() + 30 * 86400000),
        periodStart: new Date(),
        periodEnd: new Date(Date.now() + 30 * 86400000),
      },
    })

    // Simulate failure event
    const failedEvent = {
      id: fixture.id('evt_fail'),
      object: 'event',
      api_version: '2025-02-24.acacia',
      created: Math.floor(Date.now() / 1000),
      type: 'invoice.payment_failed',
      data: {
        object: {
          id: fixture.id('declared_invoice_fail'),
          subscription: fixture.id('declared_subscription'),
          status: 'open',
          attempt_count: 1,
          metadata: { organizationId: testOrgId, invoiceId: invoice.id },
        },
      },
      livemode: false,
    } as unknown as Stripe.Event

    await fixture.declaredEvent(failedEvent, event => webhookService.processEvent(event))

    const subFailed = await fixture.app(testOrgId, tx => tx.platformSubscription.findUnique({ where: { organizationId: testOrgId } }))
    expect(subFailed?.status).toBe('PAST_DUE')

    // Recovery
    const recoveryInvoiceId = fixture.id('declared_invoice_rec')
    const recoveredEvent = {
      id: fixture.id('evt_rec'),
      object: 'event',
      api_version: '2025-02-24.acacia',
      created: Math.floor(Date.now() / 1000) + 10,
      type: 'invoice.paid',
      data: {
        object: {
          id: recoveryInvoiceId,
          subscription: subFailed?.id,
          amount_paid: 9900,
          currency: 'aud',
          status: 'paid',
          period_start: Math.floor(Date.now() / 1000),
          period_end: Math.floor(Date.now() / 1000) + 30 * 86400,
          metadata: { organizationId: testOrgId, invoiceId: invoice.id },
        },
      },
      livemode: false,
    } as unknown as Stripe.Event

    await fixture.declaredEvent(recoveredEvent, event => webhookService.processEvent(event))

    const subRecovered = await fixture.app(testOrgId, tx => tx.platformSubscription.findUnique({ where: { organizationId: testOrgId } }))
    expect(subRecovered?.status).toBe('ACTIVE')
    console.log(`[Cert Section 10 & 11] Declared synthetic failure/recovery processor checks passed; no provider failure certification.`)
  })

  // ============================================================
  // SECTION 12: CANCEL AT PERIOD END
  // ============================================================
  it('Section 12: remote test-clock cancellation; application entitlement expiry is a separate gate', async () => {
    const frozenTime = Math.floor(Date.now() / 1000)
    const clock = await stripe.testHelpers.testClocks.create({
      frozen_time: frozenTime,
      name: `Cancel Clock ${Date.now()}`,
    })

    const customer = await stripe.customers.create({
      name: 'Cancel Studio',
      email: `cancel-${Date.now()}@example.com`,
      test_clock: clock.id,
      payment_method: 'pm_card_visa',
      invoice_settings: { default_payment_method: 'pm_card_visa' },
    })

    const product = await stripe.products.create({ name: `Cancel Plan ${Date.now()}` })
    const price = await stripe.prices.create({
      product: product.id,
      unit_amount: 9900,
      currency: 'aud',
      recurring: { interval: 'month' },
    })

    const sub = await stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: price.id }],
    })

    // Request cancel at period end
    const updatedSub = await stripe.subscriptions.update(sub.id, {
      cancel_at_period_end: true,
    })
    expect(updatedSub.cancel_at_period_end).toBe(true)
    expect(updatedSub.status).toBe('active')

    // Advance clock past period end (+35 days)
    const cancelTime = frozenTime + 35 * 86400
    await stripe.testHelpers.testClocks.advance(clock.id, { frozen_time: cancelTime })

    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 2000))
      const check = await stripe.testHelpers.testClocks.retrieve(clock.id)
      if (check.status === 'ready') break
    }

    const canceledSub = await stripe.subscriptions.retrieve(sub.id)
    expect(canceledSub.status).toBe('canceled')
    console.log(`[Cert Section 12] Cancel at period end verified. Status transition: active -> canceled (${canceledSub.id})`)
  }, 120000)

  // ============================================================
  // SECTION 13: PROVIDER-SIDE SUPERSESSION (POLICY A)
  // ============================================================
  it('Section 13: remote invoice void/open sequence; not an application supersession race', async () => {
    const customer = await stripe.customers.create({
      name: 'Supersession Studio',
      email: `super-${Date.now()}@example.com`,
    })

    const product = await stripe.products.create({ name: `Super Plan ${Date.now()}` })
    const price = await stripe.prices.create({
      product: product.id,
      unit_amount: 19900,
      currency: 'aud',
    })

    // Invoice A
    const invoiceA = await stripe.invoices.create({
      customer: customer.id,
      auto_advance: false,
      collection_method: 'send_invoice',
      days_until_due: 30,
    })

    // Attach non-zero invoice item directly to invoiceA so amountDue > 0
    await stripe.invoiceItems.create({
      customer: customer.id,
      invoice: invoiceA.id,
      price: price.id,
    })

    const finalizedA = await stripe.invoices.finalizeInvoice(invoiceA.id)
    expect(finalizedA.status).toBe('open')

    // Supersede Invoice A by voiding it (Policy A)
    const voidedA = await stripe.invoices.voidInvoice(invoiceA.id)
    expect(voidedA.status).toBe('void')

    // Invoice B
    const invoiceB = await stripe.invoices.create({
      customer: customer.id,
      auto_advance: false,
      collection_method: 'send_invoice',
      days_until_due: 30,
    })

    // Attach non-zero invoice item directly to invoiceB
    await stripe.invoiceItems.create({
      customer: customer.id,
      invoice: invoiceB.id,
      price: price.id,
    })

    const finalizedB = await stripe.invoices.finalizeInvoice(invoiceB.id)
    expect(finalizedB.status).toBe('open')

    // Invariant: Exactly one is open
    expect(voidedA.status).toBe('void')
    expect(finalizedB.status).toBe('open')
    console.log(`[Cert Section 13] Remote invoice sequence only: Inv A (${voidedA.id}) voided before Inv B (${finalizedB.id}) opened.`)
  }, 60000)

  // ============================================================
  // SECTION 14: OUT-OF-ORDER PROVIDER CONVERGENCE
  // ============================================================
  it('Section 14: declared stale event cannot regress a locally paid invoice; not remote event provenance', async () => {
    const testOrgId = fixture.organizationId('section_14')
    await prisma.organization.create({
      data: {
        id: testOrgId,
        name: 'Order Convergence Studio',
        slug: `order-conv-${Date.now()}`,
        planTier: 'PROFESSIONAL',
      },
    })

    const platformSub = await prisma.platformSubscription.create({
      data: {
        organizationId: testOrgId,
        planTier: 'PROFESSIONAL',
        status: 'ACTIVE',
        preferredProvider: 'STRIPE',
        billingExecutionMode: 'PROVIDER_MANAGED',
        commercialModel: 'DIRECT_MERCHANT',
        currentPeriodStart: new Date(),
        currentPeriodEnd: new Date(Date.now() + 30 * 86400000),
      },
    })

    const invoice = await prisma.platformInvoice.create({
      data: {
        subscriptionId: platformSub.id,
        organizationId: testOrgId,
        status: 'PAID',
        currency: 'AUD',
        amount: 99.0,
        dueAt: new Date(Date.now() + 30 * 86400000),
        periodStart: new Date(),
        periodEnd: new Date(Date.now() + 30 * 86400000),
        paidAt: new Date(),
      },
    })

    // Stale payment_failed arriving after PAID
    const staleFailedEvent = {
      id: fixture.id('evt_stale_fail'),
      object: 'event',
      api_version: '2025-02-24.acacia',
      created: Math.floor(Date.now() / 1000) - 100,
      type: 'invoice.payment_failed',
      data: {
        object: {
          id: invoice.id,
          status: 'open',
          metadata: { organizationId: testOrgId, invoiceId: invoice.id },
        },
      },
      livemode: false,
    } as unknown as Stripe.Event

    await fixture.declaredEvent(staleFailedEvent, event => webhookService.processEvent(event))

    // Verify invoice remains PAID and subscription remains ACTIVE
    const invAfter = await fixture.app(testOrgId, tx => tx.platformInvoice.findUnique({ where: { id: invoice.id } }))
    expect(invAfter?.status).toBe('PAID')

    const subAfter = await fixture.app(testOrgId, tx => tx.platformSubscription.findUnique({ where: { id: platformSub.id } }))
    expect(subAfter?.status).toBe('ACTIVE')
    console.log(`[Cert Section 14] Declared stale-event check: local PAID invoice did not regress.`)
  })

  // ============================================================
  // SECTION 15: CUSTOMER PORTAL TENANT ISOLATION
  // ============================================================
  it('Section 15: remote portal creation and URL checks; signed actor tenant isolation remains separate', async () => {
    const orgAId = fixture.organizationId('section_15_a')
    await prisma.organization.create({
      data: {
        id: orgAId,
        name: 'Studio A Portal',
        slug: `studio-a-portal-${Date.now()}`,
        planTier: 'PROFESSIONAL',
      },
    })

    await customerService.getOrCreatePlatformCustomer({
      organizationId: orgAId,
      orgName: 'Studio A Portal',
      ownerEmail: `${orgAId}@example.com`,
    })

    // Valid allowlisted return URL
    const sessionResult = await subscriptionService.createCustomerPortalSession(
      orgAId,
      'http://localhost:3000/billing',
    )
    expect(sessionResult.url).toMatch(/^https:\/\/billing\.stripe\.com\//)

    // Unknown mapping rejection only; signed actor/foreign-existing-org isolation is separate.
    await expect(
      subscriptionService.createCustomerPortalSession('org_unknown_b', 'http://localhost:3000/billing'),
    ).rejects.toThrow(/connected Stripe customer/)

    // Malicious return URL rejected
    await expect(
      subscriptionService.createCustomerPortalSession(orgAId, 'https://malicious-evilhacker.com/steal'),
    ).rejects.toThrow(/DISALLOWED_PORTAL_RETURN_URL/)

    console.log('[Cert Section 15] Customer portal URL received (bearer URL omitted); allowlist checks passed.')
  }, 60000)

  // ============================================================
  // SECTION 16: RECONCILIATION AGAINST REAL STRIPE OBJECTS
  // ============================================================
  it('Section 16: detects and repairs controlled drift against live Stripe objects; never fabricates payments', async () => {
    const customer = await stripe.customers.create({
      name: 'Recon Studio',
      email: `recon-${Date.now()}@example.com`,
      payment_method: 'pm_card_visa',
      invoice_settings: { default_payment_method: 'pm_card_visa' },
    })

    const product = await stripe.products.create({ name: `Recon Plan ${Date.now()}` })
    const price = await stripe.prices.create({
      product: product.id,
      unit_amount: 9900,
      currency: 'aud',
      recurring: { interval: 'month' },
    })

    const liveSub = await stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: price.id }],
    })
    expect(liveSub.status).toBe('active')

    const testOrgId = fixture.organizationId('section_16')
    await prisma.organization.create({
      data: {
        id: testOrgId,
        name: 'Reconciliation Studio',
        slug: `recon-studio-${Date.now()}`,
        planTier: 'PROFESSIONAL',
      },
    })

    // Inject controlled drift into DB: status = PAST_DUE (Stripe is active), wrong period
    const driftedSub = await prisma.platformSubscription.create({
      data: {
        organizationId: testOrgId,
        planTier: 'PROFESSIONAL',
        status: 'PAST_DUE', // DRIFT
        preferredProvider: 'STRIPE',
        billingExecutionMode: 'PROVIDER_MANAGED',
        commercialModel: 'DIRECT_MERCHANT',
        stripeSubscriptionId: liveSub.id,
        currentPeriodStart: new Date('2020-01-01'), // DRIFT
        currentPeriodEnd: new Date('2020-02-01'),   // DRIFT
      },
    })

    // Reconcile
    const reconResult = await reconciliationService.reconcileSubscription(driftedSub.id)
    expect(reconResult.repairedCount).toBeGreaterThan(0)

    // Verify DB repaired
    const repairedSub = await fixture.app(testOrgId, tx => tx.platformSubscription.findUnique({ where: { id: driftedSub.id } }))
    expect(repairedSub?.status).toBe('ACTIVE')
    expect(repairedSub?.currentPeriodEnd.getTime()).toBe(liveSub.current_period_end * 1000)

    // Verify zero fabricated payments
    const payments = await fixture.app(testOrgId, tx => tx.platformPayment.count({ where: { organizationId: testOrgId } }))
    expect(payments).toBe(0)
    expect(await prisma.platformPayment.count({ where: { organizationId: testOrgId } })).toBe(0)

    console.log(`[Cert Section 16] Reconciliation successful: Repaired ${reconResult.repairedCount} fields, 0 fabricated payments.`)
  }, 60000)
})
