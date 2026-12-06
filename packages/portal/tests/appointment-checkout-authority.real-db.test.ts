/** Real PostgreSQL/app-role domain tests. Session rows are real; this is not HTTP login or provider certification. */
import { randomUUID, randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { getUserPermissions, requirePermission, hashPassword, passwordResetTokenDigest, resetPasswordWithToken } from '@stuvin/auth'
import { InvoiceCollectionService } from '@stuvin/finance'
import { Prisma, PrismaClient, prisma, withTenantContext, claimOutboxEvents, markEventProcessed, type TenantPrismaClient } from '@stuvin/db'
import { AppointmentService } from '@stuvin/location'
import { processAppointmentPaymentFulfillment } from '../../../services/worker/src/appointment-payment-fulfillment.ts'
import { PortalCheckoutService } from '../src/portal-checkout.service.ts'
import { CustomerAppointmentPurchaseService } from '../src/customer-appointment-purchase.service.ts'
import type { TenantContext } from '../src/types.ts'
import { drainedTest } from './helpers/drained-test.ts'
import { assertIsolatedDatabase } from './helpers/isolated-database.ts'

type SignedContext = TenantContext & { sessionId: string }
interface Fixture {
  organizationId: string
  userA: string
  userB: string
  sessionA: string
  sessionB: string
  profileA: string
  profileB: string
  child: string
  grantA: string
  appointmentId: string
}
interface FixtureOptions {
  buyer?: 'SELF' | null
  participant?: 'SELF' | 'OTHER' | 'CHILD' | null
  amount?: string
}

describe('Appointment checkout: current buyer, participant and one primary obligation', () => {
  const { it, track, drain } = drainedTest()
  const prefix = `appointment_checkout_${randomUUID().replaceAll('-', '')}`
  const organizations: string[] = [], users: string[] = [], resetVerifications: string[] = []
  const checkout = new PortalCheckoutService()
  let admin: PrismaClient, owner: PrismaClient
  let allowed = false, database = '', ownership = '', sequence = 0

  beforeAll(() => track((async () => {
    assertIsolatedDatabase()
    owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL! })
    admin = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL! })
    const [control] = await owner.$queryRaw<Array<{ database: string; role: string; ownership: string | null }>>`
      SELECT current_database() AS database,current_user AS role,shobj_description(oid,'pg_database') AS ownership
      FROM pg_database WHERE datname=current_database()`
    const [app] = await prisma.$queryRaw<Array<{ database: string; role: string; safe: boolean }>>`
      SELECT current_database() AS database,current_user AS role,NOT rolsuper AND NOT rolbypassrls AS safe
      FROM pg_roles WHERE rolname=current_user`
    const [platform] = await admin.$queryRaw<Array<{ database: string; role: string }>>`
      SELECT current_database() AS database,current_user AS role`
    expect(control?.role).toBe('stuvin')
    expect(control?.ownership).toMatch(/^STUVIN isolated /)
    expect(app).toMatchObject({ database: control?.database, role: 'stuvin_app', safe: true })
    expect(platform).toMatchObject({ database: control?.database, role: 'stuvin_platform_admin' })
    if (!control?.ownership) throw new Error('Owned clone comment is required')
    database = control.database
    ownership = control.ownership
    allowed = true
  })()))

  afterAll(async () => {
    try {
      await drain()
      if (!allowed) return
      assertIsolatedDatabase()
      await owner.$transaction(async tx => {
        expect(await tx.$queryRaw`SELECT current_database() AS database,shobj_description(oid,'pg_database') AS ownership FROM pg_database WHERE datname=current_database()`)
          .toEqual([{ database, ownership }])
        // Only the explicitly recorded fixture namespace may bypass immutable-history cleanup guards.
        await tx.$executeRaw`SET LOCAL session_replication_role = replica`
        const where = { organizationId: { in: organizations } }
        await tx.outboxEvent.deleteMany({ where })
        await tx.auditLogBusiness.deleteMany({ where })
        await tx.paymentAllocation.deleteMany({ where })
        await tx.paymentAttempt.deleteMany({ where })
        await tx.creditLedgerEntry.deleteMany({ where })
        await tx.entitlement.deleteMany({ where })
        await tx.payment.deleteMany({ where })
        await tx.paymentTransaction.deleteMany({ where })
        await tx.onlineCheckoutSession.deleteMany({ where })
        await tx.invoiceLine.deleteMany({ where: { invoice: where } })
        await tx.invoice.deleteMany({ where })
        await tx.appointmentResource.deleteMany({ where })
        await tx.appointment.deleteMany({ where })
        await tx.offeringLocationAvailability.deleteMany({ where })
        await tx.offeringPrice.deleteMany({ where })
        await tx.offering.deleteMany({ where })
        await tx.instructorProfile.deleteMany({ where })
        await tx.location.deleteMany({ where })
        await tx.customerRelationship.deleteMany({ where })
        await tx.customerPortalAccess.deleteMany({ where })
        await tx.customerProfile.deleteMany({ where })
        await tx.featureFlag.deleteMany({ where })
        await tx.membership.deleteMany({ where })
        await tx.session.deleteMany({ where: { userId: { in: users } } })
        await tx.verification.deleteMany({ where: { id: { in: resetVerifications } } })
        await tx.account.deleteMany({ where: { userId: { in: users } } })
        await tx.user.deleteMany({ where: { id: { in: users } } })
        await tx.organization.deleteMany({ where: { id: { in: organizations } } })
      })
    } finally {
      await Promise.all([admin?.$disconnect(), owner?.$disconnect(), prisma.$disconnect()])
    }
  })

  async function fixture(options: FixtureOptions = {}): Promise<Fixture> {
    expect(allowed).toBe(true)
    const organizationId = `${prefix}_${sequence++}`
    const userA = `${organizationId}_a`, userB = `${organizationId}_b`
    const profileA = `${organizationId}_profile_a`, profileB = `${organizationId}_profile_b`, child = `${organizationId}_child`
    const sessionA = `${organizationId}_session_a`, sessionB = `${organizationId}_session_b`, grantA = `${organizationId}_grant_a`
    const appointmentId = `${organizationId}_appointment`, offeringId = `${organizationId}_offering`, priceId = `${organizationId}_price`
    const locationId = `${organizationId}_location`, instructorId = `${organizationId}_instructor`
    const buyer = options.buyer === null ? null : profileA
    const participant = options.participant === null ? null : options.participant === 'OTHER' ? profileB : options.participant === 'CHILD' ? child : profileA
    const amount = new Prisma.Decimal(options.amount ?? '25.00')
    const now = Date.now(), startAt = new Date(now + 86_400_000)
    // Record IDs before the atomic transaction so an uncertain commit still has an owned cleanup namespace.
    organizations.push(organizationId)
    users.push(userA, userB)
    await admin.$transaction(async tx => {
      await tx.organization.create({ data: { id: organizationId, slug: organizationId, name: 'STUVIN appointment checkout fixture', currency: 'USD' } })
      await tx.user.createMany({ data: [userA, userB].map(id => ({ id, name: 'STUVIN independent customer fixture', email: `${id}@example.invalid` })) })
      await tx.session.createMany({ data: [
        { id: sessionA, userId: userA, token: randomUUID(), expiresAt: new Date(now + 3_600_000), activeOrganizationId: organizationId },
        { id: sessionB, userId: userB, token: randomUUID(), expiresAt: new Date(now + 3_600_000), activeOrganizationId: organizationId },
      ] })
      await tx.customerProfile.createMany({ data: [
        { id: profileA, organizationId, userId: userA, fullName: 'STUVIN customer A', status: 'ACTIVE' },
        { id: profileB, organizationId, userId: userB, fullName: 'STUVIN customer B', status: 'ACTIVE' },
        { id: child, organizationId, fullName: 'STUVIN dependent fixture', status: 'ACTIVE' },
      ] })
      await tx.customerPortalAccess.createMany({ data: [
        { id: grantA, organizationId, userId: userA, customerProfileId: profileA, accessRole: 'SELF', status: 'ACTIVE' },
        { id: `${organizationId}_grant_b`, organizationId, userId: userB, customerProfileId: profileB, accessRole: 'SELF', status: 'ACTIVE' },
      ] })
      await tx.featureFlag.createMany({ data: ['feature_customer_portal_enabled', 'feature_appointments_enabled'].map(key => ({ organizationId, key, enabled: true })) })
      await tx.location.create({ data: { id: locationId, organizationId, name: 'STUVIN appointment location', status: 'ACTIVE' } })
      await tx.instructorProfile.create({ data: { id: instructorId, organizationId, fullName: 'STUVIN instructor fixture', status: 'ACTIVE' } })
      await tx.offering.create({ data: { id: offeringId, organizationId, name: 'STUVIN appointment service', type: 'SERVICE', status: 'ACTIVE', isAllLocations: true } })
      await tx.offeringPrice.create({ data: { id: priceId, organizationId, offeringId, amount, currency: 'USD', status: 'ACTIVE', effectiveFrom: new Date(now - 60_000) } })
      await tx.appointment.create({ data: {
        id: appointmentId, organizationId, customerId: buyer, customerProfileId: participant, offeringId,
        instructorProfileId: instructorId, locationId, status: 'HELD', startAt, endAt: new Date(startAt.getTime() + 3_600_000),
        durationMinutes: 60, holdExpiresAt: new Date(now + 600_000), priceAmount: amount, currency: 'USD',
        serviceSnapshot: { offeringId, offeringName: 'STUVIN appointment service', priceId, amount: amount.toString(), currency: 'USD', timezone: 'Asia/Ho_Chi_Minh', actorUserId: userA, bookingMode: 'HELD' },
      } })
    })
    return { organizationId, userA, userB, sessionA, sessionB, profileA, profileB, child, grantA, appointmentId }
  }

  async function context(f: Fixture, actor: 'A' | 'B' = 'A'): Promise<SignedContext> {
    const userId = actor === 'A' ? f.userA : f.userB
    const permissions = await withTenantContext(f.organizationId, tx => getUserPermissions(userId, f.organizationId, tx))
    expect(permissions).toEqual(expect.arrayContaining(['customer_portal.access', 'customer_booking.create']))
    expect(permissions).not.toContain('*')
    return { organizationId: f.organizationId, userId, sessionId: actor === 'A' ? f.sessionA : f.sessionB, role: 'MEMBER', permissions }
  }

  function request(f: Fixture, idempotencyKey = randomUUID(), studentId?: string) {
    return { customerProfileId: f.profileA, sessionType: 'APPOINTMENT' as const, appointmentId: f.appointmentId, idempotencyKey, ...(studentId === undefined ? {} : { studentId }) }
  }

  async function collectionAuthority(f: Fixture) {
    const cashier = `${f.organizationId}_cashier`
    users.push(cashier)
    await admin.$transaction(async tx => {
      await tx.user.create({ data: { id: cashier, email: `${cashier}@example.invalid`, name: 'STUVIN actual cashier fixture' } })
      await tx.membership.create({ data: { organizationId: f.organizationId, userId: cashier, role: 'ADMIN' } })
    })
    return { cashier, collect: new InvoiceCollectionService(), authorize: (tx: Prisma.TransactionClient) => requirePermission(cashier, f.organizationId, 'finance.write', tx) }
  }

  async function counts(f: Fixture) {
    const where = { organizationId: f.organizationId }
    const [invoices, checkouts, payments] = await Promise.all([
      admin.invoice.count({ where }), admin.onlineCheckoutSession.count({ where }), admin.payment.count({ where }),
    ])
    return { invoices, checkouts, payments }
  }

  for (const operation of ['CREATE', 'OBSERVE', 'CANCEL'] as const) {
    it(`serializes actual password reset before direct Portal ${operation} without a user/session deadlock`, async () => {
      const f = await fixture(), ctx = await context(f)
      const existing = operation === 'CREATE' ? null : await checkout.createCheckoutSession(ctx, request(f))
      const before = await counts(f), appointment = await admin.appointment.findUniqueOrThrow({ where: { id: f.appointmentId } })
      const email = `${f.userA}@example.invalid`, resetToken = 'rst_' + randomBytes(24).toString('hex')
      await admin.account.create({ data: { userId: f.userA, accountId: f.userA, providerId: 'credential', password: await hashPassword('STUVIN-Old-portal-fixture') } })
      const pointer = await admin.verification.create({ data: { identifier: 'reset_pwd_' + email, value: passwordResetTokenDigest(f.userA, email, resetToken), expiresAt: new Date(Date.now() + 60000) } })
      resetVerifications.push(pointer.id)
      let entered!: () => void, release!: () => void, paused = false
      const held = new Promise<void>(resolve => { entered = resolve }), resume = new Promise<void>(resolve => { release = resolve })
      // Only schedule the real query result; all credential, revocation and Portal SQL remains actual.
      const controlled = prisma.$extends({ query: { user: { findUnique: async ({ args, query }) => {
        const row = await query(args)
        if (!paused && args.where.id === f.userA) { paused = true; entered(); await resume }
        return row
      } } } })
      const reset = track(resetPasswordWithToken({ email, token: resetToken, newPassword: 'STUVIN-New-portal-fixture' }, controlled as unknown as PrismaClient))
      let pending: Promise<{ value: unknown; error: unknown }> | undefined
      try {
        await Promise.race([held, reset.then(() => { throw new Error('Actual reset completed before the scheduling gate') })])
        const command = operation === 'CREATE' ? checkout.createCheckoutSession(ctx, request(f))
          : operation === 'OBSERVE' ? checkout.confirmCheckoutSession(ctx, { sessionId: existing!.id, paymentProvider: 'SEPAY' })
          : checkout.cancelCheckoutSession(ctx, existing!.id)
        pending = track(command.then(value => ({ value, error: null }), (error: unknown) => ({ value: null, error })))
        const deadline = Date.now() + 1000
        while (true) {
          const waiting = await owner.$queryRaw<Array<{ count: number }>>`SELECT count(*)::int count FROM pg_stat_activity WHERE datname=current_database() AND usename='stuvin_app' AND wait_event_type='Lock' AND query LIKE '%FROM users%FOR SHARE%'`
          if (waiting[0]!.count) break
          expect(Date.now()).toBeLessThan(deadline); await new Promise(resolve => setTimeout(resolve, 10))
        }
        release(); expect(await reset).toEqual({ revokedSessions: 1 })
        const outcome = await pending; expect(outcome.value).toBeNull(); expect(outcome.error).toMatchObject({ statusCode: 401 })
        expect(await counts(f)).toEqual(before)
        const after = await admin.appointment.findUniqueOrThrow({ where: { id: f.appointmentId } })
        expect(after.status).toBe(appointment.status); expect(after.version).toBe(appointment.version)
        if (existing) expect(await admin.onlineCheckoutSession.findUniqueOrThrow({ where: { id: existing.id } })).toMatchObject({ status: existing.status })
      } finally { release(); await Promise.allSettled([reset, pending]) }
    })
  }

  it('allows the actual self buyer and participant without creating a Payment', async () => {
    const f = await fixture(), ctx = await context(f)
    const result = await checkout.createCheckoutSession(ctx, request(f))
    expect(result).toMatchObject({ organizationId: f.organizationId, userId: f.userA, customerProfileId: f.profileA, appointmentId: f.appointmentId, status: 'HELD' })
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 0 })
    const invoice = await admin.invoice.findFirstOrThrow({ where: { organizationId: f.organizationId, id: result.invoiceId! } })
    expect(invoice.customerProfileId).toBe(f.profileA)
    expect(invoice.amount.toFixed(2)).toBe('25.00')
    expect(invoice.currency).toBe('USD')
  })

  it('rejects another real customer buying for a foreign buyer in the same studio', async () => {
    const f = await fixture(), ctx = await context(f, 'B')
    await expect(checkout.createCheckoutSession(ctx, request(f))).rejects.toMatchObject({ statusCode: 403 })
    expect(await counts(f)).toEqual({ invoices: 0, checkouts: 0, payments: 0 })
  })

  for (const supplied of ['OMITTED', 'SPOOF_SELF', 'ACTUAL_FOREIGN'] as const) {
    it(`checks the stored foreign participant when studentId is ${supplied}`, async () => {
      const f = await fixture({ participant: 'OTHER' }), ctx = await context(f)
      const student = supplied === 'OMITTED' ? undefined : supplied === 'SPOOF_SELF' ? f.profileA : f.profileB
      await expect(checkout.createCheckoutSession(ctx, request(f, randomUUID(), student))).rejects.toMatchObject({ statusCode: 403 })
      expect(await counts(f)).toEqual({ invoices: 0, checkouts: 0, payments: 0 })
      expect(await admin.appointment.findUniqueOrThrow({ where: { id: f.appointmentId } })).toMatchObject({ customerId: f.profileA, customerProfileId: f.profileB })
    })
  }

  it('rechecks a revoked grant before returning the same checkout command', async () => {
    const f = await fixture(), ctx = await context(f), input = request(f)
    await checkout.createCheckoutSession(ctx, input)
    await admin.customerPortalAccess.update({ where: { id: f.grantA }, data: { status: 'REVOKED' } })
    await expect(checkout.createCheckoutSession(ctx, input)).rejects.toMatchObject({ statusCode: 403 })
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 0 })
  })

  it('rejects an expired actual session even when the captured permission list still permits booking', async () => {
    const f = await fixture(), ctx = await context(f)
    await admin.session.update({ where: { id: f.sessionA }, data: { expiresAt: new Date(Date.now() - 1000) } })
    await expect(checkout.createCheckoutSession(ctx, request(f))).rejects.toMatchObject({ statusCode: 401 })
    expect(await counts(f)).toEqual({ invoices: 0, checkouts: 0, payments: 0 })
  })

  it('allows a current guardian relationship and denies replay after that relationship is revoked', async () => {
    const f = await fixture({ participant: 'CHILD' }), ctx = await context(f), input = request(f)
    const relation = await admin.customerRelationship.create({ data: { organizationId: f.organizationId, customerId: f.profileA, relatedCustomerId: f.child, relationshipType: 'GUARDIAN', status: 'ACTIVE', effectiveDate: new Date(Date.now() - 60_000) } })
    await checkout.createCheckoutSession(ctx, input)
    await admin.customerRelationship.update({ where: { id: relation.id }, data: { deletedAt: new Date() } })
    await expect(checkout.createCheckoutSession(ctx, input)).rejects.toMatchObject({ statusCode: 403 })
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 0 })
  })

  it('returns one checkout and primary invoice for six simultaneous copies of the same UUID', async () => {
    const f = await fixture(), ctx = await context(f), input = request(f)
    const results = await Promise.all(Array.from({ length: 6 }, () => checkout.createCheckoutSession(ctx, input)))
    expect(new Set(results.map(result => result.id)).size).toBe(1)
    expect(new Set(results.map(result => result.invoiceId)).size).toBe(1)
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 0 })
  })

  it('keeps one primary invoice and checkout when six different UUIDs compete for the same appointment', async () => {
    const f = await fixture(), ctx = await context(f)
    const inputs = Array.from({ length: 6 }, () => request(f))
    const results = await Promise.allSettled(inputs.map(input => checkout.createCheckoutSession(ctx, input)))
    const accepted = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
    expect(accepted.length).toBeGreaterThan(0)
    expect(new Set(accepted.map(result => result.id)).size).toBe(1)
    for (const result of results) if (result.status === 'rejected') expect(result.reason).toMatchObject({ statusCode: 409 })
    // Conflicting keys may be refused; they must not create alias checkout rows or another primary debt.
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 0 })
  })

  it('retains the exact large Decimal appointment price in the checkout and invoice', async () => {
    const amount = '99999999999999.99', f = await fixture({ amount }), ctx = await context(f)
    const result = await checkout.createCheckoutSession(ctx, request(f))
    const invoice = await admin.invoice.findFirstOrThrow({ where: { organizationId: f.organizationId, id: result.invoiceId! } })
    expect(result.totalAmount.toFixed(2)).toBe(amount)
    expect(invoice.amount.toFixed(2)).toBe(amount)
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 0 })
  })

  it('rejects a real session belonging to the other customer', async () => {
    const f = await fixture(), ctx = await context(f)
    await expect(checkout.createCheckoutSession({ ...ctx, sessionId: f.sessionB }, request(f))).rejects.toMatchObject({ statusCode: 401 })
    expect(await counts(f)).toEqual({ invoices: 0, checkouts: 0, payments: 0 })
  })

  it('rechecks an expired session before replaying an already committed checkout', async () => {
    const f = await fixture(), ctx = await context(f), input = request(f)
    await checkout.createCheckoutSession(ctx, input)
    await admin.session.update({ where: { id: f.sessionA }, data: { expiresAt: new Date(Date.now() - 1000) } })
    await expect(checkout.createCheckoutSession(ctx, input)).rejects.toMatchObject({ statusCode: 401 })
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 0 })
  })

  it('requires review for an earlier invoice instead of issuing another primary obligation', async () => {
    const f = await fixture(), ctx = await context(f)
    await admin.invoice.create({ data: { organizationId: f.organizationId, customerProfileId: f.profileA,
      sourceType: 'PACKAGE', sourceId: f.appointmentId, sourceKey: `${f.appointmentId}:earlier-ingress`,
      pricingSourceType: 'APPOINTMENT', pricingSourceId: f.appointmentId, amount: '25.00', currency: 'USD',
      description: 'STUVIN earlier appointment obligation fixture', paymentCode: randomUUID() } })
    await expect(checkout.createCheckoutSession(ctx, request(f))).rejects.toMatchObject({ statusCode: 409 })
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 0, payments: 0 })
  })

  it('keeps the original commercial snapshot on exact replay after a later appointment price edit', async () => {
    const f = await fixture(), ctx = await context(f), input = request(f)
    const saved = await checkout.createCheckoutSession(ctx, input)
    await admin.appointment.update({ where: { id: f.appointmentId }, data: { priceAmount: '50.00', version: { increment: 1 } } })
    const replay = await checkout.createCheckoutSession(ctx, input)
    expect(replay.id).toBe(saved.id)
    expect(replay.totalAmount.toFixed(2)).toBe('25.00')
    expect(replay.itemSnapshot).toEqual(saved.itemSnapshot)
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 0 })
  })

  async function checkoutState(f: Fixture, saved: { id: string; invoiceId: string | null }) {
    if (!saved.invoiceId) throw new Error('Fixture checkout invoice is required')
    const [invoice, session, appointment, totals] = await Promise.all([
      admin.invoice.findUniqueOrThrow({ where: { id: saved.invoiceId }, select: { id: true, organizationId: true, customerProfileId: true, status: true, amount: true, currency: true, paidAt: true, updatedAt: true } }),
      admin.onlineCheckoutSession.findUniqueOrThrow({ where: { id: saved.id }, select: { id: true, organizationId: true, userId: true, customerProfileId: true, appointmentId: true, invoiceId: true, status: true, totalAmount: true, currency: true, updatedAt: true } }),
      admin.appointment.findUniqueOrThrow({ where: { id: f.appointmentId }, select: { id: true, organizationId: true, customerId: true, customerProfileId: true, status: true, version: true, priceAmount: true, currency: true, updatedAt: true } }),
      counts(f),
    ])
    return { invoice, session, appointment, totals }
  }

  async function deniedCheckoutActions(f: Fixture, ctx: SignedContext, saved: { id: string; invoiceId: string | null }, expectedStatus: number) {
    const before = await checkoutState(f, saved)
    const outcome = async (action: () => Promise<unknown>) => {
      try { await action(); return { status: 'fulfilled' } }
      catch (reason) {
        return { status: 'rejected', statusCode: reason !== null && typeof reason === 'object' && 'statusCode' in reason ? reason.statusCode : null }
      }
    }
    // Observe both operations even if the first unexpectedly succeeds on the RED source.
    const confirm = await outcome(() => checkout.confirmCheckoutSession(ctx, { sessionId: saved.id, paymentProvider: 'SEPAY' }))
    const cancel = await outcome(() => checkout.cancelCheckoutSession(ctx, saved.id))
    expect({ confirm, cancel, state: await checkoutState(f, saved) }).toEqual({
      confirm: { status: 'rejected', statusCode: expectedStatus },
      cancel: { status: 'rejected', statusCode: expectedStatus },
      state: before,
    })
  }

  it('denies confirm and cancel after the appointment buyer grant is revoked even when another self grant preserves permissions', async () => {
    const f = await fixture(), ctx = await context(f)
    const saved = await checkout.createCheckoutSession(ctx, request(f))
    await admin.$transaction(async tx => {
      await tx.customerPortalAccess.update({ where: { id: f.grantA }, data: { status: 'REVOKED' } })
      await tx.customerProfile.update({ where: { id: f.child }, data: { userId: f.userA } })
      await tx.customerPortalAccess.create({ data: { organizationId: f.organizationId, userId: f.userA, customerProfileId: f.child, accessRole: 'SELF', status: 'ACTIVE' } })
    })
    const stillPermitted = await context(f)
    expect(stillPermitted.permissions).toHaveLength(3)
    await deniedCheckoutActions(f, stillPermitted, saved, 403)
  })

  it('denies confirm and cancel after the actual session expires without changing commercial records', async () => {
    const f = await fixture(), ctx = await context(f)
    const saved = await checkout.createCheckoutSession(ctx, request(f))
    await admin.session.update({ where: { id: f.sessionA }, data: { expiresAt: new Date(Date.now() - 1000) } })
    await deniedCheckoutActions(f, ctx, saved, 401)
  })

  it('denies confirm and cancel after the actual guardian relationship is revoked without changing commercial records', async () => {
    const f = await fixture({ participant: 'CHILD' }), ctx = await context(f)
    const relation = await admin.customerRelationship.create({ data: { organizationId: f.organizationId, customerId: f.profileA, relatedCustomerId: f.child, relationshipType: 'GUARDIAN', status: 'ACTIVE', effectiveDate: new Date(Date.now() - 60_000) } })
    const saved = await checkout.createCheckoutSession(ctx, request(f))
    await admin.customerRelationship.update({ where: { id: relation.id }, data: { deletedAt: new Date() } })
    await deniedCheckoutActions(f, ctx, saved, 403)
  })

  it('cancels an unpaid held appointment once and replays without another mutation', async () => {
    const f = await fixture(), ctx = await context(f)
    const saved = await checkout.createCheckoutSession(ctx, request(f))
    const before = await admin.appointment.findUniqueOrThrow({ where: { id: f.appointmentId } })
    expect((await checkout.cancelCheckoutSession(ctx, saved.id)).status).toBe('CANCELLED')
    const cancelled = await checkoutState(f, saved)
    const appointment = await admin.appointment.findUniqueOrThrow({ where: { id: f.appointmentId } })
    expect(appointment).toMatchObject({ status: 'CANCELLED', version: before.version + 1 })
    expect(appointment.cancelledAt).not.toBeNull()
    expect((await checkout.cancelCheckoutSession(ctx, saved.id)).status).toBe('CANCELLED')
    expect(await checkoutState(f, saved)).toEqual(cancelled)
    expect((await admin.invoice.findUniqueOrThrow({ where: { id: saved.invoiceId! } })).status).toBe('CANCELLED')
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 0 })
  })

  it('preserves legacy payment evidence when no payment transaction row is linked', async () => {
    const f = await fixture(), ctx = await context(f)
    const saved = await checkout.createCheckoutSession(ctx, request(f))
    const payment = await admin.payment.create({ data: { organizationId: f.organizationId, invoiceId: saved.invoiceId!, amount: '1.00', provider: 'CASH', externalTransactionId: `${f.appointmentId}:legacy-receipt`, receivedAt: new Date() } })
    expect(await admin.paymentTransaction.count({ where: { organizationId: f.organizationId, invoiceId: saved.invoiceId } })).toBe(0)
    const before = await checkoutState(f, saved)
    await expect(checkout.cancelCheckoutSession(ctx, saved.id)).rejects.toMatchObject({ statusCode: 409, code: 'PAYMENT_RECONCILIATION_REQUIRED' })
    expect(await checkoutState(f, saved)).toEqual(before)
    expect((await admin.payment.findUniqueOrThrow({ where: { id: payment.id } })).amount.toFixed(2)).toBe('1.00')
  })

  it('quotes and collects an actual appointment checkout without requiring a package entitlement or confirming the calendar early', async () => {
    const f = await fixture(), ctx = await context(f)
    const saved = await checkout.createCheckoutSession(ctx, request(f))
    const { cashier, collect, authorize } = await collectionAuthority(f)
    const quote = await collect.quote(f.organizationId, cashier, saved.invoiceId!, authorize)
    expect(quote.maximumAmount).toBe('25.0000')
    const input = { amount: '25.00', currency: 'USD', paymentMethod: 'CASH' as const, confirmed: true as const, quoteHash: quote.quoteHash, commandKey: randomUUID() }
    const paid = await collect.collect(f.organizationId, cashier, saved.invoiceId!, input, authorize)
    const replay = await collect.collect(f.organizationId, cashier, saved.invoiceId!, input, authorize)
    expect(replay.payment.id).toBe(paid.payment.id)
    expect(paid.invoice.status).toBe('PAID')
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 1 })
    expect(await admin.entitlement.count({ where: { organizationId: f.organizationId } })).toBe(0)
    expect((await admin.onlineCheckoutSession.findUniqueOrThrow({ where: { id: saved.id } })).status).toBe('HELD')
    expect((await admin.appointment.findUniqueOrThrow({ where: { id: f.appointmentId } })).status).toBe('HELD')
    expect(await admin.outboxEvent.count({ where: { organizationId: f.organizationId, eventType: 'appointment.payment_fulfillment' } })).toBe(1)
    await expect(checkout.cancelCheckoutSession(ctx, saved.id)).rejects.toMatchObject({ statusCode: 409, code: 'INVOICE_ALREADY_SETTLED' })
  })

  for (const flow of ['UNCHANGED', 'RESCHEDULED', 'CONFIRMED_EXPIRED'] as const) it(`fulfills only the paid appointment contract through actual outbox claim/handler/ACK (${flow})`, async () => {
    const reschedule = flow === 'RESCHEDULED', alreadyConfirmed = flow === 'CONFIRMED_EXPIRED'
    const f = await fixture(), ctx = await context(f)
    const saved = await checkout.createCheckoutSession(ctx, request(f))
    const { cashier, collect, authorize } = await collectionAuthority(f)
    const quote = await collect.quote(f.organizationId, cashier, saved.invoiceId!, authorize)
    await collect.collect(f.organizationId, cashier, saved.invoiceId!, { amount: '25.00', currency: 'USD', paymentMethod: 'CASH', confirmed: true,
      quoteHash: quote.quoteHash, commandKey: randomUUID() }, authorize)
    const before = await admin.appointment.findUniqueOrThrow({ where: { id: f.appointmentId } })
    if (reschedule || alreadyConfirmed) {
      const permissions = await withTenantContext(f.organizationId, tx => getUserPermissions(cashier, f.organizationId, tx))
      const appointments = new AppointmentService(prisma as unknown as TenantPrismaClient)
      const staffContext = { organizationId: f.organizationId, userId: cashier, permissions }
      if (reschedule) await appointments.rescheduleAppointment(staffContext, f.appointmentId,
        { expectedVersion: before.version, startAt: new Date(before.startAt.getTime() + 86400000).toISOString() })
      else {
        await appointments.confirmAppointment(staffContext, f.appointmentId, { expectedVersion: before.version })
        // Declared elapsed checkout deadline after real paid staff confirmation; no clock mock.
        await admin.onlineCheckoutSession.update({ where: { id: saved.id }, data: { holdExpiresAt: new Date(Date.now() - 1000) } })
      }
    }
    const otherTypes = await admin.outboxEvent.findMany({ where: { organizationId: f.organizationId, eventType: { not: 'appointment.payment_fulfillment' } }, distinct: ['eventType'], select: { eventType: true } })
    const events = await claimOutboxEvents({ db: admin, organizationId: f.organizationId, workerId: `${f.organizationId}_worker`, batchSize: 1,
      excludedEventTypes: otherTypes.map(row => row.eventType) })
    expect(events).toHaveLength(1)
    const event = events[0]!
    expect(event).toMatchObject({ status: 'PROCESSING', idempotencyKey: `appointment-payment:${saved.invoiceId}` })
    const result = await processAppointmentPaymentFulfillment(event)
    expect(result).toMatchObject(reschedule ? { outcome: 'REVIEW_REQUIRED', reason: 'CHECKOUT_COMMERCIAL_CONTRACT_CONFLICT' } : { outcome: alreadyConfirmed ? 'ALREADY_CONFIRMED' : 'CONFIRMED' })
    // The handler committed, but no ACK was recorded: retry must not grant or alert again.
    expect((await admin.outboxEvent.findUniqueOrThrow({ where: { id: event.id } })).status).toBe('PROCESSING')
    expect(await processAppointmentPaymentFulfillment(event)).toMatchObject(reschedule ? { outcome: 'REVIEW_REQUIRED' } : { outcome: 'ALREADY_CONFIRMED' })
    await markEventProcessed(event.id, admin)
    expect((await admin.outboxEvent.findUniqueOrThrow({ where: { id: event.id } })).status).toBe('PROCESSED')
    const appointment = await admin.appointment.findUniqueOrThrow({ where: { id: f.appointmentId } })
    expect(appointment).toMatchObject({ status: reschedule ? 'HELD' : 'CONFIRMED', version: before.version + 1 })
    expect((await admin.onlineCheckoutSession.findUniqueOrThrow({ where: { id: saved.id } })).status).toBe(reschedule ? 'HELD' : 'COMPLETED')
    expect((await admin.invoice.findUniqueOrThrow({ where: { id: saved.invoiceId! } })).status).toBe('PAID')
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 1 })
    expect(await admin.auditLogBusiness.count({ where: { organizationId: f.organizationId, action: reschedule ? 'APPOINTMENT_PAYMENT_REVIEW_REQUIRED' : 'APPOINTMENT_PAYMENT_FULFILLED' } })).toBe(1)
    expect(await admin.outboxEvent.count({ where: { organizationId: f.organizationId, eventType: 'appointment.confirmed' } })).toBe(reschedule ? 0 : 1)
  })

  it('refuses a stale appointment contract before cash is recorded', async () => {
    const f = await fixture(), ctx = await context(f)
    const saved = await checkout.createCheckoutSession(ctx, request(f))
    const { cashier, collect, authorize } = await collectionAuthority(f)
    const quote = await collect.quote(f.organizationId, cashier, saved.invoiceId!, authorize)
    await admin.appointment.update({ where: { id: f.appointmentId }, data: { priceAmount: '50.00', version: { increment: 1 } } })
    await expect(collect.collect(f.organizationId, cashier, saved.invoiceId!, { amount: '25.00', currency: 'USD', paymentMethod: 'CASH', confirmed: true,
      quoteHash: quote.quoteHash, commandKey: randomUUID() }, authorize)).rejects.toMatchObject({ code: 'INVOICE_COLLECTION_REVIEW_REQUIRED', status: 409 })
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 0 })
    expect((await admin.invoice.findUniqueOrThrow({ where: { id: saved.invoiceId! } })).amount.toFixed(2)).toBe('25.00')
  })

  it('requires review when the appointment commercial attestation is missing', async () => {
    const f = await fixture(), ctx = await context(f)
    const saved = await checkout.createCheckoutSession(ctx, request(f))
    const { cashier, collect, authorize } = await collectionAuthority(f)
    // Declared historical-corruption fixture, restricted to this owned checkout.
    await owner.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL session_replication_role=replica`
      expect((await tx.auditLogBusiness.deleteMany({ where: { organizationId: f.organizationId, entityId: saved.id, action: 'APPOINTMENT_CHECKOUT_CREATED' } })).count).toBe(1)
    })
    await expect(collect.quote(f.organizationId, cashier, saved.invoiceId!, authorize)).rejects.toMatchObject({ code: 'INVOICE_COLLECTION_REVIEW_REQUIRED', status: 409 })
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 0 })
  })

  for (const missing of ['BUYER', 'PARTICIPANT'] as const) {
    it(`requires explicit review for a legacy appointment with missing ${missing}`, async () => {
      const f = await fixture(missing === 'BUYER' ? { buyer: null } : { participant: null }), ctx = await context(f)
      await expect(checkout.createCheckoutSession(ctx, request(f))).rejects.toMatchObject({ statusCode: 409 })
      expect(await counts(f)).toEqual({ invoices: 0, checkouts: 0, payments: 0 })
    })
  }

  const customerPurchase = new CustomerAppointmentPurchaseService()
  it('recovers one primary appointment checkout across concurrent customer commands and reload lookups', async () => {
    const f = await fixture(), ctx = await context(f), input = { appointmentId: f.appointmentId }
    expect(await customerPurchase.lookup(ctx, input)).toMatchObject({ state: 'UNPAID', canStart: true, receipt: null })
    expect(await counts(f)).toEqual({ invoices: 0, checkouts: 0, payments: 0 })
    const receipts = await Promise.all([customerPurchase.create(ctx, input), customerPurchase.create(ctx, input), customerPurchase.create(ctx, input)])
    expect(new Set(receipts.map(row => row.receipt?.checkoutSessionId)).size).toBe(1)
    expect(receipts[0]).toMatchObject({ state: 'PENDING', receipt: { totalAmount: '25.0000', outstandingAmount: '25.0000', canPay: true } })
    expect((await customerPurchase.lookup(ctx, input)).receipt?.invoiceId).toBe(receipts[0]!.receipt?.invoiceId)
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 0 })
  })
  it('keeps requests pending staff approval and creates no payment obligation for them', async () => {
    const f = await fixture(), ctx = await context(f), input = { appointmentId: f.appointmentId }
    await admin.appointment.update({ where: { id: f.appointmentId }, data: { status: 'REQUESTED', holdExpiresAt: null } })
    expect(await customerPurchase.lookup(ctx, input)).toMatchObject({ state: 'AWAITING_APPROVAL', canStart: false, receipt: null })
    await expect(customerPurchase.create(ctx, input)).rejects.toMatchObject({ code: 'APPOINTMENT_PAYMENT_NOT_AVAILABLE', statusCode: 409 })
    expect(await counts(f)).toEqual({ invoices: 0, checkouts: 0, payments: 0 })
  })
  it('rejects foreign buyers, forged permission arrays and expired actual sessions on customer receipt reads', async () => {
    const f = await fixture(), ctx = await context(f), other = await context(f, 'B'), input = { appointmentId: f.appointmentId }
    await customerPurchase.create(ctx, input)
    await expect(customerPurchase.lookup({ ...other, permissions: ['*'] }, input)).rejects.toMatchObject({ statusCode: 403 })
    await expect(customerPurchase.create({ ...ctx, sessionId: f.sessionB }, input)).rejects.toMatchObject({ statusCode: 401 })
    await admin.session.update({ where: { id: f.sessionA }, data: { expiresAt: new Date(Date.now() - 1000) } })
    await expect(customerPurchase.lookup(ctx, input)).rejects.toMatchObject({ statusCode: 401 })
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 0 })
  })
  it('retains an authorized receipt when new commerce is paused without inviting another payment', async () => {
    const f = await fixture(), ctx = await context(f), input = { appointmentId: f.appointmentId }
    const receipt = await customerPurchase.create(ctx, input)
    await admin.featureFlag.update({ where: { organizationId_key: { organizationId: f.organizationId, key: 'feature_customer_portal_enabled' } }, data: { enabled: false } })
    expect(await customerPurchase.lookup(ctx, input)).toMatchObject({ state: 'REVIEW', receipt: { invoiceId: receipt.receipt!.invoiceId, canPay: false } })
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 0 })
    const other = await fixture(), otherCtx = await context(other)
    await admin.featureFlag.update({ where: { organizationId_key: { organizationId: other.organizationId, key: 'feature_customer_portal_enabled' } }, data: { enabled: false } })
    await expect(customerPurchase.create(otherCtx, { appointmentId: other.appointmentId })).rejects.toMatchObject({ statusCode: 409 })
    expect(await counts(other)).toEqual({ invoices: 0, checkouts: 0, payments: 0 })
  })
  it('recovers an earlier Portal checkout with exact large money instead of inventing a replacement command', async () => {
    const f = await fixture({ amount: '999999999999999.99' }), ctx = await context(f), input = { appointmentId: f.appointmentId }
    const earlier = await checkout.createCheckoutSession(ctx, request(f))
    const result = await customerPurchase.create(ctx, input)
    expect(result).toMatchObject({ receipt: { checkoutSessionId: earlier.id, totalAmount: '999999999999999.9900', currency: 'USD' } })
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 0 })
  })
  it('reads partial and full actual CASH settlement and the actual Worker outcome without treating a request as payment', async () => {
    const f = await fixture(), ctx = await context(f), input = { appointmentId: f.appointmentId }, authority = await collectionAuthority(f)
    const receipt = await customerPurchase.create(ctx, input), invoiceId = receipt.receipt!.invoiceId
    const collect = async (amount: string) => {
      const quote = await authority.collect.quote(f.organizationId, authority.cashier, invoiceId, authority.authorize)
      return authority.collect.collect(f.organizationId, authority.cashier, invoiceId, { amount, currency: 'USD', paymentMethod: 'CASH', quoteHash: quote.quoteHash, commandKey: randomUUID(), confirmed: true }, authority.authorize)
    }
    await collect('10.00')
    expect(await customerPurchase.lookup(ctx, input)).toMatchObject({ state: 'PENDING', receipt: { outstandingAmount: '15.0000', capturedAmount: '10.0000', canPay: true, fulfilled: false } })
    await collect('15.00')
    expect(await customerPurchase.lookup(ctx, input)).toMatchObject({ state: 'PAID', receipt: { outstandingAmount: '0.0000', canPay: false, fulfilled: false } })
    const otherTypes = await admin.outboxEvent.findMany({ where: { organizationId: f.organizationId, eventType: { not: 'appointment.payment_fulfillment' } }, distinct: ['eventType'], select: { eventType: true } })
    const worker = 'customer-checkout-' + randomUUID(), events = await claimOutboxEvents({ db: admin, workerId: worker, batchSize: 1, excludedEventTypes: otherTypes.map(row => row.eventType), organizationId: f.organizationId })
    expect(events).toHaveLength(1)
    expect(await processAppointmentPaymentFulfillment(events[0]!)).toMatchObject({ outcome: 'CONFIRMED', appointmentId: f.appointmentId })
    await markEventProcessed(events[0]!.id, admin)
    expect(await customerPurchase.lookup(ctx, input)).toMatchObject({ state: 'PAID', appointmentStatus: 'CONFIRMED', receipt: { fulfilled: true } })
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 2 })
  })
  it('collects an already completed unpaid service without reopening or downgrading the appointment on Worker retry', async () => {
    const f = await fixture(), ctx = await context(f), input = { appointmentId: f.appointmentId }, authority = await collectionAuthority(f)
    const completedAt = new Date(Date.now() - 3600000)
    await admin.appointment.update({ where: { id: f.appointmentId }, data: { status: 'COMPLETED', completedAt, confirmedAt: new Date(Date.now() - 7200000), version: 3,
      startAt: new Date(Date.now() - 10800000), endAt: new Date(Date.now() - 7200000), holdExpiresAt: new Date(Date.now() - 3600000) } })
    const receipt = await customerPurchase.create(ctx, input), invoiceId = receipt.receipt!.invoiceId
    const session = await admin.onlineCheckoutSession.findUniqueOrThrow({ where: { id: receipt.receipt!.checkoutSessionId } })
    expect(session.holdExpiresAt).toBeNull()
    const quote = await authority.collect.quote(f.organizationId, authority.cashier, invoiceId, authority.authorize)
    await authority.collect.collect(f.organizationId, authority.cashier, invoiceId, { amount: '25.00', currency: 'USD', paymentMethod: 'CASH', quoteHash: quote.quoteHash, commandKey: randomUUID(), confirmed: true }, authority.authorize)
    const otherTypes = await admin.outboxEvent.findMany({ where: { organizationId: f.organizationId, eventType: { not: 'appointment.payment_fulfillment' } }, distinct: ['eventType'], select: { eventType: true } })
    const worker = 'completed-checkout-' + randomUUID(), events = await claimOutboxEvents({ db: admin, workerId: worker, batchSize: 1, excludedEventTypes: otherTypes.map(row => row.eventType), organizationId: f.organizationId })
    expect(events).toHaveLength(1)
    for (let retry = 0; retry < 2; retry++) expect(await processAppointmentPaymentFulfillment(events[0]!)).toMatchObject({ outcome: 'ALREADY_COMPLETED', appointmentId: f.appointmentId })
    await markEventProcessed(events[0]!.id, admin)
    expect(await admin.appointment.findUniqueOrThrow({ where: { id: f.appointmentId } })).toMatchObject({ status: 'COMPLETED', completedAt, version: 3 })
    expect(await customerPurchase.lookup(ctx, input)).toMatchObject({ state: 'PAID', appointmentStatus: 'COMPLETED', receipt: { fulfilled: true, canPay: false } })
    expect(await admin.outboxEvent.count({ where: { organizationId: f.organizationId, idempotencyKey: `appointment-payment-confirmed:${invoiceId}` } })).toBe(1)
  })
  it('fails closed for a changed immutable checkout audit instead of presenting payment instructions', async () => {
    const f = await fixture(), ctx = await context(f), input = { appointmentId: f.appointmentId }
    await customerPurchase.create(ctx, input)
    await owner.auditLogBusiness.updateMany({ where: { organizationId: f.organizationId, action: 'APPOINTMENT_CHECKOUT_CREATED' }, data: { metadata: {} } })
    expect(await customerPurchase.lookup(ctx, input)).toMatchObject({ state: 'REVIEW', canStart: false, receipt: null })
    expect(await counts(f)).toEqual({ invoices: 1, checkouts: 1, payments: 0 })
  })

  it('expires the actual session while a receipt waits on the invoice fence and releases no receipt', async () => {
    const f = await fixture(), ctx = await context(f), input = { appointmentId: f.appointmentId }
    const receipt = await customerPurchase.create(ctx, input)
    const observer = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL! })
    let locked!: () => void, rejectLock!: (error: unknown) => void, release!: () => void, blockerPid = 0
    const acquired = new Promise<void>((resolve, reject) => { locked = resolve; rejectLock = reject }), released = new Promise<void>(resolve => { release = resolve })
    const blocker = owner.$transaction(async tx => {
      const [identity] = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() pid`
      blockerPid = identity!.pid
      await tx.$queryRaw`SELECT id FROM invoices WHERE id=${receipt.receipt!.invoiceId} FOR UPDATE`
      locked(); await released
    })
    void blocker.catch(rejectLock)
    let pending: Promise<{ value: unknown; error: unknown }> | null = null
    try {
      await acquired
      const expiresAt = new Date(Date.now() + 1000)
      await admin.session.update({ where: { id: f.sessionA }, data: { expiresAt } })
      pending = track(customerPurchase.lookup(ctx, input)).then(value => ({ value, error: null }), error => ({ value: null, error }))
      const deadline = Date.now() + 700
      let waiting = false
      while (Date.now() < deadline) {
        const [row] = await observer.$queryRaw<Array<{ waiting: boolean }>>`SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND usename='stuvin_app' AND wait_event_type='Lock' AND ${blockerPid}=ANY(pg_blocking_pids(pid)) AND query LIKE '%FROM invoices%' AND pid<>pg_backend_pid()) waiting`
        if (row?.waiting) { waiting = true; break }
        await new Promise(resolve => setTimeout(resolve, 10))
      }
      expect(waiting).toBe(true)
      await new Promise(resolve => setTimeout(resolve, Math.max(0, expiresAt.getTime() - Date.now()) + 20))
    } finally { release(); try { await blocker } finally { await observer.$disconnect() } }
    const result = await pending!
    expect(result.value).toBeNull()
    expect(result.error).toMatchObject({ statusCode: 401 })
  })
})
