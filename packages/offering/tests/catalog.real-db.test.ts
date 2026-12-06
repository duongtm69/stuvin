/** Declared isolated fixtures; current app-role permissions, Decimal, transactions and all mutations are real. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient, platformPrisma, createTenantDb } from '@stuvin/db'
import { OfferingCatalogService } from '../src/catalog'
import { OfferingService } from '../src/service'
import type { TenantContext } from '../src/types'

const database = 'stuvin_web_gate_bank_application_upgrade_20261026_10'
const ownership = 'STUVIN isolated bank application upgrade 2026-10-26; cloned only from owned plan_command_bootstrap_20261026_07'
const prefix = 'catalog_native_' + randomUUID().replaceAll('-', '')
const orgs: string[] = [], users: string[] = [], pending = new Set<Promise<unknown>>()
const track = async <T>(value: Promise<T>) => { pending.add(value); try { return await value } finally { pending.delete(value) } }
const drain = async () => { while (pending.size) await Promise.allSettled([...pending]) }
let owner: PrismaClient, allowed = false, sequence = 0
const service = new OfferingCatalogService()
describe('STUVIN catalog saves are exact and atomic on PostgreSQL', () => {
  beforeAll(async () => {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    if (process.env.TEST_USE_APP_ROLE !== 'true' || !urls.every((url, i) => url.username === ['stuvin', 'stuvin_app', 'stuvin_platform_admin'][i]
      && ['localhost', '127.0.0.1'].includes(url.hostname) && url.port === '5434' && url.pathname === '/' + database)) throw new Error('STUVIN catalog requires its exact owned clone and three explicit PostgreSQL roles')
    owner = new PrismaClient({ datasourceUrl: urls[0]!.toString() })
    expect(await owner.$queryRaw`SELECT current_database() database,shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`).toEqual([{ database, ownership }])
    allowed = true
  })
  afterAll(async () => {
    await drain()
    try { if (allowed) await owner.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL session_replication_role=replica`
      const where = { organizationId: { in: orgs } }
      await tx.auditLogBusiness.deleteMany({ where }); await tx.offeringLocationAvailability.deleteMany({ where }); await tx.offeringPrice.deleteMany({ where }); await tx.offering.deleteMany({ where }); await tx.usageCounter.deleteMany({ where }); await tx.location.deleteMany({ where }); await tx.membership.deleteMany({ where }); await tx.session.deleteMany({ where: { userId: { in: users } } }); await tx.platformSubscription.deleteMany({ where }); await tx.organization.deleteMany({ where: { id: { in: orgs } } }); await tx.user.deleteMany({ where: { id: { in: users } } })
    }, { timeout: 20000 }) } finally { await owner?.$disconnect() }
  })
  async function fixture(plan: 'SCALE' | 'FREE' = 'SCALE') {
    const org = prefix + '_' + sequence++, user = org + '_actor'; orgs.push(org); users.push(user)
    const sessionId = user + '_session'
    await owner.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN catalog declared fixture', planTier: plan, currency: 'USD' } })
      await tx.user.create({ data: { id: user, email: user + '@example.invalid', name: 'STUVIN catalog operator' } })
      await tx.membership.create({ data: { organizationId: org, userId: user, role: 'ADMIN' } })
      await tx.session.create({ data: { id: sessionId, userId: user, token: randomUUID(), expiresAt: new Date(Date.now() + 3600000) } })
    })
    const ctx: TenantContext = { organizationId: org, userId: user, role: 'ADMIN', permissions: ['*'], sessionId }
    return { org, user, ctx, read: new OfferingService(createTenantDb(org)) }
  }
  const pack = (name: string, price = '999999999999999.99') => ({ name, type: 'CREDIT_PACK', entitlementType: 'CREDIT_BASED', creditsPerPeriod: 37, intervalUnit: 'DAY', intervalCount: 23, price, currency: 'USD', status: 'ACTIVE' })
  it('creates one active configured pack with its exact large price and audit', () => track((async () => {
    const f = await fixture(), row = await service.create(f.ctx, pack('STUVIN exact catalog'))
    expect(row).toMatchObject({ status: 'ACTIVE', version: 1, creditsPerPeriod: 37, intervalCount: 23 })
    expect(row!.prices).toHaveLength(1); expect(row!.prices[0]!.amount.toFixed(4)).toBe('999999999999999.9900')
    expect(await platformPrisma.auditLogBusiness.count({ where: { organizationId: f.org, entityId: row!.id } })).toBe(1)
  })()))
  it('rejects invalid precision, overflow, null and ambiguous money without partial catalog rows', () => track((async () => {
    const f = await fixture()
    for (const change of [{ price: '1.01', currency: 'VND' }, { price: '1.001' }, { price: '1.0001', currency: 'BHD' }, { price: '1000000000000000' }, { price: null }, { price: '1', amount: '2' }]) await expect(service.create(f.ctx, { ...pack('STUVIN invalid catalog'), ...change })).rejects.toBeInstanceOf(Error)
    expect(await platformPrisma.offering.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await platformPrisma.auditLogBusiness.count({ where: { organizationId: f.org } })).toBe(0)
  })()))
  it('updates metadata and price together, preserves historical price and advances version once', () => track((async () => {
    const f = await fixture(), before = await service.create(f.ctx, pack('STUVIN before', '100.02'))
    const after = await service.update(f.ctx, before!.id, { expectedVersion: before!.version, name: 'STUVIN after', price: '123.456', currency: 'BHD', creditsPerPeriod: 45 })
    expect(after).toMatchObject({ name: 'STUVIN after', version: 2, creditsPerPeriod: 45 })
    expect(after!.prices.filter(p => p.status === 'ACTIVE')).toHaveLength(1)
    expect(after!.prices.find(p => p.status === 'ACTIVE')!.amount.toFixed(4)).toBe('123.4560')
    const old = after!.prices.find(p => p.id === before!.prices[0]!.id)!
    expect(old.amount.toFixed(4)).toBe('100.0200'); expect(old.status).toBe('ARCHIVED'); expect(old.effectiveTo).not.toBeNull()
    await expect(service.update(f.ctx, before!.id, { expectedVersion: 1, name: 'STUVIN stale', price: '1' })).rejects.toMatchObject({ code: 'CONCURRENCY_CONFLICT' })
    expect(await f.read.getOfferingById(f.ctx, before!.id)).toEqual(after)
  })()))
  it('rolls back a create and an update when the atomic audit write fails', () => track((async () => {
    const f = await fixture(), before = await service.create(f.ctx, pack('STUVIN rollback before', '100.02'))
    const fault = 'catalog_fault_' + randomUUID().replaceAll('-', '')
    await owner.$executeRawUnsafe(`CREATE FUNCTION public.${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${f.org}' THEN RAISE EXCEPTION 'STUVIN declared catalog audit failure'; END IF; RETURN NEW; END $$`)
    try {
      await owner.$executeRawUnsafe(`CREATE TRIGGER ${fault} BEFORE INSERT ON audit_logs_business FOR EACH ROW EXECUTE FUNCTION public.${fault}()`)
      await expect(service.create(f.ctx, pack('STUVIN rollback create', '22.22'))).rejects.toBeInstanceOf(Error)
      await expect(service.update(f.ctx, before!.id, { expectedVersion: 1, name: 'STUVIN rollback update', price: '33.33' })).rejects.toBeInstanceOf(Error)
      await expect(service.replacePrice(f.ctx, before!.id, { expectedVersion: 1, amount: '44.44', currency: 'USD' })).rejects.toBeInstanceOf(Error)
      expect(await f.read.getOfferingById(f.ctx, before!.id)).toEqual(before)
      expect(await platformPrisma.offering.count({ where: { organizationId: f.org } })).toBe(1)
    } finally { await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${fault} ON audit_logs_business`); await owner.$executeRawUnsafe(`DROP FUNCTION public.${fault}()`) }
  })()))
  it('allows exactly one concurrent update with the same expected version', () => track((async () => {
    const f = await fixture(), before = await service.create(f.ctx, pack('STUVIN race', '100.02'))
    const results = await Promise.allSettled(['200.01', '300.02'].map(price => service.update(f.ctx, before!.id, { expectedVersion: 1, price })))
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter(r => r.status === 'rejected')).toHaveLength(1)
    const after = await f.read.getOfferingById(f.ctx, before!.id)
    expect(after!.version).toBe(2); expect(after!.prices.filter(p => p.status === 'ACTIVE')).toHaveLength(1)
    expect(await platformPrisma.auditLogBusiness.count({ where: { organizationId: f.org } })).toBe(2)
  })()))
  it('denies cross-tenant writes and current actors without pricing authority', () => track((async () => {
    const f = await fixture(), other = await fixture(), row = await service.create(f.ctx, pack('STUVIN authority', '100.02'))
    await expect(service.update(other.ctx, row!.id, { expectedVersion: 1, price: '2' })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await owner.organization.update({ where: { id: f.org }, data: { settings: { customRoles: [{ id: 'catalog-editor', permissions: ['offering.manage', 'offering.read'] }], customRoleAssignments: { [f.user]: 'catalog-editor' } } } })
    await expect(service.update(f.ctx, row!.id, { expectedVersion: 1, name: 'STUVIN forbidden price', price: '2' })).rejects.toMatchObject({ name: 'ForbiddenError' })
    expect(await platformPrisma.offeringPrice.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await platformPrisma.offering.findUniqueOrThrow({ where: { id: row!.id } })).name).toBe(row!.name)
  })()))
  it('checks membership quota inside the serialized transaction against actual catalog count', () => track((async () => {
    const f = await fixture('FREE')
    await service.create(f.ctx, { name: 'STUVIN quota first', type: 'MEMBERSHIP', status: 'DRAFT' })
    const results = await Promise.allSettled(['second', 'third'].map(name => service.create(f.ctx, { name: 'STUVIN quota ' + name, type: 'MEMBERSHIP', status: 'DRAFT' })))
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter(r => r.status === 'rejected')).toHaveLength(1)
    expect(await platformPrisma.offering.count({ where: { organizationId: f.org, type: 'MEMBERSHIP' } })).toBe(2)
    expect((await platformPrisma.usageCounter.findUniqueOrThrow({ where: { organizationId_resourceKey: { organizationId: f.org, resourceKey: 'membership_types' } } })).used).toBe(2)
  })()))
  it('denies a disabled current actor and foreign location ownership', () => track((async () => {
    const f = await fixture(), other = await fixture(), location = await owner.location.create({ data: { organizationId: other.org, name: 'STUVIN other studio location' } })
    await expect(service.create(f.ctx, { ...pack('STUVIN foreign location', '100.02'), isAllLocations: false, locationIds: [location.id] })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
    await owner.user.update({ where: { id: f.user }, data: { disabledAt: new Date() } })
    await expect(service.create(f.ctx, pack('STUVIN disabled actor', '100.02'))).rejects.toMatchObject({ name: 'ForbiddenError' })
    expect(await platformPrisma.offering.count({ where: { organizationId: f.org } })).toBe(0)
  })()))
  it('duplicates a current exact price and configuration into a draft with current permissions', () => track((async () => {
    const f = await fixture(), row = await service.create(f.ctx, pack('STUVIN source copy'))
    const copy = await service.duplicate(f.ctx, row!.id, { expectedVersion: row!.version })
    expect(copy).toMatchObject({ name: 'STUVIN source copy (Copy)', status: 'DRAFT', creditsPerPeriod: 37, intervalCount: 23 })
    expect(copy!.prices[0]!.amount.toFixed(4)).toBe('999999999999999.9900')
    await service.update(f.ctx, row!.id, { expectedVersion: 1, name: 'STUVIN changed source' })
    await expect(service.duplicate(f.ctx, row!.id, { expectedVersion: 1 })).rejects.toMatchObject({ code: 'CONCURRENCY_CONFLICT' })
  })()))
  it('keeps today payable when a future price is scheduled and rejects an immediate destructive edit', () => track((async () => {
    const f = await fixture(), row = await service.create(f.ctx, pack('STUVIN scheduled', '100.02'))
    const start = new Date(Date.now() + 3600000)
    await f.read.updatePrice(f.ctx, row!.id, { expectedVersion: row!.version, amount: '200.03', currency: 'USD', effectiveFrom: start.toISOString() })
    const current = await f.read.getOfferingById(f.ctx, row!.id)
    const now = new Date(), payable = current!.prices.filter(p => p.status === 'ACTIVE' && p.effectiveFrom <= now && (!p.effectiveTo || p.effectiveTo > now))
    expect(payable).toHaveLength(1); expect(payable[0]!.amount.toFixed(4)).toBe('100.0200')
    await expect(service.update(f.ctx, row!.id, { expectedVersion: current!.version, name: 'STUVIN must roll back', price: '50.01' })).rejects.toMatchObject({ code: 'CONCURRENCY_CONFLICT' })
    expect(await f.read.getOfferingById(f.ctx, row!.id)).toEqual(current)
    const archived = await service.update(f.ctx, row!.id, { expectedVersion: current!.version, status: 'ARCHIVED' })
    expect(archived!.prices.every(p => p.status === 'ARCHIVED' && p.effectiveTo && p.effectiveTo >= p.effectiveFrom)).toBe(true)
    await expect(service.update(f.ctx, row!.id, { expectedVersion: archived!.version, status: 'ACTIVE', price: '1' })).rejects.toMatchObject({ code: 'VALIDATION_ERROR' })
  })()))
  it('requires a live actor-bound session rather than trusting a supplied permission array', () => track((async () => {
    const f = await fixture()
    await owner.session.update({ where: { id: f.ctx.sessionId! }, data: { expiresAt: new Date(Date.now() - 1000) } })
    await expect(service.create(f.ctx, pack('STUVIN expired', '100.02'))).rejects.toMatchObject({ statusCode: 401 })
    expect(await platformPrisma.offering.count({ where: { organizationId: f.org } })).toBe(0)
  })()))
})
