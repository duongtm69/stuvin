/** Real catalog/quote/booking/payment authority on an explicitly owned PostgreSQL clone. */
import { randomUUID } from 'node:crypto'
import { beforeAll, afterAll, describe, expect } from 'vitest'
import { Prisma, PrismaClient, prisma, platformPrisma as db, withTenantContext, type TenantPrismaClient, claimOutboxEvents, markEventProcessed } from '@stuvin/db'
import { getUserPermissions, requirePermission, matchesScopedPermission } from '@stuvin/auth'
import { InvoiceCollectionService } from '@stuvin/finance'
import { processAppointmentPaymentFulfillment } from '../../../services/worker/src/appointment-payment-fulfillment.ts'
import { PortalBookingService, PortalCheckoutService } from '../../portal/src/index.ts'
import { AppointmentService } from '../src/appointment.service.ts'
import { AppointmentCatalogService } from '../src/appointment-catalog.service.ts'
import { AppointmentBoardService } from '../src/appointment-board.service.ts'
import { AppointmentBoardConfigurationService } from '../src/appointment-board-configuration.service.ts'
import { AppointmentQuoteService, setAppointmentCatalogActor } from '../src/appointment-quote.ts'
import type { CatalogAuthority, AppointmentQuoteView } from '../src/appointment-catalog.contract.ts'
import { drainedTest } from '../../portal/tests/helpers/drained-test.ts'
import { assertIsolatedDatabase } from '../../portal/tests/helpers/isolated-database.ts'

describe('Appointments persisted catalog and server quote authority', () => {
  const { it, track, drain } = drainedTest(), prefix = `appointment_catalog_${randomUUID().replaceAll('-', '')}`
  const organizations: string[] = [], users: string[] = []
  const catalog = new AppointmentCatalogService(), quotes = new AppointmentQuoteService()
  let owner: PrismaClient, allowed = false, sequence = 0
  beforeAll(() => track((async () => {
    assertIsolatedDatabase()
    owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL! })
    const [identity] = await owner.$queryRaw<Array<{ ownership: string; database: string }>>`SELECT current_database() database,shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`
    expect(identity?.ownership).toMatch(/^STUVIN isolated appointment catalog /)
    expect(identity?.database).toMatch(/^stuvin_web_gate_appointment_catalog_/)
    allowed = true
  })()))
  afterAll(async () => {
    await drain()
    try { if (allowed && organizations.length) await owner.$transaction(async tx => {
      expect(organizations.every(id => id.startsWith(prefix + '_'))).toBe(true)
      await tx.$executeRaw`SET LOCAL session_replication_role=replica`
      const tables = await tx.$queryRaw<Array<{ name: string }>>`SELECT c.relname name FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='organizationId' AND NOT a.attisdropped)`
      for (const { name } of tables) {
        expect(name).toMatch(/^[a-z0-9_]+$/)
        await tx.$executeRawUnsafe(`DELETE FROM public."${name}" WHERE "organizationId"=ANY($1::text[])`, organizations)
      }
      await tx.session.deleteMany({ where: { userId: { in: users } } })
      await tx.user.deleteMany({ where: { id: { in: users } } })
      await tx.organization.deleteMany({ where: { id: { in: organizations } } })
    }, { timeout: 20000 }) } finally { await Promise.all([owner?.$disconnect(), db.$disconnect(), prisma.$disconnect()]) }
  })
  async function fixture(amount = '25.00', currency = 'USD') {
    const org = `${prefix}_${sequence++}`, staff = `${org}_staff`, customer = `${org}_customer`, session = `${staff}_session`, customerSession = `${customer}_session`
    organizations.push(org); users.push(staff, customer)
    const entities = await owner.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN appointment catalog fixture', planTier: 'SCALE', currency, timezone: 'Asia/Ho_Chi_Minh' } })
      await tx.user.createMany({ data: [staff, customer].map(id => ({ id, email: `${id}@example.invalid`, name: 'STUVIN declared appointment actor' })) })
      await tx.session.createMany({ data: [{ id: session, userId: staff, token: randomUUID(), expiresAt: new Date(Date.now() + 3600000) }, { id: customerSession, userId: customer, token: randomUUID(), expiresAt: new Date(Date.now() + 3600000) }] })
      await tx.membership.create({ data: { organizationId: org, userId: staff, role: 'ADMIN' } })
      const buyer = await tx.customerProfile.create({ data: { organizationId: org, userId: customer, fullName: 'STUVIN actual appointment buyer' } })
      await tx.customerPortalAccess.create({ data: { organizationId: org, userId: customer, customerProfileId: buyer.id, accessRole: 'SELF', status: 'ACTIVE' } })
      await tx.featureFlag.createMany({ data: ['feature_appointments_enabled', 'feature_customer_portal_enabled'].map(key => ({ organizationId: org, key, enabled: true })) })
      const location = await tx.location.create({ data: { organizationId: org, name: 'STUVIN appointment location' } })
      const instructor = await tx.instructorProfile.create({ data: { organizationId: org, fullName: 'STUVIN appointment instructor', status: 'ACTIVE' } })
      return { buyer, location, instructor }
    })
    const authority: CatalogAuthority = { organizationId: org, userId: staff, sessionId: session, actorKind: 'STAFF' }
    const portal: CatalogAuthority = { organizationId: org, userId: customer, sessionId: customerSession, actorKind: 'PORTAL' }
    const profile = await catalog.saveService(authority, { expectedVersion: 0, name: 'STUVIN configured service', description: 'Original description stays intact', durationMinutes: 60, price: amount, currency, status: 'ACTIVE', isAllLocations: true, addons: [] })
    const boardId='board_catalog_'+randomUUID().replaceAll('-',''),windows=Array.from({length:7},(_,index)=>({day:index+1,startMinute:0,endMinute:1440}))
    await new AppointmentBoardService().execute(authority,{commandKey:randomUUID(),intent:{operation:'CREATE',id:boardId,expectedVersion:0,value:{name:'STUVIN declared catalog Board',slotInterval:15,color:'#123ABC',serviceIds:[profile.offeringId]}}},'CREATE')
    await new AppointmentBoardConfigurationService().save(authority,{commandKey:randomUUID(),intent:{boardId,expectedBoardVersion:1,expectedVersion:0,value:{timezone:'Asia/Ho_Chi_Minh',isPublic:true,instructors:[{id:entities.instructor.id,windows}],locations:[{id:entities.location.id,windows}],services:[{id:profile.offeringId,windows}]}}})
    return { org, staff, customer, session, customerSession, authority, portal, profile, boardId, ...entities }
  }
  type Fixture = Awaited<ReturnType<typeof fixture>>
  function selection(f: Fixture, addons: Array<{ addonId: string; quantity: number }> = []) {
    return { boardId:f.boardId,serviceId: f.profile.id, instructorId: f.instructor.id, locationId: f.location.id, roomId: null, resourceIds: [], startAt: new Date(Math.ceil((Date.now()+7*86400000)/900000)*900000).toISOString(), addons }
  }
  async function context(f: Fixture) {
    return { organizationId: f.org, userId: f.customer, sessionId: f.customerSession, permissions: await withTenantContext(f.org, tx => getUserPermissions(f.customer, f.org, tx)) }
  }
  async function book(f: Fixture, quote: AppointmentQuoteView, commandKey = randomUUID()) {
    return new PortalBookingService(prisma as unknown as TenantPrismaClient).bookAppointment(await context(f), {
      customerProfileId: f.buyer.id, participantCustomerProfileId: f.buyer.id, offeringId: f.profile.offeringId,
      instructorId: f.instructor.id, locationId: f.location.id, startTime: quote.terms.startAt, endTime: quote.terms.endAt,
      holdDurationSeconds: 900, idempotencyKey: commandKey, catalogQuoteId: quote.id, catalogQuoteHash: quote.hash,
    }, 'HELD')
  }
  async function addon(f: Fixture, amount = '7.50', durationMinutes = 15) {
    const row = await catalog.saveEntity(f.authority, 'addons', { expectedVersion: 0, name: 'STUVIN additional service', amount, currency: 'USD', durationMinutes }) as { id: string; version: number }
    await catalog.saveService(f.authority, { id: f.profile.id, expectedVersion: f.profile.version, offeringId: f.profile.offeringId, offeringExpectedVersion: f.profile.offeringVersion,
      name: 'STUVIN configured service', description: 'Original description stays intact', durationMinutes: 60, status: 'ACTIVE', isAllLocations: true, addons: [{ addonId: row.id, maxQuantity: 2 }] })
    return row
  }
  it('persists a configured service and keeps legacy descriptions without inventing their duration', async () => {
    const f = await fixture()
    const category = await catalog.saveEntity(f.authority, 'categories', { expectedVersion: 0, name: 'STUVIN physical therapy', color: '#123ABC' }) as { id: string }
    expect(category.id).toBeTruthy()
    const legacy = await db.offering.create({ data: { organizationId: f.org, name: 'STUVIN legacy service', type: 'SERVICE', status: 'ACTIVE', description: 'Massage [Category: Keep exact legacy text]' } })
    const view = await catalog.list(f.authority)
    expect(view.services.find(row => row.offeringId === f.profile.offeringId)).toMatchObject({ durationMinutes: 60, amount: '25.0000', configurationRequired: false })
    expect(view.services.find(row => row.offeringId === legacy.id)).toMatchObject({ durationMinutes: null, configurationRequired: true, description: legacy.description })
    expect((await db.offering.findUniqueOrThrow({ where: { id: legacy.id } })).description).toBe(legacy.description)
  })
  it('calculates exact add-on money and full duration on the server', async () => {
    const f = await fixture(), extra = await addon(f)
    const quote = await quotes.create(f.portal, selection(f, [{ addonId: extra.id, quantity: 2 }]))
    expect(quote).toMatchObject({ available: true, terms: { baseAmount: '25.0000', amount: '40.0000', durationMinutes: 90, priceSource: { kind: 'BASE' } } })
    expect(Date.parse(quote.terms.endAt) - Date.parse(quote.terms.startAt)).toBe(90 * 60000)
    const appointment = await book(f, quote)
    expect(appointment).toMatchObject({ durationMinutes: 90, catalogQuoteId: quote.id, currency: 'USD' })
    expect(appointment.priceAmount?.toFixed(4)).toBe('40.0000')
    expect((await db.appointmentCatalogQuote.findUniqueOrThrow({ where: { id: quote.id } })).boundAppointmentId).toBe(appointment.id)
  })
  for (const [amount, currency] of [['1000', 'VND'], ['12.34', 'USD'], ['12.345', 'BHD'], ['99999999999999.99', 'USD']]) it(`preserves exact ${amount} ${currency} in a real server quote`, async () => {
    const f = await fixture(amount, currency), quote = await quotes.create(f.portal, selection(f))
    expect(quote.terms.amount).toBe(new Prisma.Decimal(amount!).toFixed(4))
    expect(quote.terms.currency).toBe(currency)
  })
  it('requires an assigned level rate and lets an explicit instructor override win', async () => {
    const f = await fixture()
    const level = await catalog.saveEntity(f.authority, 'levels', { expectedVersion: 0, name: 'STUVIN senior' }) as { id: string }
    await catalog.saveEntity(f.authority, 'instructorLevels', { expectedVersion: 0, instructorId: f.instructor.id, levelId: level.id })
    await expect(quotes.create(f.portal, selection(f))).rejects.toThrow()
    expect(await db.appointmentCatalogQuote.count({ where: { organizationId: f.org } })).toBe(0)
    await catalog.saveEntity(f.authority, 'levelRates', { expectedVersion: 0, serviceId: f.profile.id, levelId: level.id, amount: '30.01', currency: 'USD' })
    expect((await quotes.create(f.portal, selection(f))).terms).toMatchObject({ amount: '30.0100', priceSource: { kind: 'LEVEL' } })
    await catalog.saveEntity(f.authority, 'instructorRates', { expectedVersion: 0, serviceId: f.profile.id, instructorId: f.instructor.id, amount: '35.02', currency: 'USD' })
    expect((await quotes.create(f.portal, selection(f))).terms).toMatchObject({ amount: '35.0200', priceSource: { kind: 'INSTRUCTOR' } })
  })
  it('rejects foreign, duplicate and excessive add-on selections without recording a quote', async () => {
    const f = await fixture(), extra = await addon(f), foreign = await fixture(), other = await addon(foreign)
    for (const selected of [[{ addonId: other.id, quantity: 1 }], [{ addonId: extra.id, quantity: 3 }], [{ addonId: extra.id, quantity: 1 }, { addonId: extra.id, quantity: 1 }]]) {
      await expect(quotes.create(f.portal, selection(f, selected))).rejects.toThrow()
    }
    expect(await db.appointmentCatalogQuote.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('allows only one actual binding when two commands race for the same quote', async () => {
    const f = await fixture(), quote = await quotes.create(f.portal, selection(f))
    const results = await Promise.allSettled([book(f, quote), book(f, quote)])
    expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter(result => result.status === 'rejected')).toHaveLength(1)
    expect(await db.appointment.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('replays a bound booking after later catalog changes without creating or repricing it', async () => {
    const f = await fixture(), quote = await quotes.create(f.portal, selection(f)), key = randomUUID()
    const appointment = await book(f, quote, key)
    await catalog.saveEntity(f.authority, 'categories', { expectedVersion: 0, name: 'STUVIN later category', color: '#ABC123' })
    const replay = await book(f, quote, key)
    expect(replay.id).toBe(appointment.id)
    expect(replay.priceAmount?.toFixed(4)).toBe('25.0000')
    expect(await db.appointment.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('rejects an unbound stale quote atomically when the catalog revision changes', async () => {
    const f = await fixture(), quote = await quotes.create(f.portal, selection(f))
    await catalog.saveEntity(f.authority, 'categories', { expectedVersion: 0, name: 'STUVIN new category', color: '#ABC123' })
    await expect(book(f, quote)).rejects.toThrow()
    expect(await db.appointment.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.appointmentCatalogQuote.findUniqueOrThrow({ where: { id: quote.id } })).boundAppointmentId).toBeNull()
  })
  it('closes an unbound quote under actual current-owner authority and prevents later binding', async () => {
    const f = await fixture(), quote = await quotes.create(f.portal, selection(f))
    expect(await quotes.recoverBinding(f.portal, quote.id, quote.hash, null, null, true)).toMatchObject({ state: 'UNBOUND_REVOKED' })
    await expect(book(f, quote)).rejects.toThrow()
    expect(await db.appointment.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('does not trust GUC identity after the actual session expires', async () => {
    const f = await fixture()
    await db.session.update({ where: { id: f.session }, data: { expiresAt: new Date(Date.now() - 1000) } })
    await expect(catalog.saveEntity(f.authority, 'categories', { expectedVersion: 0, name: 'STUVIN denied category', color: '#ABC123' })).rejects.toThrow()
    expect(await db.appointmentCatalogCategory.count({ where: { organizationId: f.org } })).toBe(0)
  })
  for (const malformed of [true, {}, 7]) it(`keeps malformed truthy custom assignment fail-closed (${JSON.stringify(malformed)})`, async () => {
    const f = await fixture()
    await db.organization.update({ where: { id: f.org }, data: { settings: { customRoleAssignments: { [f.staff]: malformed } } } })
    expect(await withTenantContext(f.org, tx => getUserPermissions(f.staff, f.org, tx))).toEqual([])
    await expect(withTenantContext(f.org, tx => setAppointmentCatalogActor(tx, f.authority, 'offering.manage'))).rejects.toThrow()
  })
  it('requires review for a malformed truthy custom assignment container instead of silently granting ADMIN', async () => {
    const f = await fixture()
    await db.organization.update({ where: { id: f.org }, data: { settings: { customRoleAssignments: ['restricted'], customRoles: [{ id: 'restricted', permissions: [] }] } } })
    await expect(withTenantContext(f.org, tx => setAppointmentCatalogActor(tx, f.authority, 'offering.manage'))).rejects.toThrow()
  })

  it('does not coerce a numeric custom role identity into a string role identifier', async () => {
    const f = await fixture()
    await db.membership.updateMany({ where: { organizationId: f.org, userId: f.staff }, data: { customRoleId: '7' } })
    await db.organization.update({ where: { id: f.org }, data: { settings: { customRoles: [{ id: 7, permissions: ['*'] }] } } })
    expect(await withTenantContext(f.org, tx => getUserPermissions(f.staff, f.org, tx))).toEqual([])
    await expect(withTenantContext(f.org, tx => setAppointmentCatalogActor(tx, f.authority, 'offering.manage'))).rejects.toThrow()
  })
  it('uses actual current non-admin permissions without widening explicit empty overrides', async () => {
    const f = await fixture()
    await db.membership.updateMany({ where: { organizationId: f.org, userId: f.staff }, data: { role: 'OPERATOR' } })
    const keys = await withTenantContext(f.org, tx => getUserPermissions(f.staff, f.org, tx))
    for (const required of ['offering.read', 'offering.manage', 'pricing.manage', 'appointment.read', 'appointment.manage']) {
      const operation = () => withTenantContext(f.org, tx => setAppointmentCatalogActor(tx, f.authority, required))
      if (keys.some(key => matchesScopedPermission(key, required))) await expect(operation()).resolves.toBeUndefined()
      else await expect(operation()).rejects.toThrow()
    }
    await db.organization.update({ where: { id: f.org }, data: { settings: { roleOverrides: { OPERATOR: [] } } } })
    expect(await withTenantContext(f.org, tx => getUserPermissions(f.staff, f.org, tx))).toEqual([])
    await expect(withTenantContext(f.org, tx => setAppointmentCatalogActor(tx, f.authority, 'offering.read'))).rejects.toThrow()
  })
  for (const status of ['SUSPENDED', 'CANCELLED', 'TRIAL_EXPIRED', 'ARCHIVED'] as const) {
    async function restrictedFixture() {
      const f = await fixture(), quote = await quotes.create(f.portal, selection(f))
      const now = new Date()
      await db.platformSubscription.create({ data: { organizationId: f.org, status, planTier: 'SCALE', billingCycle: 'MONTHLY',
        currentPeriodStart: now, currentPeriodEnd: new Date(now.getTime() + 30 * 86400000) } })
      return { f, quote }
    }
    it(`denies a new customer quote while studio subscription is ${status}`, async () => {
      const { f } = await restrictedFixture()
      const before = await db.appointmentCatalogQuote.count({ where: { organizationId: f.org } })
      await expect(quotes.create(f.portal, selection(f))).rejects.toThrow()
      expect(await db.appointmentCatalogQuote.count({ where: { organizationId: f.org } })).toBe(before)
    })
    it(`denies binding an earlier quote while studio subscription is ${status}`, async () => {
      const { f, quote } = await restrictedFixture()
      await expect(book(f, quote)).rejects.toThrow()
      expect(await db.appointment.count({ where: { organizationId: f.org } })).toBe(0)
      expect((await db.appointmentCatalogQuote.findUniqueOrThrow({ where: { id: quote.id } })).boundAppointmentId).toBeNull()
    })
    it(`retains recovery and close access with booking disabled while subscription is ${status}`, async () => {
      const { f, quote } = await restrictedFixture()
      expect(await quotes.recoverBinding(f.portal, quote.id, quote.hash, null, null)).toMatchObject({ state: 'UNBOUND_ACTIVE', bookingEnabled: false })
      expect(await quotes.recoverBinding(f.portal, quote.id, quote.hash, null, null, true)).toMatchObject({ state: 'UNBOUND_REVOKED' })
      expect(await db.appointment.count({ where: { organizationId: f.org } })).toBe(0)
    })
  }

  for (const boundary of ['HISTORY', 'NEW_ACTOR', 'PRIVATE_TERMS', 'STAFF_PERMISSION'] as const) it(`rejects a NULL SQL authority selector (${boundary})`, async () => {
    const f = await fixture()
    if (boundary === 'PRIVATE_TERMS') await db.offering.update({ where: { id: f.profile.offeringId }, data: { featuredAtCheckout: false } })
    if (boundary === 'NEW_ACTOR') await db.featureFlag.updateMany({ where: { organizationId: f.org, key: 'feature_customer_portal_enabled' }, data: { enabled: false } })
    await expect(withTenantContext(f.org, async tx => {
      const actor = boundary === 'STAFF_PERMISSION' ? f.staff : f.customer, session = boundary === 'STAFF_PERMISSION' ? f.session : f.customerSession
      await tx.$executeRaw`SELECT set_config('app.current_user_id',${actor},true),set_config('app.current_session_id',${session},true)`
      if (boundary === 'HISTORY') return tx.$queryRaw`SELECT public.stuvin_appointment_history_actor(NULL::text)`
      if (boundary === 'NEW_ACTOR') return tx.$queryRaw`SELECT public.stuvin_appointment_actor(NULL::text)`
      if (boundary === 'STAFF_PERMISSION') return tx.$queryRaw`SELECT public.stuvin_appointment_staff_context(NULL::text)`
      const at = selection(f).startAt
      return tx.$queryRaw`SELECT public.stuvin_appointment_quote_terms(${f.profile.id},${f.instructor.id},${f.location.id},NULL::text,'[]'::jsonb,'[]'::jsonb,${at}::timestamptz AT TIME ZONE 'UTC',NULL::text)`
    })).rejects.toThrow()
  })

  it('rejects quote history mutation and platform-role catalog writes', async () => {
    const f = await fixture(), quote = await quotes.create(f.portal, selection(f))
    await expect(withTenantContext(f.org, tx => tx.$executeRaw`UPDATE appointment_catalog_quotes SET amount=0 WHERE id=${quote.id}`)).rejects.toThrow()
    await expect(db.appointmentCatalogCategory.create({ data: { organizationId: f.org, name: 'STUVIN platform cannot write', color: '#ABC123' } })).rejects.toThrow()
    expect((await db.appointmentCatalogQuote.findUniqueOrThrow({ where: { id: quote.id } })).amount.toFixed(4)).toBe('25.0000')
  })
  it('enforces catalog RLS with actual app-role raw SQL', async () => {
    const f = await fixture(), other = await fixture()
    const rows = await withTenantContext(f.org, tx => tx.$queryRaw<Array<{ count: number }>>`SELECT count(*)::int count FROM appointment_service_profiles WHERE "organizationId"=${other.org}`)
    expect(rows).toEqual([{ count: 0 }])
  })
  it('rolls back price, duration, revision and audit together if service attestation fails', async () => {
    const f = await fixture(), before = await catalog.list(f.authority)
    const prices = await db.offeringPrice.findMany({ where: { organizationId: f.org }, orderBy: { id: 'asc' } })
    const auditCount = await db.auditLogBusiness.count({ where: { organizationId: f.org } })
    const fault = `appointment_catalog_fault_${randomUUID().replaceAll('-', '')}`
    expect(f.org).toMatch(/^appointment_catalog_[a-f0-9]{32}_\d+$/)
    await owner.$executeRawUnsafe(`CREATE FUNCTION public.${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${f.org}' AND NEW.action='APPOINTMENT_SERVICE_CONFIGURED' THEN RAISE EXCEPTION 'STUVIN declared appointment catalog audit failure'; END IF; RETURN NEW; END $$`)
    try {
      await owner.$executeRawUnsafe(`CREATE TRIGGER ${fault} BEFORE INSERT ON audit_logs_business FOR EACH ROW EXECUTE FUNCTION public.${fault}()`)
      await expect(catalog.saveService(f.authority, { id: f.profile.id, expectedVersion: f.profile.version, offeringId: f.profile.offeringId,
        offeringExpectedVersion: f.profile.offeringVersion, name: 'STUVIN changed service', durationMinutes: 90, price: '50.01', currency: 'USD', status: 'ACTIVE', addons: [] })).rejects.toThrow()
      expect(await catalog.list(f.authority)).toEqual(before)
      expect(await db.offeringPrice.findMany({ where: { organizationId: f.org }, orderBy: { id: 'asc' } })).toEqual(prices)
      expect(await db.auditLogBusiness.count({ where: { organizationId: f.org } })).toBe(auditCount)
    } finally {
      await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${fault} ON audit_logs_business`)
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public.${fault}()`)
    }
  })

  it('creates a staff requested appointment using the same exact server quote', async () => {
    const f = await fixture(), extra = await addon(f), quote = await quotes.create(f.authority, selection(f, [{ addonId: extra.id, quantity: 2 }]))
    const permissions = await withTenantContext(f.org, tx => getUserPermissions(f.staff, f.org, tx))
    const result = await new AppointmentService(prisma as unknown as TenantPrismaClient).requestAppointment({ ...f.authority, permissions }, {
      offeringId: f.profile.offeringId, instructorProfileId: f.instructor.id, locationId: f.location.id,
      customerId: f.buyer.id, customerProfileId: f.buyer.id, startAt: quote.terms.startAt, durationMinutes: quote.terms.durationMinutes,
      catalogQuoteId: quote.id, catalogQuoteHash: quote.hash,
    })
    expect(result).toMatchObject({ status: 'REQUESTED', durationMinutes: 90, catalogQuoteId: quote.id })
    expect(result.priceAmount?.toFixed(4)).toBe('40.0000')
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'appointment.requested' } })).toBe(1)
  })

  it('returns the existing staff appointment idempotently when the exact command is replayed', async () => {
    const f = await fixture(), quote = await quotes.create(f.authority, selection(f))
    const permissions = await withTenantContext(f.org, tx => getUserPermissions(f.staff, f.org, tx))
    const ctx = { ...f.authority, permissions }, key = randomUUID()
    const input = { offeringId: f.profile.offeringId, instructorProfileId: f.instructor.id, locationId: f.location.id,
      customerId: f.buyer.id, customerProfileId: f.buyer.id, startAt: quote.terms.startAt, durationMinutes: quote.terms.durationMinutes,
      catalogQuoteId: quote.id, catalogQuoteHash: quote.hash, idempotencyKey: key }
    const service = new AppointmentService(prisma as unknown as TenantPrismaClient)
    const first = await service.requestAppointment(ctx, input), replay = await service.requestAppointment(ctx, input)
    expect(replay.id).toBe(first.id)
    expect(await db.appointment.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'appointment.requested' } })).toBe(1)
  })
  it('rejects an archived offering before creating an appointment or requested outbox event', async () => {
    const f = await fixture(), quote = await quotes.create(f.authority, selection(f))
    await catalog.saveService(f.authority, { id: f.profile.id, expectedVersion: f.profile.version, offeringId: f.profile.offeringId,
      offeringExpectedVersion: f.profile.offeringVersion, name: 'STUVIN archived service', durationMinutes: 60, status: 'ARCHIVED', addons: [] })
    const permissions = await withTenantContext(f.org, tx => getUserPermissions(f.staff, f.org, tx))
    await expect(new AppointmentService(prisma as unknown as TenantPrismaClient).requestAppointment({ ...f.authority, permissions }, {
      offeringId: f.profile.offeringId, instructorProfileId: f.instructor.id, locationId: f.location.id, customerId: f.buyer.id,
      customerProfileId: f.buyer.id, startAt: quote.terms.startAt, durationMinutes: 60, catalogQuoteId: quote.id, catalogQuoteHash: quote.hash,
    })).rejects.toThrow('Cannot book appointment for ARCHIVED offering')
    expect(await db.appointment.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org, eventType: 'appointment.requested' } })).toBe(0)
  })

  it('uses the full add-on duration for conflict checks and rejects an overlapping booking', async () => {
    const f = await fixture(), extra = await addon(f), request = selection(f, [{ addonId: extra.id, quantity: 2 }])
    const conflictStart = new Date(Date.parse(request.startAt) + 65 * 60000)
    await db.appointment.create({ data: { organizationId: f.org, offeringId: f.profile.offeringId, customerId: f.buyer.id, customerProfileId: f.buyer.id,
      instructorProfileId: f.instructor.id, locationId: f.location.id, startAt: conflictStart, endAt: new Date(conflictStart.getTime() + 60 * 60000), durationMinutes: 60,
      status: 'CONFIRMED', confirmedAt: new Date(), priceAmount: '25.00', currency: 'USD' } })
    const quote = await quotes.create(f.portal, request)
    expect(quote.available).toBe(false)
    await expect(book(f, quote)).rejects.toThrow()
    expect(await db.appointment.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('keeps close-versus-bind mutually exclusive on the actual quote row lock', async () => {
    const f = await fixture(), quote = await quotes.create(f.portal, selection(f))
    const [binding, closing] = await Promise.allSettled([book(f, quote), quotes.recoverBinding(f.portal, quote.id, quote.hash, null, null, true)])
    expect(closing.status).toBe('fulfilled')
    const row = await db.appointmentCatalogQuote.findUniqueOrThrow({ where: { id: quote.id } })
    expect(Boolean(row.revokedAt)).not.toBe(Boolean(row.boundAppointmentId))
    expect(await db.appointment.count({ where: { organizationId: f.org } })).toBe(binding.status === 'fulfilled' ? 1 : 0)
  })
  it('rejects an appointment whose quote binding evidence was omitted at transaction commit', async () => {
    const f = await fixture(), quote = await quotes.create(f.portal, selection(f))
    await expect(withTenantContext(f.org, async tx => {
      await setAppointmentCatalogActor(tx, f.portal)
      await tx.appointment.create({ data: { organizationId: f.org, catalogQuoteId: quote.id, offeringId: f.profile.offeringId,
        customerId: f.buyer.id, customerProfileId: f.buyer.id, instructorProfileId: f.instructor.id, locationId: f.location.id,
        startAt: new Date(quote.terms.startAt), endAt: new Date(quote.terms.endAt), durationMinutes: quote.terms.durationMinutes,
        priceAmount: quote.terms.amount, currency: quote.terms.currency, status: 'REQUESTED', serviceSnapshot: { catalogQuote: { id: quote.id, hash: quote.hash, terms: quote.terms as unknown as Prisma.InputJsonValue } } } })
    })).rejects.toThrow()
    expect(await db.appointment.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.appointmentCatalogQuote.findUniqueOrThrow({ where: { id: quote.id } })).boundAppointmentId).toBeNull()
  })
  it('protects a bound appointment price and instructor from raw app-role amendments', async () => {
    const f = await fixture(), quote = await quotes.create(f.portal, selection(f)), appointment = await book(f, quote)
    await expect(withTenantContext(f.org, tx => tx.appointment.update({ where: { id: appointment.id }, data: { priceAmount: '1.00' } }))).rejects.toThrow()
    await expect(withTenantContext(f.org, tx => tx.appointment.update({ where: { id: appointment.id }, data: { instructorProfileId: null } }))).rejects.toThrow()
    expect((await db.appointment.findUniqueOrThrow({ where: { id: appointment.id } })).priceAmount?.toFixed(4)).toBe('25.0000')
  })

  it('connects a quoted booking to an exact invoice and actual staff cash with a V3 durable command', async () => {
    const f = await fixture(), extra = await addon(f), quote = await quotes.create(f.portal, selection(f, [{ addonId: extra.id, quantity: 2 }]))
    const appointment = await book(f, quote), ctx = await context(f)
    const checkout = await new PortalCheckoutService().createCheckoutSession(ctx, { sessionType: 'APPOINTMENT', appointmentId: appointment.id, customerProfileId: f.buyer.id, idempotencyKey: randomUUID() })
    const collect = new InvoiceCollectionService(), authorize = (tx: Prisma.TransactionClient) => requirePermission(f.staff, f.org, 'finance.write', tx)
    const cash = await collect.quote(f.org, f.staff, checkout.invoiceId!, authorize)
    const result = await collect.collect(f.org, f.staff, checkout.invoiceId!, { amount: '40.00', currency: 'USD', paymentMethod: 'CASH', confirmed: true, quoteHash: cash.quoteHash, commandKey: randomUUID() }, authorize)
    expect(result.invoice.status).toBe('PAID')
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await db.outboxEvent.findUniqueOrThrow({ where: { idempotencyKey: `appointment-payment:${checkout.invoiceId}` } })).payload).toMatchObject({ kind: 'STUVIN_APPOINTMENT_PAYMENT_V3', catalogQuoteId: quote.id, catalogQuoteHash: quote.hash, amount: '40.0000' })
    // A later catalog edit does not reprice an already paid bound quote.
    await catalog.saveEntity(f.authority, 'categories', { expectedVersion: 0, name: 'STUVIN post-payment category', color: '#ABC123' })
    const otherTypes = await db.outboxEvent.findMany({ where: { organizationId: f.org, eventType: { not: 'appointment.payment_fulfillment' } }, distinct: ['eventType'], select: { eventType: true } })
    const events = await claimOutboxEvents({ db, organizationId: f.org, workerId: `${f.org}_worker`, batchSize: 1, excludedEventTypes: otherTypes.map(row => row.eventType) })
    expect(events).toHaveLength(1)
    const event = events[0]!
    expect(event.idempotencyKey).toBe(`appointment-payment:${checkout.invoiceId}`)
    expect(await processAppointmentPaymentFulfillment(event)).toMatchObject({ outcome: 'CONFIRMED' })
    expect(await processAppointmentPaymentFulfillment(event)).toMatchObject({ outcome: 'ALREADY_CONFIRMED' })
    await markEventProcessed(event.id, db)
    expect((await db.onlineCheckoutSession.findUniqueOrThrow({ where: { id: checkout.id } })).status).toBe('COMPLETED')
    expect(await db.appointment.findUniqueOrThrow({ where: { id: appointment.id } })).toMatchObject({ status: 'CONFIRMED', durationMinutes: 90, version: 2 })
    expect(await db.payment.count({ where: { organizationId: f.org } })).toBe(1)

  })
})
