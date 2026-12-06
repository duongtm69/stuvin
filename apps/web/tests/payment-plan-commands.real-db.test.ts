/** Session/tenant are declared request fixtures. Permissions, roles, plans and commands use actual PostgreSQL. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@stuvin/db'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'

const state = vi.hoisted(() => ({ organizationId: '', actorId: '', authenticated: true }))
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@/lib/tenant', () => ({ requireTenant: async () => ({ organizationId: state.organizationId }) }))
vi.mock('@stuvin/auth', async original => ({ ...(await original<typeof import('@stuvin/auth')>()),
  auth: { api: { getSession: async () => state.authenticated ? { user: { id: state.actorId } } : null } },
}))
import { GET as list, POST as create } from '../app/api/payment-plans/route'
import { GET as options } from '../app/api/payment-plans/options/route'
import { GET as detail } from '../app/api/payment-plans/[id]/route'
import { POST as action } from '../app/api/payment-plans/[id]/[action]/route'
import { GET as funding } from '../app/api/payment-plans/[id]/funding/route'
import { POST as allocate } from '../app/api/payment-plans/[id]/allocate/route'

describe('Payment plan API authority, durable commands and actual persisted results', () => {
  const { it, track, drain } = drainedTest(), prefix = `plan_command_${randomUUID().replaceAll('-', '')}`
  const organizations: string[] = [], users: string[] = []
  let db: PrismaClient, owner: PrismaClient, allowed = false, sequence = 0
  beforeAll(() => track((async () => {
    assertIsolatedDatabase()
    db = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL! }); owner = new PrismaClient()
    expect((await db.$queryRaw<Array<{ ownership: string }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`)[0]?.ownership).toMatch(/^STUVIN isolated /)
    allowed = true
  })()))
  afterAll(async () => {
    await drain()
    try { if (allowed) await owner.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL session_replication_role = replica`
      const where = { organizationId: { in: organizations } }
      // The before-fix gate also runs on schema 128, before this command table exists.
      if ((await tx.$queryRaw<Array<{ exists: boolean }>>`SELECT to_regclass('public.payment_plan_commands') IS NOT NULL AS exists`)[0]?.exists)
        await tx.$executeRaw`DELETE FROM public.payment_plan_commands WHERE "organizationId"=ANY(${organizations}::text[])`
      await tx.tuitionLedgerEntry.deleteMany({ where }); await tx.paymentAllocation.deleteMany({ where })
      await tx.auditLogBusiness.deleteMany({ where }); await tx.outboxEvent.deleteMany({ where })
      await tx.paymentPlanInstallment.deleteMany({ where }); await tx.paymentPlan.deleteMany({ where })
      await tx.bankReceiptReview.deleteMany({ where }); await tx.bankReceipt.deleteMany({ where }); await tx.paymentProviderAccount.deleteMany({ where });
      await tx.paymentAttempt.deleteMany({ where }); await tx.refund.deleteMany({ where }); await tx.paymentTransaction.deleteMany({ where }); await tx.payment.deleteMany({ where }); await tx.invoice.deleteMany({ where })
      await tx.appointmentResource.deleteMany({ where }); await tx.appointment.deleteMany({ where })
      await tx.offering.deleteMany({ where }); await tx.location.deleteMany({ where })
      await tx.customerProfile.deleteMany({ where }); await tx.membership.deleteMany({ where })
      await tx.organization.deleteMany({ where: { id: { in: organizations } } }); await tx.user.deleteMany({ where: { id: { in: users } } })
    }) } finally { await db?.$disconnect(); await owner?.$disconnect() }
  })
  async function fixture() {
    expect(allowed).toBe(true)
    const org = `${prefix}_${sequence++}`, actor = `${org}_admin`, outsider = `${org}_outsider`
    organizations.push(org); users.push(actor, outsider)
    await db.$transaction(async tx => {
      await tx.organization.create({ data: { id: org,slug: org,name: 'STUVIN payment plan command fixture',planTier: 'SCALE' } })
      await tx.user.createMany({ data: [actor,outsider].map(id => ({ id,email: `${id}@example.invalid`,name: 'STUVIN payment plan operator' })) })
      await tx.membership.create({ data: { organizationId: org,userId: actor,role: 'ADMIN' } })
      await tx.customerProfile.create({ data: { id: org,organizationId: org,fullName: 'STUVIN payment plan customer' } })
      await tx.invoice.create({ data: { id: org,organizationId: org,customerProfileId: org,sourceType: 'MANUAL',sourceId: org,sourceKey: org,
        pricingSourceType: 'MANUAL',pricingSourceId: org,amount: '100.02',currency: 'USD',description: 'STUVIN declared installment obligation',paymentCode: org } })
    })
    Object.assign(state,{ organizationId: org,actorId: actor,authenticated: true })
    return { org,actor,outsider }
  }
  function request(body: unknown, origin = 'http://localhost') {
    return new NextRequest('http://localhost/api/payment-plans',{ method: 'POST',headers: { origin,'content-type': 'application/json','idempotency-key': body && typeof body === 'object' && 'commandKey' in body ? String(body.commandKey) : '' },body: JSON.stringify(body) })
  }
  it('requires finance.write rather than merely loading an empty permissions list', async () => {
    const f = await fixture(); state.actorId = f.outsider
    expect((await create(request({ invoiceId: f.org,numberOfInstallments: 2,commandKey: randomUUID() }))).status).toBe(403)
    expect(await db.paymentPlan.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('requires finance.read before returning financial schedules or customer data', async () => {
    const f = await fixture(); state.actorId = f.outsider
    expect((await list(new NextRequest('http://localhost/api/payment-plans'))).status).toBe(403)
  })
  async function input(org: string) {
    const response = await options(new NextRequest('http://localhost/api/payment-plans/options'))
    expect(response.status).toBe(200)
    const value = await response.json()
    const row = value.data.find((item: { id: string }) => item.id === org)
    expect(row).toMatchObject({ amount: '100.0200',currency: 'USD' })
    return { invoiceId: org,numberOfInstallments: 2,quoteHash: row.quoteHash,commandKey: randomUUID(),confirmed: true }
  }
  it('records an exact create result with one immutable command, audit and outbox in the same transaction', async () => {
    const f = await fixture(), body = await input(f.org), response = await create(request(body))
    expect(response.status).toBe(201); expect(response.headers.get('cache-control')).toBe('private, no-store')
    const result = (await response.json()).data
    expect(result).toMatchObject({ invoiceId: f.org,operation: 'CREATE',status: 'DRAFT',version: 1,replayed: false })
    expect(await db.paymentPlanCommand.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org,action: 'PAYMENT_PLAN_CREATE_COMMITTED' } })).toBe(1)
    expect(await db.outboxEvent.count({ where: { organizationId: f.org } })).toBe(2)
    expect((await db.paymentPlanInstallment.findMany({ where: { organizationId: f.org } })).map(row => row.amount.toString())).toEqual(['50.01','50.01'])
    expect(JSON.stringify(result)).not.toContain('quoteHash'); expect(JSON.stringify(result)).not.toContain('intentHash')
  })
  it('replays the original create after activation and refuses changed command reuse', async () => {
    const f = await fixture(), body = await input(f.org), first = await create(request(body))
    expect(first.status).toBe(201); const original = (await first.json()).data
    const activated = await action(request({ commandKey: randomUUID(),confirmed: true,version: 1 }),{ params: Promise.resolve({ id: original.id,action: 'activate' }) })
    expect(activated.status).toBe(200); expect((await activated.json()).data).toMatchObject({ status: 'ACTIVE',version: 2 })
    const replay = await create(request(body)); expect(replay.status).toBe(200)
    expect((await replay.json()).data).toEqual({ ...original,replayed: true })
    expect((await create(request({ ...body,numberOfInstallments: 3 }))).status).toBe(409)
    expect(await db.paymentPlan.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.paymentPlanCommand.count({ where: { organizationId: f.org } })).toBe(2)
  })
  it('keeps 24 identical retries on one durable plan and one command result', async () => {
    const f = await fixture(), body = await input(f.org)
    const responses = await Promise.all(Array.from({ length: 24 },() => create(request(body))))
    expect(responses.filter(row => row.status === 201)).toHaveLength(1)
    expect(responses.filter(row => row.status === 200)).toHaveLength(23)
    const rows = await Promise.all(responses.map(row => row.json()))
    expect(new Set(rows.map(row => row.data.commandId)).size).toBe(1)
    expect(await db.paymentPlanCommand.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org } })).toBe(1)
  },30000)
  it('keeps another tenant from reading a plan or replaying its financial result', async () => {
    const f = await fixture(), body = await input(f.org), made = await create(request(body))
    const id = (await made.json()).data.id
    await fixture()
    expect((await detail(new NextRequest('http://localhost/api/payment-plans/'+id),{ params: Promise.resolve({ id }) })).status).toBe(404)
    expect((await create(request(body))).status).toBe(404)
  })
  it('rejects stale invoice quotes, cross-origin writes, oversized bodies and unknown input fields', async () => {
    const f = await fixture(), body = await input(f.org)
    expect((await create(request(body,'https://foreign.example.invalid'))).status).toBe(403)
    expect((await create(request({ ...body,titlePrefix: 'x'.repeat(9000) }))).status).toBe(413)
    expect((await create(request({ ...body,provider: 'SEPAY' }))).status).toBe(400)
    await db.invoice.update({ where: { id: f.org },data: { description: 'STUVIN amended obligation' } })
    expect((await create(request(body))).status).toBe(409)
    expect(await db.paymentPlan.count({ where: { organizationId: f.org } })).toBe(0)
  })

  async function activePlan() {
    const f = await fixture(), made = await create(request(await input(f.org)))
    expect(made.status).toBe(201)
    const plan = (await made.json()).data
    expect((await action(request({ commandKey: randomUUID(),confirmed: true,version: 1 }),{ params: Promise.resolve({ id: plan.id,action: 'activate' }) })).status).toBe(200)
    return { ...f,id: plan.id }
  }
  async function receipt(org: string, amount: string, invoiceId = org) {
    return db.payment.create({ data: { organizationId: org,invoiceId,amount,provider: 'MANUAL',externalTransactionId: randomUUID(),receivedAt: new Date(),metadata: { currency: 'USD' } } })
  }
  it('rechecks membership after early authorization and before committing the streamed command', async () => {
    const f = await fixture(), body = await input(f.org)
    const stream = new ReadableStream<Uint8Array>({ async pull(controller) {
      await db.membership.deleteMany({ where: { organizationId: f.org,userId: f.actor } })
      controller.enqueue(new TextEncoder().encode(JSON.stringify(body))); controller.close()
    } },{ highWaterMark: 0 })
    const req = new NextRequest(new Request('http://localhost/api/payment-plans',{
      method: 'POST',headers: { origin: 'http://localhost','content-type': 'application/json','idempotency-key': body.commandKey },body: stream,duplex: 'half',
    } as RequestInit))
    expect((await create(req)).status).toBe(403)
    expect(await db.paymentPlan.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await db.paymentPlanCommand.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('does not replay sensitive command results to a disabled actor', async () => {
    const f = await fixture(), body = await input(f.org)
    expect((await create(request(body))).status).toBe(201)
    await db.user.update({ where: { id: f.actor },data: { disabledAt: new Date() } })
    expect((await create(request(body))).status).toBe(403)
    expect(await db.paymentPlanCommand.count({ where: { organizationId: f.org } })).toBe(1)
  })
  it('allocates partial and final Decimal amounts exactly once, with stale cancellation rejected', async () => {
    const f = await activePlan(), payment = await receipt(f.org,'100.02')
    const params = { params: Promise.resolve({ id: f.id }) }
    const quote = await funding(new NextRequest('http://localhost/api/payment-plans/'+f.id+'/funding'),params)
    expect(quote.status).toBe(200)
    expect(await quote.json()).toMatchObject({ version: 2,currency: 'USD',maximumAmount: '100.0200',data: [{ id: payment.id,availableAmount: '100.0200' }] })
    const first = { commandKey: randomUUID(),confirmed: true,version: 2,paymentId: payment.id,amount: '25.01',currency: 'USD' }
    const partial = await allocate(request(first),params)
    expect(partial.status).toBe(200)
    const result = (await partial.json()).data
    expect(result).toMatchObject({ operation: 'ALLOCATE',status: 'ACTIVE',version: 3,allocatedAmount: '25.0100' })
    expect((await allocate(request(first),params)).status).toBe(200)
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await action(request({ commandKey: randomUUID(),confirmed: true,version: 2 }),{ params: Promise.resolve({ id: f.id,action: 'cancel' }) })).status).toBe(409)
    const final = await allocate(request({ ...first,commandKey: randomUUID(),version: 3,amount: '75.01' }),params)
    expect(final.status).toBe(200)
    expect((await final.json()).data).toMatchObject({ status: 'COMPLETED',version: 4,allocatedAmount: '75.0100' })
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f.org } })).status).toBe('PAID')
    expect((await db.paymentAllocation.aggregate({ where: { organizationId: f.org },_sum: { amount: true } }))._sum.amount?.toString()).toBe('100.02')
    expect(await db.tuitionLedgerEntry.count({ where: { organizationId: f.org } })).toBe(3)
    const replay = await allocate(request(first),params)
    expect((await replay.json()).data).toEqual({ ...result,replayed: true })
  })
  for (const identity of ['explicit', 'offering', 'customer', 'pricing-source', 'deleted'] as const)
    it(`keeps completed installment appointment authority scoped to ${identity} identity`, async () => {
      const f = await activePlan(), payment = await receipt(f.org, '100.02')
      const location = await db.location.create({ data: { organizationId: f.org, name: 'STUVIN installment identity location' } })
      const offering = await db.offering.create({ data: { organizationId: f.org, name: 'STUVIN installment identity service', type: 'SERVICE' } })
      const appointment = await db.appointment.create({ data: { organizationId: f.org, customerProfileId: f.org, customerId: f.org,
        locationId: location.id, offeringId: offering.id, startAt: new Date('2027-01-01T03:00:00Z'), endAt: new Date('2027-01-01T04:00:00Z'), durationMinutes: 60 } })
      // Legacy persisted commercial fixture. The command still uses real role/permission/ledger authority below.
      await db.invoice.update({ where: { id: f.org }, data: { sourceType: 'PACKAGE', sourceId: appointment.id,
        pricingSourceType: identity === 'offering' ? 'OFFERING' : 'APPOINTMENT', pricingSourceId: identity === 'pricing-source' ? randomUUID() : appointment.id } })
      if (identity === 'customer') {
        const other = await db.customerProfile.create({ data: { organizationId: f.org, fullName: 'STUVIN other installment booking owner' } })
        await db.appointment.update({ where: { id: appointment.id }, data: { customerProfileId: other.id, customerId: other.id } })
      }
      if (identity === 'deleted') await db.appointment.update({ where: { id: appointment.id }, data: { deletedAt: new Date() } })
      const response = await allocate(request({ commandKey: randomUUID(), confirmed: true, version: 2, paymentId: payment.id, amount: '100.02', currency: 'USD' }),
        { params: Promise.resolve({ id: f.id }) })
      expect(response.status, JSON.stringify(await response.clone().json())).toBe(200)
      expect((await response.json()).data.status).toBe('COMPLETED')
      expect((await db.appointment.findUniqueOrThrow({ where: { id: appointment.id } })).status).toBe('REQUESTED')
      expect(await db.outboxEvent.count({ where: { organizationId: f.org, idempotencyKey: 'appointment-payment:' + f.org } })).toBe(identity === 'offering' ? 0 : 1)
      expect((await db.invoice.findUniqueOrThrow({ where: { id: f.org } })).status).toBe('PAID')
      expect((await db.paymentAllocation.aggregate({ where: { organizationId: f.org }, _sum: { amount: true } }))._sum.amount?.toString()).toBe('100.02')
    })
  it('rejects currency, precision and another invoice payment without moving money', async () => {
    const f = await activePlan(), payment = await receipt(f.org,'100.02')
    const params = { params: Promise.resolve({ id: f.id }) }
    const body = { commandKey: randomUUID(),confirmed: true,version: 2,paymentId: payment.id,amount: '20',currency: 'USD' }
    expect((await allocate(request({ ...body,currency: 'VND' }),params)).status).toBe(409)
    expect((await allocate(request({ ...body,amount: '20.001' }),params)).status).toBe(400)
    const other = await fixture(), otherPayment = await receipt(other.org,'100.02')
    Object.assign(state,{ organizationId: f.org,actorId: f.actor })
    expect((await allocate(request({ ...body,paymentId: otherPayment.id }),params)).status).toBe(404)
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await db.paymentPlan.findUniqueOrThrow({ where: { id: f.id } })).version).toBe(2)
  })
  it('refuses allocation when stored payment currency evidence conflicts with the invoice', async () => {
    const f = await activePlan(), payment = await receipt(f.org,'100.02')
    await db.payment.update({ where: { id: payment.id },data: { metadata: { currency: 'EUR' } } })
    const params = { params: Promise.resolve({ id: f.id }) }
    expect((await funding(new NextRequest('http://localhost/api/payment-plans/'+f.id+'/funding'),params)).status).toBe(409)
    expect((await allocate(request({ commandKey: randomUUID(),confirmed: true,version: 2,paymentId: payment.id,amount: '20',currency: 'USD' }),params)).status).toBe(409)
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('rolls back plan, installments, command and business outbox when the audit insert fails, then retries the same key', async () => {
    const f = await fixture(), body = await input(f.org), fault = 'plan_cmd_fault_'+randomUUID().replaceAll('-','')
    expect(f.org).toMatch(/^plan_command_[a-f0-9]+_\d+$/)
    try {
      await owner.$executeRawUnsafe(`CREATE FUNCTION public.${fault}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${f.org}' THEN RAISE EXCEPTION 'STUVIN owned audit failure'; END IF; RETURN NEW; END $$`)
      await owner.$executeRawUnsafe(`CREATE TRIGGER ${fault} BEFORE INSERT ON audit_logs_business FOR EACH ROW EXECUTE FUNCTION public.${fault}()`)
      expect((await create(request(body))).status).toBe(500)
      expect(await db.paymentPlan.count({ where: { organizationId: f.org } })).toBe(0)
      expect(await db.paymentPlanInstallment.count({ where: { organizationId: f.org } })).toBe(0)
      expect(await db.paymentPlanCommand.count({ where: { organizationId: f.org } })).toBe(0)
      expect(await db.outboxEvent.count({ where: { organizationId: f.org } })).toBe(0)
    } finally {
      await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${fault} ON audit_logs_business`)
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public.${fault}()`)
    }
    expect((await create(request(body))).status).toBe(201)
    const record = await db.paymentPlanCommand.findFirstOrThrow({ where: { organizationId: f.org } })
    expect(record.result).toMatchObject({ intent: { invoiceId: f.org },invoiceEvidence: { amount: '100.02',currency: 'USD' } })
  })

  it('serializes 24 allocation retries into one journal result and one money movement', async () => {
    const f = await activePlan(), payment = await receipt(f.org,'25.01')
    const body = { commandKey: randomUUID(),confirmed: true,version: 2,paymentId: payment.id,amount: '25.01',currency: 'USD' }
    const responses = await Promise.all(Array.from({ length: 24 },() => allocate(request(body),{ params: Promise.resolve({ id: f.id }) })))
    expect(responses.every(row => row.status === 200)).toBe(true)
    const results = await Promise.all(responses.map(async row => (await row.json()).data))
    expect(results.filter(row => !row.replayed)).toHaveLength(1)
    expect(new Set(results.map(row => row.commandId)).size).toBe(1)
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await db.paymentPlan.findUniqueOrThrow({ where: { id: f.id } })).version).toBe(3)
  },30000)
  it('cancels the schedule without deleting the invoice debt or accepting stale activation', async () => {
    const f = await activePlan(), body = { commandKey: randomUUID(),confirmed: true,version: 2,reason: 'STUVIN schedule cancellation fixture' }
    const params = { params: Promise.resolve({ id: f.id,action: 'cancel' }) }
    const response = await action(request(body),params)
    expect(response.status).toBe(200); expect((await response.json()).data).toMatchObject({ status: 'CANCELLED',version: 3 })
    expect((await action(request(body),params)).status).toBe(200)
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f.org } }))).toMatchObject({ status: 'PENDING',amount: expect.anything() })
    expect((await db.invoice.findUniqueOrThrow({ where: { id: f.org } })).amount.toString()).toBe('100.02')
    expect((await action(request({ ...body,commandKey: randomUUID() }),{ params: Promise.resolve({ id: f.id,action: 'activate' }) })).status).toBe(409)
  })
  it('keeps durable results append only for app and read only for platform roles', async () => {
    const f = await fixture(), made = await create(request(await input(f.org)))
    expect(made.status).toBe(201)
    const id = (await made.json()).data.commandId
    const app = new PrismaClient({ datasourceUrl: process.env.APP_DATABASE_URL! })
    try {
      const grants = await db.$queryRaw<Array<{ role: string; readable: boolean; insertable: boolean; mutable: boolean }>>`SELECT role,
        has_table_privilege(role,'public.payment_plan_commands','SELECT') readable,
        has_table_privilege(role,'public.payment_plan_commands','INSERT') insertable,
        has_table_privilege(role,'public.payment_plan_commands','UPDATE,DELETE,TRUNCATE') mutable
        FROM unnest(ARRAY['stuvin_app','stuvin_platform_admin']) role ORDER BY role`
      expect(grants).toEqual([{ role: 'stuvin_app',readable: true,insertable: true,mutable: false },{ role: 'stuvin_platform_admin',readable: true,insertable: false,mutable: false }])
      await expect(app.$transaction(async tx => {
        await tx.$executeRaw`SELECT set_config('app.current_organization_id',${f.org},true)`
        await tx.paymentPlanCommand.update({ where: { id },data: { status: 'CANCELLED' } })
      })).rejects.toThrow()
      await expect(app.$transaction(async tx => {
        await tx.$executeRaw`SELECT set_config('app.current_organization_id',${f.org},true)`
        await tx.paymentPlanCommand.delete({ where: { id } })
      })).rejects.toThrow()
      expect((await db.paymentPlanCommand.findUniqueOrThrow({ where: { id } })).status).toBe('DRAFT')
    } finally { await app.$disconnect() }
  })

  it('blocks active provider attempts and requested refunds before applying a recorded receipt', async () => {
    const f = await activePlan(), payment = await receipt(f.org,'100.02')
    const params = { params: Promise.resolve({ id: f.id }) }
    const body = { commandKey: randomUUID(),confirmed: true,version: 2,paymentId: payment.id,amount: '20',currency: 'USD' }
    const attempt = await db.paymentAttempt.create({ data: { organizationId: f.org,invoiceId: f.org,provider: 'STRIPE',amount: '100.02',currency: 'USD',status: 'PENDING',idempotencyKey: randomUUID() } })
    expect((await allocate(request(body),params)).status).toBe(409)
    await db.paymentAttempt.update({ where: { id: attempt.id },data: { status: 'FAILED' } })
    await db.refund.create({ data: { organizationId: f.org,paymentId: payment.id,amount: '1',currency: 'USD',provider: 'MANUAL',status: 'REQUESTED',idempotencyKey: randomUUID() } })
    expect((await funding(new NextRequest('http://localhost/api/payment-plans/'+f.id+'/funding'),params)).status).toBe(409)
    expect((await allocate(request(body),params)).status).toBe(409)
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('does not allocate money from an unresolved bank conflict even when raw amount matches Payment', async () => {
    const f = await activePlan(), payment = await receipt(f.org,'100000')
    await db.invoice.update({ where: { id: f.org },data: { amount: '100000',currency: 'VND' } })
    await db.paymentPlan.update({ where: { id: f.id },data: { totalAmount: '100000' } })
    await db.paymentPlanInstallment.updateMany({ where: { organizationId: f.org },data: { amount: '50000',remainingAmount: '50000' } })
    await db.payment.update({ where: { id: payment.id },data: { provider: 'SEPAY',metadata: { currency: 'VND' } } })
    // Declared stored bank fixtures exercise reconciliation; no external delivery/authentication is claimed.
    const account = await db.paymentProviderAccount.create({ data: { organizationId: f.org,provider: 'SEPAY',bankCode: 'MB',bankAccount: randomUUID(),encryptedSecret: 'STUVIN declared fixture',isActive: true } })
    await db.paymentTransaction.create({ data: { organizationId: f.org,invoiceId: f.org,paymentCode: f.org,provider: 'SEPAY',externalTransactionId: payment.externalTransactionId,amount: payment.amount,currency: 'VND',outcome: 'EXACT',receivedAt: payment.receivedAt } })
    const params = { params: Promise.resolve({ id: f.id }) }
    expect((await funding(new NextRequest('http://localhost/api/payment-plans/'+f.id+'/funding'),params)).status).toBe(200)
    await db.bankReceiptReview.create({ data: { organizationId: f.org,providerAccountId: account.id,accountVersion: account.updatedAt,
      externalTransactionId: payment.externalTransactionId,amount: payment.amount,currency: 'VND',receivedAt: payment.receivedAt,bodyHash: 'a'.repeat(64),proofHash: 'b'.repeat(64),reason: 'DELIVERY_CONFLICT',details: { code: 'STUVIN_DECLARED_CONFLICT_FIXTURE' } } })
    expect((await funding(new NextRequest('http://localhost/api/payment-plans/'+f.id+'/funding'),params)).status).toBe(409)
    expect((await allocate(request({ commandKey: randomUUID(),confirmed: true,version: 2,paymentId: payment.id,amount: '20',currency: 'VND' }),params)).status).toBe(409)
    expect(await db.paymentAllocation.count({ where: { organizationId: f.org } })).toBe(0)
  })

})
