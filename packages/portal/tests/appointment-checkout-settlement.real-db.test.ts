/** Declared trusted request contexts; PostgreSQL tenant roles, current permissions and all mutations are real. */
import { randomUUID } from 'node:crypto'
import { beforeAll, afterAll, describe, expect } from 'vitest'
import { PrismaClient, platformPrisma as db, type Prisma, createTenantDb, withTenantContext } from '@stuvin/db'
import { requirePermission } from '@stuvin/auth'
import { InvoiceCollectionService, MembershipActivationService } from '@stuvin/finance'
import { OfferingService } from '@stuvin/offering'
import { PortalCheckoutService } from '../src/portal-checkout.service.ts'
import { drainedTest } from './helpers/drained-test.ts'

describe('Appointment checkout observes settlement without manufacturing a payment', () => {
  const { it, track, drain } = drainedTest(), prefix = 'appt_checkout_' + randomUUID().replaceAll('-', '')
  const orgs: string[] = [], users: string[] = []
  let owner: PrismaClient, allowed = false, sequence = 0
  beforeAll(() => track((async () => {
    const roles = ['stuvin', 'stuvin_app', 'stuvin_platform_admin']
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    if (process.env.TEST_USE_APP_ROLE !== 'true' || !urls.every((url, index) => url.username === roles[index] && url.port === '5434'
      && ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]!.pathname))
      throw new Error('STUVIN appointment checkout fixtures require an owned local clone and all three PostgreSQL roles')
    owner = new PrismaClient()
    expect((await owner.$queryRaw<Array<{ ownership: string }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`)[0]?.ownership).toMatch(/^STUVIN isolated /)
    allowed = true
  })()))
  afterAll(async () => {
    await drain()
    try { if (allowed) await owner.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL session_replication_role=replica`
      const where = { organizationId: { in: orgs } }
      await tx.auditLogBusiness.deleteMany({ where }); await tx.outboxEvent.deleteMany({ where })
      await tx.creditLedgerEntry.deleteMany({ where }); await tx.entitlement.deleteMany({ where })
      await tx.payment.deleteMany({ where }); await tx.paymentTransaction.deleteMany({ where }); await tx.onlineCheckoutSession.deleteMany({ where }); await tx.invoice.deleteMany({ where })
      await tx.appointment.deleteMany({ where }); await tx.offeringPrice.deleteMany({ where }); await tx.offering.deleteMany({ where }); await tx.location.deleteMany({ where }); await tx.customerProfile.deleteMany({ where }); await tx.membership.deleteMany({ where })
      await tx.customerPortalAccess.deleteMany({ where })
      await tx.organization.deleteMany({ where: { id: { in: orgs } } }); await tx.session.deleteMany({ where: { userId: { in: users } } }); await tx.user.deleteMany({ where: { id: { in: users } } })
    }, { maxWait: 10000, timeout: 20000 }) } finally { await owner?.$disconnect() }
  })
  async function fixture() {
    const org = prefix + '_' + sequence++, admin = org + '_admin', other = org + '_member'
    orgs.push(org); users.push(admin, other)
    const row = await db.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN appointment checkout fixture', planTier: 'SCALE' } })
      await tx.user.createMany({ data: [admin, other].map(id => ({ id, email: id + '@example.invalid', name: 'STUVIN checkout operator' })) })
      await tx.membership.createMany({ data: [{ organizationId: org, userId: admin, role: 'ADMIN' }, { organizationId: org, userId: other, role: 'INSTRUCTOR' }] })
      await tx.session.create({ data: { id: admin + '_session', userId: admin, token: randomUUID(), expiresAt: new Date(Date.now() + 3600000) } })
      const customer = await tx.customerProfile.create({ data: { organizationId: org, userId: admin, fullName: 'STUVIN checkout payer' } })
      const offering = await tx.offering.create({ data: { organizationId: org, name: 'STUVIN checkout service', type: 'SERVICE', status: 'ACTIVE' } })
      const location = await tx.location.create({ data: { organizationId: org, name: 'STUVIN checkout location' } })
      const startAt = new Date(Date.now() + 86400000)
      const appointment = await tx.appointment.create({ data: { organizationId: org, customerProfileId: customer.id, customerId: customer.id, offeringId: offering.id, locationId: location.id,
        startAt, endAt: new Date(startAt.getTime() + 3600000), durationMinutes: 60, priceAmount: '100000', currency: 'VND' } })
      const invoice = await tx.invoice.create({ data: { organizationId: org, customerProfileId: customer.id, sourceType: 'PACKAGE', sourceId: appointment.id, sourceKey: org,
        pricingSourceType: 'APPOINTMENT', pricingSourceId: appointment.id, amount: '100000', currency: 'VND', description: 'STUVIN checkout obligation', paymentCode: org } })
      return tx.onlineCheckoutSession.create({ data: { organizationId: org, userId: admin, customerProfileId: customer.id, sessionType: 'APPOINTMENT', appointmentId: appointment.id,
        invoiceId: invoice.id, totalAmount: '100000', currency: 'VND', status: 'HELD', itemSnapshot: { appointmentId: appointment.id }, holdExpiresAt: new Date(Date.now() + 600000) } })
    })
    return { org, admin, other, row, ctx: { organizationId: org, userId: admin, sessionId: admin + '_session', role: 'ADMIN', permissions: ['customer_portal.access', 'customer_booking.create', 'finance.write'] } }
  }
  async function packageFixture() {
    const f = await fixture()
    const appointment = await db.appointment.findUniqueOrThrow({ where: { id: f.row.appointmentId! } })
    await db.customerPortalAccess.create({ data: { organizationId: f.org, userId: f.admin, customerProfileId: f.row.customerProfileId, accessRole: 'SELF' } })
    await db.offering.update({ where: { id: appointment.offeringId }, data: { type: 'CREDIT_PACK', entitlementType: 'CREDIT_BASED', creditsPerPeriod: 37, intervalUnit: 'DAY', intervalCount: 23 } })
    const price = await db.offeringPrice.create({ data: { organizationId: f.org, offeringId: appointment.offeringId, amount: '100.02', currency: 'USD', effectiveFrom: new Date(Date.now() - 1000) } })
    const intent = { customerProfileId: f.row.customerProfileId, sessionType: 'MEMBERSHIP_OR_PACK' as const, offeringId: appointment.offeringId, offeringPriceId: price.id, idempotencyKey: randomUUID() }
    return { ...f, offeringId: appointment.offeringId, price, intent }
  }
  it('persists the catalog credits and duration through the actual Offering service and its update path', async () => {
    const f = await fixture(), service = new OfferingService(createTenantDb(f.org))
    const offering = await service.createOffering(f.ctx, { name: 'STUVIN configured purchase', type: 'CREDIT_PACK', entitlementType: 'CREDIT_BASED', creditsPerPeriod: 37, intervalUnit: 'DAY', intervalCount: 23 })
    expect(offering).toMatchObject({ creditsPerPeriod: 37, intervalUnit: 'DAY', intervalCount: 23 })
    const updated = await service.updateOffering(f.ctx, offering.id, { creditsPerPeriod: 45, intervalUnit: 'MONTH', intervalCount: 2, expectedVersion: offering.version })
    expect(updated).toMatchObject({ creditsPerPeriod: 45, intervalUnit: 'MONTH', intervalCount: 2 })
  })
  it('purchases the current configured pack at its original price while a replacement is scheduled for the future', async () => {
    const f = await packageFixture(), catalog = new OfferingService(createTenantDb(f.org))
    const offering = await db.offering.findUniqueOrThrow({ where: { id: f.offeringId } })
    await catalog.updatePrice(f.ctx, f.offeringId, { expectedVersion: offering.version, amount: '200.03', currency: 'USD', effectiveFrom: new Date(Date.now() + 3600000).toISOString() })
    const checkout = await new PortalCheckoutService().createCheckoutSession(f.ctx, f.intent)
    expect(checkout.totalAmount.toFixed(4)).toBe('100.0200')
    expect(checkout.itemSnapshot).toMatchObject({ priceId: f.price.id, purchase: { priceId: f.price.id, amount: '100.0200', credits: 37 } })
    expect((await db.invoice.findUniqueOrThrow({ where: { id: checkout.invoiceId! } })).pricingSourceId).toBe(f.price.id)
  })
  it('grants the purchased 37 credits and 23-day term only after real partial and final authorized cash collection', async () => {
    const f = await packageFixture(), service = new PortalCheckoutService()
    const session = await service.createCheckoutSession(f.ctx, f.intent)
    expect(session.totalAmount.toFixed(4)).toBe('100.0200')
    const pending = await db.entitlement.findFirstOrThrow({ where: { organizationId: f.org, invoiceId: session.invoiceId! } })
    expect(pending.status).toBe('PENDING')
    expect(pending.initialCredits).toBe(37)
    expect(pending.remainingCredits).toBe(0)
    expect(pending.validFrom).toBeNull()
    expect(pending.validUntil).toBeNull()
    await db.offering.update({ where: { id: f.offeringId }, data: { creditsPerPeriod: 99, intervalCount: 60 } })
    const cash = new InvoiceCollectionService(), authority = (tx: Prisma.TransactionClient) => requirePermission(f.admin, f.org, 'finance.write', tx)
    const firstQuote = await cash.quote(f.org, f.admin, session.invoiceId!, authority)
    await cash.collect(f.org, f.admin, session.invoiceId!, { amount: '50.00', currency: 'USD', paymentMethod: 'CASH', quoteHash: firstQuote.quoteHash, commandKey: randomUUID(), confirmed: true }, authority)
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: pending.id } })).status).toBe('PENDING')
    expect((await service.confirmCheckoutSession(f.ctx, { sessionId: session.id, paymentProvider: 'SEPAY' })).status).toBe('PENDING')
    const finalQuote = await cash.quote(f.org, f.admin, session.invoiceId!, authority)
    const input = { amount: '50.02', currency: 'USD', paymentMethod: 'CASH' as const, quoteHash: finalQuote.quoteHash, commandKey: randomUUID(), confirmed: true as const }
    const paid = await cash.collect(f.org, f.admin, session.invoiceId!, input, authority)
    await cash.collect(f.org, f.admin, session.invoiceId!, input, authority)
    const confirmed = await service.confirmCheckoutSession(f.ctx, { sessionId: session.id, paymentProvider: 'SEPAY', providerReference: 'STUVIN ignored staff reference' })
    expect(confirmed.status).toBe('COMPLETED')
    expect(confirmed.entitlementId).toBe(pending.id)
    const active = await db.entitlement.findUniqueOrThrow({ where: { id: pending.id } })
    expect(active.status).toBe('ACTIVE')
    expect(active.remainingCredits).toBe(37)
    expect(active.validFrom?.getTime()).toBe(paid.invoice.paidAt?.getTime())
    expect(active.validUntil!.getTime() - active.validFrom!.getTime()).toBe(23 * 86400000)
    expect(await db.creditLedgerEntry.count({ where: { organizationId: f.org, entitlementId: pending.id, type: 'CREDIT_GRANTED', amount: 37 } })).toBe(1)
    expect(await db.payment.count({ where: { organizationId: f.org, invoiceId: session.invoiceId! } })).toBe(2)
  })
  it('serializes concurrent package retries into one invoice, one pending entitlement and one checkout', async () => {
    const f = await packageFixture(), service = new PortalCheckoutService()
    const sessions = await Promise.all(Array.from({ length: 6 }, () => service.createCheckoutSession(f.ctx, f.intent)))
    expect(new Set(sessions.map(session => session.id)).size).toBe(1)
    expect(await db.invoice.count({ where: { organizationId: f.org, pricingSourceType: 'OFFERING_PRICE' } })).toBe(1)
    expect(await db.entitlement.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('rejects a future price without creating a purchase obligation', async () => {
    const f = await packageFixture()
    await db.offeringPrice.update({ where: { id: f.price.id }, data: { effectiveFrom: new Date(Date.now() + 86400000) } })
    await expect(new PortalCheckoutService().createCheckoutSession(f.ctx, f.intent)).rejects.toThrow()
    expect(await db.entitlement.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.invoice.count({ where: { organizationId: f.org, pricingSourceType: 'OFFERING_PRICE' } })).toBe(0)
  })
  it('rejects an unconfigured credit pack instead of inventing ten credits', async () => {
    const f = await packageFixture()
    await db.offering.update({ where: { id: f.offeringId }, data: { creditsPerPeriod: null } })
    await expect(new PortalCheckoutService().createCheckoutSession(f.ctx, f.intent)).rejects.toThrow()
    expect(await db.entitlement.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('rechecks ownership for package confirmation even when the request claims staff permissions', async () => {
    const f = await packageFixture(), service = new PortalCheckoutService(), session = await service.createCheckoutSession(f.ctx, f.intent)
    await expect(service.confirmCheckoutSession({ ...f.ctx, userId: f.other }, { sessionId: session.id, paymentProvider: 'SEPAY' })).rejects.toThrow()
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('allows identical customer command keys in different studios without global-key conflicts', async () => {
    const a = await packageFixture(), b = await packageFixture(), key = randomUUID(), service = new PortalCheckoutService()
    const first = await service.createCheckoutSession(a.ctx, { ...a.intent, idempotencyKey: key })
    const second = await service.createCheckoutSession(b.ctx, { ...b.intent, idempotencyKey: key })
    expect(first.id).not.toBe(second.id)
    expect(first.idempotencyKey).not.toBe(second.idempotencyKey)
  })
  it('does not invent expiry for a catalog pack configured with no expiry', async () => {
    const f = await packageFixture(), service = new PortalCheckoutService()
    await db.offering.update({ where: { id: f.offeringId }, data: { intervalUnit: null, intervalCount: null } })
    const session = await service.createCheckoutSession(f.ctx, f.intent)
    const cash = new InvoiceCollectionService(), authority = (tx: Prisma.TransactionClient) => requirePermission(f.admin, f.org, 'finance.write', tx)
    const quote = await cash.quote(f.org, f.admin, session.invoiceId!, authority)
    const { invoice } = await cash.collect(f.org, f.admin, session.invoiceId!, { amount: '100.02', currency: 'USD', paymentMethod: 'CASH', quoteHash: quote.quoteHash, commandKey: randomUUID(), confirmed: true }, authority)
    await withTenantContext(f.org, tx => MembershipActivationService.activateSettledPurchase(tx, { organizationId: f.org, invoice, receivedAt: invoice.paidAt! }))
    const entitlement = await db.entitlement.findUniqueOrThrow({ where: { id: session.entitlementId! } })
    expect(entitlement.validUntil).toBeNull()
    expect(entitlement.validFrom).toBeInstanceOf(Date)
    expect(await db.creditLedgerEntry.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'portal.package_payment_review_required' } })).toBe(0)
  })
  it('cancels the unpaid package rights with the invoice instead of leaving an activatable pending entitlement', async () => {
    const f = await packageFixture(), service = new PortalCheckoutService(), session = await service.createCheckoutSession(f.ctx, f.intent)
    await service.cancelCheckoutSession(f.ctx, session.id)
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: session.entitlementId! } })).status).toBe('CANCELLED')
    expect((await db.invoice.findUniqueOrThrow({ where: { id: session.invoiceId! } })).status).toBe('CANCELLED')
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('refuses collection if a pending checkout snapshot no longer matches the captured purchase command', async () => {
    const f = await packageFixture(), service = new PortalCheckoutService(), session = await service.createCheckoutSession(f.ctx, f.intent)
    const snapshot = session.itemSnapshot as Prisma.JsonObject
    const purchase = snapshot.purchase as Prisma.JsonObject
    await db.onlineCheckoutSession.update({ where: { id: session.id }, data: { itemSnapshot: { ...snapshot, purchase: { ...purchase, intervalCount: 60 } } } })
    const cash = new InvoiceCollectionService(), authority = (tx: Prisma.TransactionClient) => requirePermission(f.admin, f.org, 'finance.write', tx)
    await expect(cash.quote(f.org, f.admin, session.invoiceId!, authority)).rejects.toThrow()
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: session.entitlementId! } })).status).toBe('PENDING')
  })
  it('fulfills a configured free package without fabricating a payment or a provider receipt', async () => {
    const f = await packageFixture()
    await db.offeringPrice.update({ where: { id: f.price.id }, data: { amount: '0' } })
    const session = await new PortalCheckoutService().createCheckoutSession(f.ctx, f.intent)
    expect(session.status).toBe('COMPLETED')
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: session.entitlementId! } })).remainingCredits).toBe(37)
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.paymentTransaction.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.creditLedgerEntry.count({ where: { organizationId: f.org, amount: 37 } })).toBe(1)
  })
  it('retains real collected cash for review when the package buyer became inactive before final payment', async () => {
    const f = await packageFixture(), session = await new PortalCheckoutService().createCheckoutSession(f.ctx, f.intent)
    await db.customerProfile.update({ where: { id: session.customerProfileId }, data: { status: 'INACTIVE' } })
    const cash = new InvoiceCollectionService(), authority = (tx: Prisma.TransactionClient) => requirePermission(f.admin, f.org, 'finance.write', tx)
    const quote = await cash.quote(f.org, f.admin, session.invoiceId!, authority)
    const result = await cash.collect(f.org, f.admin, session.invoiceId!, { amount: '100.02', currency: 'USD', paymentMethod: 'CASH', quoteHash: quote.quoteHash, commandKey: randomUUID(), confirmed: true }, authority)
    expect(result.invoice.status).toBe('PAID')
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await db.entitlement.findUniqueOrThrow({ where: { id: session.entitlementId! } })).status).toBe('PENDING')
    expect(await db.creditLedgerEntry.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'portal.package_payment_review_required' } })).toBe(1)
  })
  it('does not accept claimed staff permissions to cancel another buyer package', async () => {
    const f = await packageFixture(), service = new PortalCheckoutService(), session = await service.createCheckoutSession(f.ctx, f.intent)
    await expect(service.cancelCheckoutSession({ ...f.ctx, userId: f.other }, session.id)).rejects.toThrow()
    expect((await db.invoice.findUniqueOrThrow({ where: { id: session.invoiceId! } })).status).toBe('PENDING')
  })
  it('does not accept a staff-supplied bank reference as proof of received money', async () => {
    const f = await fixture()
    const result = await new PortalCheckoutService().confirmCheckoutSession(f.ctx, { sessionId: f.row.id, paymentProvider: 'SEPAY', providerReference: 'STUVIN unverified reference' })
    expect(result.status).toBe('HELD')
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f.row.invoiceId! } })).status).toBe('PENDING')
    expect((await db.appointment.findUniqueOrThrow({ where: { id: f.row.appointmentId! } })).status).toBe('REQUESTED')
  })
  it('does not return another customer checkout to an unrelated user merely because it is in the same studio', async () => {
    const f = await fixture()
    await expect(new PortalCheckoutService().confirmCheckoutSession({ ...f.ctx, userId: f.other, role: 'INSTRUCTOR', permissions: ['customer_portal.access'] },
      { sessionId: f.row.id, paymentProvider: 'SEPAY' })).rejects.toThrow()
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('does not let an old outbox replay bypass checkout ownership or current settlement', async () => {
    const f = await fixture(), commandKey = randomUUID()
    await db.outboxEvent.create({ data: { organizationId: f.org, eventType: 'portal.checkout_completed', idempotencyKey: commandKey,
      payload: { session: JSON.parse(JSON.stringify({ ...f.row, status: 'COMPLETED' })) } } })
    const service = new PortalCheckoutService()
    const own = await service.confirmCheckoutSession(f.ctx, { sessionId: f.row.id, paymentProvider: 'SEPAY', idempotencyKey: commandKey })
    expect(own.status).toBe('HELD')
    await expect(service.confirmCheckoutSession({ ...f.ctx, userId: f.other, role: 'INSTRUCTOR', permissions: ['customer_portal.access'] },
      { sessionId: f.row.id, paymentProvider: 'SEPAY', idempotencyKey: commandKey })).rejects.toThrow()
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('does not manufacture package settlement or configured credits from a staff bank reference', async () => {
    const f = await fixture()
    const appointment = await db.appointment.findUniqueOrThrow({ where: { id: f.row.appointmentId! } })
    await db.offering.update({ where: { id: appointment.offeringId }, data: { type: 'CREDIT_PACK', entitlementType: 'CREDIT_BASED', creditsPerPeriod: 37,
      intervalUnit: 'DAY', intervalCount: 23 } })
    const price = await db.offeringPrice.create({ data: { organizationId: f.org, offeringId: appointment.offeringId, amount: '100000', currency: 'VND', effectiveFrom: new Date() } })
    await db.invoice.update({ where: { id: f.row.invoiceId! }, data: { sourceId: appointment.offeringId, pricingSourceType: 'OFFERING_PRICE', pricingSourceId: price.id } })
    await db.onlineCheckoutSession.update({ where: { id: f.row.id }, data: { sessionType: 'MEMBERSHIP_OR_PACK', status: 'PENDING', appointmentId: null,
      offeringId: appointment.offeringId, itemSnapshot: { offeringId: appointment.offeringId, priceId: price.id, creditsPerPeriod: 37, intervalUnit: 'DAY', intervalCount: 23 } } })
    const result = await new PortalCheckoutService().confirmCheckoutSession(f.ctx, { sessionId: f.row.id, paymentProvider: 'SEPAY', providerReference: 'STUVIN unverified package reference' })
    expect(result.status).toBe('PENDING')
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.entitlement.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.creditLedgerEntry.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f.row.invoiceId! } })).status).toBe('PENDING')
  })
})
