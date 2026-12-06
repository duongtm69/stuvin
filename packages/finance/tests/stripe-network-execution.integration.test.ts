/** Allocated TEST API lifecycle only; no env-file auto-loading or application settlement claim. */
import { describe, expect, afterAll, it as register } from "vitest"
import type Stripe from "stripe"
import { createStripeCertificationFixture, readStripeCertificationAllocation } from "./helpers/stripe-certification-fixture.ts"
import { drainedTest } from "./helpers/drained-test.ts"
describe("Allocated Stripe TEST API lifecycle — no application ingress or refund certification", () => {
  const fixture = createStripeCertificationFixture(), { it, drain } = drainedTest()
  const networkCase = process.env.RUN_LIVE_STRIPE_CERTIFICATION === 'true' ? it : register.skip
  afterAll(async () => { await drain(); await fixture.cleanup() }, 120000)
  it("refuses provider execution without an explicit owned allocation", async () => {
    expect(() => readStripeCertificationAllocation({ RUN_LIVE_STRIPE_CERTIFICATION: 'false', TEST_USE_APP_ROLE: 'true' }))
      .toThrow('STUVIN_STRIPE_CERT_EXPLICIT_ALLOCATION_REQUIRED')
  })

  networkCase("executes real Stripe API lifecycle when explicitly enabled with test credentials", async () => {
    await fixture.open()
    const stripe = fixture.stripe

    const frozenTime = Math.floor(Date.now() / 1000)
    console.log("[StripeIntegration] Creating real Stripe Test Clock...")

    // 1. Real Test Clock creation
    const clock = await stripe.testHelpers.testClocks.create({
      frozen_time: frozenTime,
      name: `STUVIN R3 Test Clock ${Date.now()}`,
    })
    expect(clock.id).toMatch(/^clock_/)
    const clockReqId = (clock as unknown as { lastResponse?: { requestId?: string } }).lastResponse?.requestId
    console.log(`[StripeIntegration] Test Clock created: ${clock.id} (req: ${clockReqId})`)

    // 2. Real Customer creation attached to Test Clock
    const customer = await stripe.customers.create({
      name: "STUVIN AU Real Studio",
      email: `stuvin-r3-${Date.now()}@example.com`,
      test_clock: clock.id,
      metadata: {
        domain: "PLATFORM",
        environment: "integration-test",
      },
    })
    expect(customer.id).toMatch(/^cus_/)
    const custReqId = (customer as unknown as { lastResponse?: { requestId?: string } }).lastResponse?.requestId
    console.log(`[StripeIntegration] Customer created: ${customer.id} (req: ${custReqId})`)

    // 3. Real Product & Price creation
    const product = await stripe.products.create({
      name: `STUVIN Studio Pro Plan ${Date.now()}`,
      metadata: { planTier: "PROFESSIONAL" },
    })
    expect(product.id).toMatch(/^prod_/)

    const price = await stripe.prices.create({
      product: product.id,
      unit_amount: 9900, // $99.00 AUD
      currency: "aud",
      recurring: { interval: "month" },
    })
    expect(price.id).toMatch(/^price_/)
    const priceReqId = (price as unknown as { lastResponse?: { requestId?: string } }).lastResponse?.requestId
    console.log(`[StripeIntegration] Product/Price created: ${product.id} / ${price.id} (req: ${priceReqId})`)

    // 4. Real Subscription creation with payment_behavior = default_incomplete
    const subscription = await stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: price.id }],
      payment_behavior: "default_incomplete",
      expand: ["latest_invoice.payment_intent"],
      metadata: {
        organizationId: fixture.organizationId("network_lifecycle"),
        planTier: "PROFESSIONAL",
        businessOperationId: fixture.id("network_operation"),
      },
    })
    expect(subscription.id).toMatch(/^sub_/)
    expect(subscription.status).toBe("incomplete")
    const subReqId = (subscription as unknown as { lastResponse?: { requestId?: string } }).lastResponse?.requestId
    console.log(`[StripeIntegration] Subscription created: ${subscription.id} (status: ${subscription.status}, req: ${subReqId})`)

    const latestInvoice = subscription.latest_invoice as Stripe.Invoice
    expect(latestInvoice).toBeDefined()
    expect(latestInvoice.id).toMatch(/^in_/)
    console.log(`[StripeIntegration] Invoice created: ${latestInvoice.id}`)

    const paymentIntent = latestInvoice.payment_intent as Stripe.PaymentIntent
    expect(paymentIntent).toBeDefined()
    expect(paymentIntent.id).toMatch(/^pi_/)
    console.log(`[StripeIntegration] PaymentIntent created: ${paymentIntent.id}`)

    // 5. Declare out-of-band payment; this does not certify card capture or SCA.
    const paidInvoice = await stripe.invoices.pay(latestInvoice.id, {
      paid_out_of_band: true,
    })
    expect(paidInvoice.status).toBe("paid")
    const payReqId = (paidInvoice as unknown as { lastResponse?: { requestId?: string } }).lastResponse?.requestId
    console.log(`[StripeIntegration] Invoice marked paid out of band: ${paidInvoice.id} (status: ${paidInvoice.status}, req: ${payReqId})`)

    // 6. Advance Test Clock through 1 full billing cycle (31 days)
    const advancedTime = frozenTime + 31 * 86400
    console.log(`[StripeIntegration] Advancing Test Clock to: ${new Date(advancedTime * 1000).toISOString()}...`)
    await stripe.testHelpers.testClocks.advance(clock.id, {
      frozen_time: advancedTime,
    })

    // Poll until test clock reaches ready status
    let clockStatus = "advancing"
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 2000))
      const clockCheck = await stripe.testHelpers.testClocks.retrieve(clock.id)
      clockStatus = clockCheck.status
      if (clockStatus === "ready") break
    }
    console.log(`[StripeIntegration] Test Clock advanced. Current status: ${clockStatus}`)

    expect(clockStatus).toBe("ready")

    // 7. This checks object continuity only, not a paid renewal or STUVIN settlement.
    const renewedSub = await stripe.subscriptions.retrieve(subscription.id)
    const renewReqId = (renewedSub as unknown as { lastResponse?: { requestId?: string } }).lastResponse?.requestId
    console.log(`[StripeIntegration] Retrieved Subscription after clock advance: ${renewedSub.status} (req: ${renewReqId})`)
    expect(renewedSub.id).toBe(subscription.id)
  }, 120000)
})
