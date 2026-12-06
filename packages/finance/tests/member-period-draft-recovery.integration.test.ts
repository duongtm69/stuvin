import { randomUUID } from 'node:crypto'
import { beforeAll, afterAll, describe, it, expect } from 'vitest'
import { Prisma, PrismaClient } from '@stuvin/db'
import { MemberSubscriptionService } from '../src/subscription/member-subscription.service.ts'

const isolated = (() => {
  try {
    const db = new URL(process.env.DATABASE_URL ?? ''), app = new URL(process.env.APP_DATABASE_URL ?? '')
    return process.env.TEST_USE_APP_ROLE === 'true' && app.username === 'stuvin_app'
      && [db, app].every(url => ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname))
      && db.pathname === app.pathname
  } catch { return false }
})()

describe.skipIf(!isolated)('Unbilled member periods with PostgreSQL app role', () => {
  const admin = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const app = new PrismaClient({ datasources: { db: { url: process.env.APP_DATABASE_URL ?? '' } } })
  const service = new MemberSubscriptionService(app)
  const suffix = randomUUID().replaceAll('-', ''), org = `draft_recovery_${suffix}`, orgB = `draft_recovery_b_${suffix}`
  const start = new Date('2030-02-01T00:00:00Z'), end = new Date('2030-03-01T00:00:00Z')
  let customer = '', offering = '', price = '', freeOffering = '', freePrice = ''
  beforeAll(async () => {
    for (const id of [org, orgB]) await admin.organization.create({ data: { id, slug: id, name: 'Draft recovery verification' } })
    customer = (await admin.customerProfile.create({ data: { organizationId: org, fullName: 'Draft recovery member' } })).id
    for (const amount of [123000, 0]) {
      const catalog = await admin.offering.create({ data: {
        organizationId: org, name: `Recovery contract ${amount}`, type: 'MEMBERSHIP',
        entitlementType: 'CREDIT_BASED', creditsPerPeriod: 5, intervalUnit: 'MONTH', intervalCount: 1,
        prices: { create: { organizationId: org, amount, currency: 'VND', pricingModel: 'FLAT_FEE', status: 'ACTIVE', effectiveFrom: new Date('2020-01-01') } },
      }, include: { prices: true } })
      if (amount) { offering = catalog.id; price = catalog.prices[0]!.id }
      else { freeOffering = catalog.id; freePrice = catalog.prices[0]!.id }
    }
    expect(await app.$queryRaw<{ current_user: string }[]>`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
  })
  afterAll(async () => {
    await admin.auditLogBusiness.deleteMany({ where: { organizationId: org } })
    await admin.outboxEvent.deleteMany({ where: { organizationId: org } })
    await admin.creditLedgerEntry.deleteMany({ where: { organizationId: org } })
    await admin.entitlement.deleteMany({ where: { organizationId: org } })
    await admin.memberSubscriptionPeriod.deleteMany({ where: { organizationId: org } })
    await admin.invoiceLine.deleteMany({ where: { invoice: { organizationId: org } } })
    await admin.invoice.deleteMany({ where: { organizationId: org } })
    await admin.memberSubscription.deleteMany({ where: { organizationId: org } })
    await admin.offeringPrice.deleteMany({ where: { organizationId: org } })
    await admin.offering.deleteMany({ where: { organizationId: org } })
    await admin.customerProfile.deleteMany({ where: { organizationId: org } })
    await admin.organization.deleteMany({ where: { id: { in: [org, orgB] } } })
    await app.$disconnect(); await admin.$disconnect()
  })
  async function draft(overrides: Partial<Prisma.MemberSubscriptionPeriodUncheckedCreateInput> = {}, free = false) {
    const subscription = await admin.memberSubscription.create({ data: {
      organizationId: org, customerProfileId: customer, offeringId: free ? freeOffering : offering,
      canonicalPriceId: free ? freePrice : price, status: 'ACTIVE', billingExecutionMode: 'MANUAL',
      collectionMode: 'MANUAL_INVOICE', intervalUnit: 'MONTH', intervalCount: 1,
      entitlementType: 'CREDIT_BASED', creditsPerPeriod: 5, rolloverPolicy: 'EXPIRE',
      currentPeriodStart: new Date('2030-01-01'), currentPeriodEnd: start, nextBillingAt: start,
    } })
    const period = await admin.memberSubscriptionPeriod.create({ data: {
      organizationId: org, memberSubscriptionId: subscription.id, periodStart: start, periodEnd: end,
      status: 'PENDING', ...overrides,
    } })
    return { subscription, period }
  }
  const renew = (id: string, asOf = start) => service.processManualRenewal({ organizationId: org, memberSubscriptionId: id, asOf })
  const invoice = (id: string) => service.createPeriodInvoice(org, id, start, end)

  it('reuses the original draft under twenty simultaneous renewal requests without payment or access', async () => {
    const { subscription, period } = await draft()
    const results = await Promise.all(Array.from({ length: 20 }, () => renew(subscription.id)))
    expect(results.filter(result => result.outcome === 'CREATED')).toHaveLength(1)
    expect(results.every(result => result.period?.id === period.id)).toBe(true)
    const saved = await admin.memberSubscriptionPeriod.findUniqueOrThrow({ where: { id: period.id }, include: { invoice: true } })
    expect(saved).toMatchObject({ status: 'PENDING', settledAt: null, activatedAt: null })
    expect(saved.invoice).toMatchObject({ status: 'PENDING', currency: 'VND' })
    expect(saved.invoice!.amount.toString()).toBe('123000')
    expect(await admin.invoice.count({ where: { sourceId: subscription.id } })).toBe(1)
    expect(await admin.entitlement.count({ where: { memberSubscriptionId: subscription.id } })).toBe(0)
    expect(await admin.payment.count({ where: { invoiceId: saved.invoiceId } })).toBe(0)
    expect(await admin.auditLogBusiness.count({ where: { entityId: period.id, action: 'member_unbilled_draft_period_invoiced' } })).toBe(1)
  }, 30_000)

  it('serializes mixed invoice creation and scheduler calls without duplicate obligations', async () => {
    const { subscription, period } = await draft()
    const results = await Promise.all(Array.from({ length: 20 }, (_, index) => index % 2 ? invoice(subscription.id) : renew(subscription.id)))
    expect(results.every(result => result.period?.id === period.id)).toBe(true)
    expect(await admin.invoice.count({ where: { sourceId: subscription.id } })).toBe(1)
    expect(await admin.memberSubscriptionPeriod.count({ where: { memberSubscriptionId: subscription.id } })).toBe(1)
    expect(await admin.outboxEvent.count({ where: { aggregateId: subscription.id } })).toBe(1)
  }, 30_000)

  const protectedDrafts: { label: string; data: Partial<Prisma.MemberSubscriptionPeriodUncheckedCreateInput> }[] = [
    ...['ACTIVE', 'PAID', 'SETTLED', 'CANCELED', 'CANCELLED', 'EXPIRED', 'REFUNDED'].map(status => ({ label: status, data: { status } })),
    { label: 'settlement marker', data: { settledAt: start } },
    { label: 'activation marker', data: { activatedAt: start } },
    { label: 'sealed commercial snapshot', data: { commercialSnapshot: { amount: '50000', currency: 'VND' } } },
  ]
  for (const entry of ['scheduler', 'invoice'] as const) {
    it.each(protectedDrafts)(`${entry} refuses $label instead of reopening or repricing it`, async ({ data }) => {
      const { subscription, period } = await draft(data)
      await expect(entry === 'scheduler' ? renew(subscription.id) : invoice(subscription.id)).rejects.toMatchObject({ code: 'PERIOD_RECONCILIATION_REQUIRED' })
      expect(await admin.memberSubscriptionPeriod.findUnique({ where: { id: period.id } })).toEqual(period)
      expect(await admin.invoice.count({ where: { sourceId: subscription.id } })).toBe(0)
    })
  }

  it('cannot attach an invoice to a subscription in another studio', async () => {
    const { subscription, period } = await draft()
    await expect(service.processManualRenewal({ organizationId: orgB, memberSubscriptionId: subscription.id, asOf: start })).rejects.toMatchObject({ code: 'SUBSCRIPTION_NOT_FOUND' })
    await expect(service.createPeriodInvoice(orgB, subscription.id, start, end)).rejects.toMatchObject({ code: 'SUBSCRIPTION_NOT_FOUND' })
    expect(await admin.memberSubscriptionPeriod.findUnique({ where: { id: period.id } })).toEqual(period)
  })

  it.each(['CANCELED', 'EXPIRED', 'PAUSED', 'SUSPENDED', 'CANCELING'] as const)('does not create a new obligation for a %s contract', async status => {
    const { subscription } = await draft()
    await admin.memberSubscription.update({ where: { id: subscription.id }, data: { status } })
    await expect(invoice(subscription.id)).rejects.toMatchObject({ code: 'SUBSCRIPTION_NOT_RENEWABLE' })
    expect(await admin.invoice.count({ where: { sourceId: subscription.id } })).toBe(0)
  })

  it('does not invoice a canceled renewal boundary', async () => {
    const { subscription } = await draft()
    await admin.memberSubscription.update({ where: { id: subscription.id }, data: { cancelAtPeriodEnd: true } })
    await expect(invoice(subscription.id)).rejects.toMatchObject({ code: 'SUBSCRIPTION_NOT_RENEWABLE' })
  })

  it('does not create manual invoices for a provider-managed contract', async () => {
    const { subscription } = await draft()
    await admin.memberSubscription.update({ where: { id: subscription.id }, data: { billingExecutionMode: 'PROVIDER_MANAGED', collectionMode: 'AUTO_CHARGE' } })
    await expect(invoice(subscription.id)).rejects.toMatchObject({ code: 'INELIGIBLE_COLLECTION_MODE' })
  })

  it('rejects reversed period bounds before writing an obligation', async () => {
    const { subscription } = await draft()
    await expect(service.createPeriodInvoice(org, subscription.id, end, start)).rejects.toMatchObject({ code: 'INVALID_PERIOD_BOUNDS' })
    expect(await admin.invoice.count({ where: { sourceId: subscription.id } })).toBe(0)
  })

  it.each(['PENDING', 'SUSPENDED', 'CANCELING'] as const)('refuses a stale scheduler claim for a %s contract', async status => {
    const { subscription } = await draft()
    await admin.memberSubscription.update({ where: { id: subscription.id }, data: { status } })
    await expect(renew(subscription.id)).rejects.toMatchObject({ code: 'SUBSCRIPTION_NOT_RENEWABLE' })
    expect(await admin.invoice.count({ where: { sourceId: subscription.id } })).toBe(0)
  })

  it.each(['scheduler', 'invoice'] as const)('%s rejects a linked invoice belonging to a different source contract', async entry => {
    const { subscription, period } = await draft()
    const unrelated = await admin.invoice.create({ data: {
      organizationId: org, customerProfileId: customer, amount: 123000, currency: 'VND',
      sourceType: 'MEMBER_SUBSCRIPTION', sourceId: `unrelated_${subscription.id}`, status: 'PENDING',
      sourceKey: `unrelated:${subscription.id}`, description: 'Unrelated contract invoice',
      pricingSourceType: 'OFFERING_PRICE', pricingSourceId: price, paymentCode: `TEST${randomUUID().replaceAll('-', '').slice(0, 12)}`,
    } })
    await admin.memberSubscriptionPeriod.update({ where: { id: period.id }, data: { invoiceId: unrelated.id } })
    await expect(entry === 'scheduler' ? renew(subscription.id) : invoice(subscription.id)).rejects.toMatchObject({ code: 'PERIOD_RECONCILIATION_REQUIRED' })
    expect(await admin.invoice.count({ where: { sourceId: subscription.id } })).toBe(0)
  })

  it.each([null, 0])('does not activate a free contract with invalid creditsPerPeriod=%s', async creditsPerPeriod => {
    const { subscription, period } = await draft({}, true)
    await admin.memberSubscription.update({ where: { id: subscription.id }, data: { creditsPerPeriod } })
    await expect(renew(subscription.id)).rejects.toMatchObject({ code: 'ENTITLEMENT_CONFIGURATION_REQUIRED' })
    expect(await admin.memberSubscriptionPeriod.findUnique({ where: { id: period.id } })).toEqual(period)
    expect(await admin.invoice.count({ where: { sourceId: subscription.id } })).toBe(0)
    expect(await admin.entitlement.count({ where: { memberSubscriptionId: subscription.id } })).toBe(0)
  })

  it('rolls back invoice, draft mutation and audit when outbox persistence fails, then retries once', async () => {
    const { subscription, period } = await draft()
    const trigger = `draft_failure_${suffix}`
    await admin.$executeRawUnsafe(`CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."aggregateId" = '${subscription.id}' THEN RAISE EXCEPTION 'isolated draft outbox failure'; END IF; RETURN NEW; END $$`)
    await admin.$executeRawUnsafe(`CREATE TRIGGER ${trigger} BEFORE INSERT ON outbox_events FOR EACH ROW EXECUTE FUNCTION ${trigger}()`)
    try {
      await expect(renew(subscription.id)).rejects.toThrow('isolated draft outbox failure')
      expect(await admin.memberSubscriptionPeriod.findUnique({ where: { id: period.id } })).toEqual(period)
      expect(await admin.invoice.count({ where: { sourceId: subscription.id } })).toBe(0)
      expect(await admin.auditLogBusiness.count({ where: { entityId: period.id } })).toBe(0)
    } finally {
      await admin.$executeRawUnsafe(`DROP TRIGGER ${trigger} ON outbox_events`)
      await admin.$executeRawUnsafe(`DROP FUNCTION ${trigger}()`)
    }
    expect((await renew(subscription.id)).period?.id).toBe(period.id)
    expect(await admin.invoice.count({ where: { sourceId: subscription.id } })).toBe(1)
  })

  it('creates a real zero-price obligation as SETTLED until the future boundary', async () => {
    const { subscription, period } = await draft({}, true)
    const result = await invoice(subscription.id)
    expect(result.period).toMatchObject({ id: period.id, status: 'SETTLED', activatedAt: null })
    const early = await service.activateSettledPeriod({ organizationId: org, periodId: period.id, asOf: new Date('2030-01-25') })
    expect(early.outcome).toBe('NOT_YET_DUE')
    expect(await admin.entitlement.count({ where: { memberSubscriptionId: subscription.id } })).toBe(0)
    const activated = await service.activateSettledPeriod({ organizationId: org, periodId: period.id, asOf: start })
    expect(activated.outcome).toBe('ACTIVATED')
    expect(activated.entitlement?.remainingCredits).toBe(5)
    expect(await admin.payment.count({ where: { invoiceId: result.invoice.id } })).toBe(0)
  })

  it('does not create another free future period when simultaneous scheduler retries arrive after activation', async () => {
    const { subscription } = await draft({}, true)
    await Promise.all(Array.from({ length: 20 }, () => renew(subscription.id)))
    expect(await admin.invoice.count({ where: { sourceId: subscription.id } })).toBe(1)
    expect(await admin.memberSubscriptionPeriod.count({ where: { memberSubscriptionId: subscription.id } })).toBe(1)
    const entitlement = await admin.entitlement.findFirstOrThrow({ where: { memberSubscriptionId: subscription.id } })
    expect(entitlement.remainingCredits).toBe(5)
    expect(await admin.creditLedgerEntry.count({ where: { entitlementId: entitlement.id, type: 'CREDIT_GRANTED' } })).toBe(1)
  }, 30_000)

  it('issues an early renewal only inside its explicit lead window', async () => {
    const { subscription } = await draft()
    const early = new Date('2030-01-25T00:00:00Z')
    expect((await renew(subscription.id, early)).outcome).toBe('SKIPPED_NOT_DUE')
    expect(await admin.invoice.count({ where: { sourceId: subscription.id } })).toBe(0)
    const result = await service.processManualRenewal({ organizationId: org, memberSubscriptionId: subscription.id, asOf: early, renewalLeadDays: 7 })
    expect(result.outcome).toBe('CREATED')
    expect(result.invoice?.dueAt).toEqual(start)
  })

  it('records early free renewal as settled with one outbox event and waits for the effective boundary', async () => {
    const { subscription, period } = await draft({}, true)
    const input = { organizationId: org, memberSubscriptionId: subscription.id, asOf: new Date('2030-01-25'), renewalLeadDays: 7 }
    const result = await service.processManualRenewal(input)
    expect(result.outcome).toBe('ZERO_PRICE_SETTLED')
    expect(result.period).toMatchObject({ id: period.id, status: 'SETTLED', activatedAt: null })
    expect((await service.processManualRenewal(input)).outcome).toBe('ALREADY_EXISTS')
    expect(await admin.outboxEvent.count({ where: { aggregateId: subscription.id, eventType: 'billing.member_renewal_zero_price_settled' } })).toBe(1)
    expect(await admin.entitlement.count({ where: { memberSubscriptionId: subscription.id } })).toBe(0)
    expect(await admin.payment.count({ where: { invoiceId: result.invoice!.id } })).toBe(0)
    expect((await service.activateSettledPeriod({ organizationId: org, periodId: period.id, asOf: start })).outcome).toBe('ACTIVATED')
  })
})
