/** Real PostgreSQL/RLS and worker processing. Stripe responses are declared transport fixtures, not provider delivery certification. */
import { randomUUID } from 'node:crypto'
import type Stripe from 'stripe'
import { afterAll, beforeAll, describe, expect, vi } from 'vitest'
import { PrismaClient, prisma, withTenantContext } from '@stuvin/db'
import { MemberProviderWebhookService } from '../src/subscription/member-provider-webhook.service.ts'
import { readRecordedCashReport } from '../src/recorded-cash-report.ts'
import { readMemberInvoiceCashBalance } from '../src/member-invoice-cash.ts'
import { RefundService } from '../src/refund.service.ts'
import { Money } from '../src/money.ts'
import { processTuitionRefundReturnCompensation } from '../src/tuition-refund-return-compensation.ts'
import { isolatedMemberDatabase, memberTestSchemaClient } from './helpers/isolated-member-db.ts'
import { drainedTest } from './helpers/drained-test.ts'

describe('Verified member refund returns preserve the original receipt', () => {
  const { it, track, drain } = drainedTest(), prefix = `refund_return_${randomUUID().replaceAll('-', '')}`
  const organizations: string[] = []
  let admin: PrismaClient, owner: PrismaClient, allowed = false, sequence = 0
  beforeAll(() => track((async () => {
    expect(isolatedMemberDatabase).toBe(true)
    admin = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL! }); owner = memberTestSchemaClient()
    const [database] = await admin.$queryRaw<Array<{ ownership: string | null }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`
    expect(database?.ownership).toMatch(/^STUVIN isolated /); allowed = true
  })()))
  afterAll(async () => {
    await drain(); if (!admin) return
    try {
      if (allowed) {
        // Only fixture namespace on an explicitly owned clone can use the forensic schema role.
        await owner.$transaction(async tx => {
          const [table] = await tx.$queryRaw<Array<{ relation: string | null }>>`SELECT to_regclass('public.refund_returns')::text relation`
          if (table?.relation) {
            await tx.$executeRawUnsafe('SET LOCAL session_replication_role = replica')
            for (const org of organizations) {
              await tx.$executeRaw`DELETE FROM public.tuition_refund_return_compensations WHERE "organizationId"=${org}`
              await tx.$executeRaw`DELETE FROM public.tuition_refund_return_resolutions WHERE "organizationId"=${org}`
              await tx.$executeRaw`DELETE FROM public.refund_returns WHERE "organizationId"=${org}`
            }
          }
        })
        const where = { organizationId: { in: organizations } }
        await admin.$transaction([
          admin.auditLogBusiness.deleteMany({ where }), admin.outboxEvent.deleteMany({ where }),
          admin.creditLedgerEntry.deleteMany({ where }), admin.entitlement.deleteMany({ where }), admin.offering.deleteMany({ where }),
          admin.memberProviderWebhookEvent.deleteMany({ where }), admin.refund.deleteMany({ where }),
          admin.payment.deleteMany({ where }), admin.invoice.deleteMany({ where }), admin.customerProfile.deleteMany({ where }),
          admin.organization.deleteMany({ where: { id: { in: organizations } } }),
        ])
      }
    } finally { await Promise.all([admin.$disconnect(), owner?.$disconnect(), prisma.$disconnect()]) }
  })
  async function fixture() {
    expect(allowed).toBe(true)
    const org = `${prefix}_${sequence++}`, account = `acct_${randomUUID().replaceAll('-', '')}`, intent = `pi_${org}`, charge = `ch_${org}`
    const refundId = `re_${org}`, debitId = `txn_debit_${org}`, returnId = `txn_return_${org}`, eventId = `evt_${org}`
    const at = new Date(Date.now() - 60_000), created = Math.floor(Date.now() / 1000) - 1
    organizations.push(org)
    await admin.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN refund return fixture', currency: 'USD', settings: {
        finance: { stripeConnectedAccountId: account, stripeAccountStatus: 'active', chargesEnabled: true, payoutsEnabled: true },
      } } })
      await tx.customerProfile.create({ data: { id: org, organizationId: org, fullName: 'STUVIN return customer fixture' } })
      await tx.invoice.create({ data: { id: org, organizationId: org, customerProfileId: org, sourceType: 'MANUAL', sourceId: org, sourceKey: org,
        pricingSourceType: 'MANUAL', pricingSourceId: org, description: 'STUVIN return invoice fixture', paymentCode: org, amount: '100', currency: 'USD', status: 'PAID' } })
      await tx.payment.create({ data: { id: org, organizationId: org, invoiceId: org, provider: 'STRIPE', amount: '100', receivedAt: at,
        externalTransactionId: `${account}:${intent}`, metadata: { stripeAccountId: account, providerPaymentIntentId: intent } } })
      await tx.refund.create({ data: { id: org, organizationId: org, paymentId: org, amount: '40', currency: 'USD', provider: 'STRIPE', status: 'SUCCEEDED',
        providerRefundId: refundId, idempotencyKey: org, metadata: { stripeAccountId: account } } })
      await tx.memberProviderWebhookEvent.create({ data: { id: org, organizationId: org, providerAccountId: account, providerEventId: eventId,
        eventType: 'refund.failed', providerObjectId: refundId, paymentIntentId: intent, providerCreatedAt: new Date(created * 1000),
        payloadHash: 'a'.repeat(64), livemode: false, processingStatus: 'RECEIVED' } })
    })
    const refund = { id: refundId, object: 'refund', payment_intent: intent, charge, status: 'failed', amount: 4000, currency: 'usd',
      balance_transaction: debitId, failure_balance_transaction: returnId, failure_reason: 'declined', created: created - 20 }
    const debit = { id: debitId, object: 'balance_transaction', source: refundId, type: 'refund', amount: -4000, currency: 'usd', fee: 0, net: -4000, created: created - 20, status: 'available', exchange_rate: null }
    const returned = { id: returnId, object: 'balance_transaction', source: refundId, type: 'refund_failure', amount: 4000, currency: 'usd', fee: 0, net: 4000, created, status: 'available', exchange_rate: null }
    const event = { id: eventId, type: 'refund.failed', account, livemode: false, created, data: { object: refund } }
    const sdk = {
      events: { retrieve: vi.fn(async (id: string) => ({ ...event, id })) }, refunds: { retrieve: vi.fn(async () => refund) },
      balanceTransactions: { retrieve: vi.fn(async (id: string) => id === debitId ? debit : returned) },
      paymentIntents: { retrieve: vi.fn(async () => ({ id: intent, object: 'payment_intent', livemode: false, amount: 10000, amount_received: 10000, currency: 'usd', status: 'succeeded', latest_charge: charge })) },
      charges: { retrieve: vi.fn(async () => ({ id: charge, object: 'charge', payment_intent: intent, livemode: false, amount: 10000, currency: 'usd', paid: true })) },
    }
    const service = new MemberProviderWebhookService(undefined, prisma, () => sdk as unknown as Stripe)
    return { org, account, intent, refund, debit, returned, event, sdk, service }
  }
  async function databaseNow(database: Pick<PrismaClient, '$queryRaw'> = admin) {
    const [clock] = await database.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp()::timestamptz(3) AS now`
    if (!clock) throw new Error('STUVIN database clock is required for the report fixture')
    return clock.now
  }
  const cash = (org: string) => withTenantContext(org, async tx => {
    // Recognition is database-stamped at millisecond precision; use that clock for this current-snapshot fixture.
    const now = await databaseNow(tx)
    return readRecordedCashReport(tx, { organizationId: org, currency: 'USD', from: new Date(now.getTime() - 86400_000), to: now })
  })
  it('processes a verified return instead of labeling the failed refund unsettled', async () => {
    const f = await fixture()
    expect(await f.service.process(f.org, f.org)).toMatchObject({ outcome: 'REFUND_RETURN_RECORDED' })
    expect(await admin.memberProviderWebhookEvent.findUniqueOrThrow({ where: { id: f.org } })).toMatchObject({ processingStatus: 'PROCESSED', outcome: 'REFUND_RETURN_RECORDED' })
    const returned = await admin.refundReturn.findUniqueOrThrow({ where: { refundId: f.org } })
    expect(await withTenantContext(f.org, tx => tx.$queryRaw`SELECT status FROM public.tuition_refund_return_resolutions WHERE "refundReturnId"=${returned.id}`))
      .toEqual([{ status: 'PENDING' }])
    expect(await admin.outboxEvent.count({ where: { organizationId: f.org, eventType: 'tuition.refund_return_compensation', aggregateId: returned.id } })).toBe(1)
    expect(await processTuitionRefundReturnCompensation({ organizationId: f.org, refundReturnId: returned.id }, prisma))
      .toMatchObject({ status: 'COMPENSATED', reason: 'NO_TUITION_REVERSALS', compensationCount: 0, replayed: false })
  })
  it('restores recorded cash from 60 to 100 without changing the successful refund', async () => {
    const f = await fixture(), before = await admin.refund.findUniqueOrThrow({ where: { id: f.org } })
    expect((await cash(f.org)).net?.toString()).toBe('60')
    await f.service.process(f.org, f.org)
    expect((await cash(f.org)).net?.toString()).toBe('100')
    expect(await admin.refund.findUniqueOrThrow({ where: { id: f.org } })).toEqual(before)
    expect(await admin.payment.count({ where: { organizationId: f.org } })).toBe(1)
    const returned = await admin.refundReturn.findUniqueOrThrow({ where: { refundId: f.org } })
    await processTuitionRefundReturnCompensation({ organizationId: f.org, refundReturnId: returned.id }, prisma)
    const balance = await withTenantContext(f.org, tx => readMemberInvoiceCashBalance(tx, { organizationId: f.org, invoiceId: f.org }))
    expect(balance.requiresReview).toBe(false)
    expect([balance.captured, balance.grossRefunded, balance.returned, balance.refunded, balance.net, balance.availableToReserve].map(v => v.toFixed())).toEqual(['100', '40', '40', '0', '100', '100'])
    const report = await cash(f.org)
    expect([report.gross, report.refunded, report.returned].map(v => v.toFixed())).toEqual(['100', '40', '40'])
    expect(report.customers).toHaveLength(1); expect(report.customers[0]?.net.toFixed()).toBe('100')
    expect(await admin.entitlement.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await admin.creditLedgerEntry.count({ where: { organizationId: f.org } })).toBe(0)
  })
  type Fixture = Awaited<ReturnType<typeof fixture>>
  const corruptions: Array<{ name: string; change: (f: Fixture) => void }> = [
    { name: 'missing return proof', change: f => { Reflect.deleteProperty(f.refund, 'failure_balance_transaction') } },
    { name: 'missing original debit', change: f => { Reflect.deleteProperty(f.refund, 'balance_transaction') } },
    { name: 'wrong return object ID', change: f => { f.returned.id = 'txn_wrong' } },
    { name: 'wrong return source', change: f => { f.returned.source = 're_other' } },
    { name: 'a transfer instead of returned funds', change: f => { f.returned.type = 'transfer' } },
    { name: 'negative return', change: f => { f.returned.amount = -4000; f.returned.net = -4000 } },
    { name: 'different return amount', change: f => { f.returned.amount = 4001; f.returned.net = 4001 } },
    { name: 'inconsistent net and fee', change: f => { f.returned.net = 3999 } },
    { name: 'FX without an exchange rate', change: f => { f.returned.currency = 'eur' } },
    { name: 'wrong original source', change: f => { f.debit.source = 're_other' } },
    { name: 'positive original debit', change: f => { f.debit.amount = 4000; f.debit.net = 4000 } },
    { name: 'return before original debit', change: f => { f.returned.created = f.debit.created - 1 } },
    { name: 'wrong refund currency', change: f => { f.refund.currency = 'eur' } },
    { name: 'wrong payment intent', change: f => { f.refund.payment_intent = 'pi_other' } },
    { name: 'wrong refund amount', change: f => { f.refund.amount = 4100 } },
    { name: 'wrong event account', change: f => { f.event.account = 'acct_wrong' } },
    { name: 'wrong event mode', change: f => { f.event.livemode = true } },
  ]
  for (const scenario of corruptions) it(`rejects ${scenario.name} without returning cash or changing the receipt`, async () => {
    const f = await fixture(), original = await admin.refund.findUniqueOrThrow({ where: { id: f.org } })
    scenario.change(f)
    await expect(f.service.process(f.org, f.org)).rejects.toThrow()
    expect(await admin.refundReturn.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await cash(f.org)).net?.toFixed()).toBe('60')
    expect(await admin.refund.findUniqueOrThrow({ where: { id: f.org } })).toEqual(original)
    expect(await admin.memberProviderWebhookEvent.findUniqueOrThrow({ where: { id: f.org } })).toMatchObject({ processingStatus: 'RETRY' })
  })
  it('records exactly one return and one return audit across 24 simultaneous worker attempts', async () => {
    const f = await fixture()
    const outcomes = await Promise.allSettled(Array.from({ length: 24 }, () => f.service.process(f.org, f.org)))
    expect(outcomes.filter(result => result.status === 'rejected')).toEqual([])
    expect(await admin.refundReturn.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await admin.auditLogBusiness.count({ where: { organizationId: f.org, action: 'member_refund_return_recorded' } })).toBe(1)
    expect(await admin.payment.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await cash(f.org)).net?.toFixed()).toBe('100')
    for (const call of f.sdk.balanceTransactions.retrieve.mock.calls) expect(call[0]).toMatch(/^txn_/)
    expect(f.sdk.balanceTransactions.retrieve).toHaveBeenCalledWith(f.refund.failure_balance_transaction,
      expect.objectContaining({ stripeAccount: f.account }))
  }, 30_000)
  it('replays a new delivery with the same economic proof but rejects a changed proof', async () => {
    const f = await fixture(); await f.service.process(f.org, f.org)
    const original = await admin.refundReturn.findUniqueOrThrow({ where: { refundId: f.org } })
    async function delivery(suffix: string) {
      const id = `${f.org}_${suffix}`, source = await admin.memberProviderWebhookEvent.findUniqueOrThrow({ where: { id: f.org } })
      const { createdAt: _createdAt, updatedAt: _updatedAt, ...data } = source
      void _createdAt; void _updatedAt
      await admin.memberProviderWebhookEvent.create({ data: { ...data, id, providerEventId: `evt_${id}`, processingStatus: 'RECEIVED', processedAt: null, outcome: null } })
      return f.service.process(f.org, id)
    }
    expect(await delivery('same')).toMatchObject({ outcome: 'REFUND_RETURN_RECORDED' })
    f.returned.fee = 1; f.returned.net = 3999
    await expect(delivery('changed')).rejects.toThrow()
    expect(await admin.refundReturn.findUniqueOrThrow({ where: { refundId: f.org } })).toEqual(original)
    expect(await admin.auditLogBusiness.count({ where: { organizationId: f.org, action: 'member_refund_return_recorded' } })).toBe(1)
  })
  it('enforces tenant isolation and immutable money for app, platform and ordinary owner writes', async () => {
    const f = await fixture(), other = await fixture()
    await f.service.process(f.org, f.org)
    const row = await admin.refundReturn.findUniqueOrThrow({ where: { refundId: f.org } })
    expect(await withTenantContext(other.org, tx => tx.refundReturn.findMany({ where: { id: row.id } }))).toEqual([])
    await expect(f.service.process(other.org, f.org)).rejects.toThrow()
    await expect(withTenantContext(f.org, tx => tx.refundReturn.update({ where: { id: row.id }, data: { amount: '41' } }))).rejects.toThrow()
    await expect(admin.refundReturn.delete({ where: { id: row.id } })).rejects.toThrow()
    await expect(owner.refundReturn.update({ where: { id: row.id }, data: { amount: '41' } })).rejects.toThrow('IMMUTABLE_REFUND_RETURN')
    await expect(owner.refundReturn.delete({ where: { id: row.id } })).rejects.toThrow('IMMUTABLE_REFUND_RETURN')
    expect(await admin.refundReturn.findUniqueOrThrow({ where: { id: row.id } })).toEqual(row)
  })
  it('allows a subsequent genuine refund after returned funds without counting the old correction twice', async () => {
    const f = await fixture(); await f.service.process(f.org, f.org)
    const returned = await admin.refundReturn.findUniqueOrThrow({ where: { refundId: f.org } })
    expect(await processTuitionRefundReturnCompensation({ organizationId: f.org, refundReturnId: returned.id }, prisma))
      .toMatchObject({ status: 'COMPENSATED', reason: 'NO_TUITION_REVERSALS', compensationCount: 0, replayed: false })
    await admin.payment.create({ data: { organizationId: f.org, invoiceId: f.org, provider: 'STRIPE', amount: '-40', receivedAt: new Date(),
      externalTransactionId: `${f.account}:refund:${f.refund.id}`, metadata: { refundId: f.org, originalPaymentId: f.org, stripeAccountId: f.account, currency: 'USD' } } })
    await admin.refund.create({ data: { organizationId: f.org, paymentId: f.org, provider: 'STRIPE', providerRefundId: `${f.refund.id}_second`,
      amount: '100', currency: 'USD', status: 'SUCCEEDED', idempotencyKey: `${f.org}_second`, metadata: { stripeAccountId: f.account } } })
    const report = await cash(f.org)
    expect(report.reviewCount).toBe(0); expect(report.net?.toFixed()).toBe('0')
    expect([report.gross, report.refunded, report.returned].map(value => value.toFixed())).toEqual(['100', '140', '40'])
    const invoice = await withTenantContext(f.org, tx => readMemberInvoiceCashBalance(tx, { organizationId: f.org, invoiceId: f.org }))
    expect(invoice.requiresReview).toBe(false); expect(invoice.net.toFixed()).toBe('0')
  })
  it('includes a subsequent refund exactly at its persisted recognition cutoff', async () => {
    const f = await fixture(); await f.service.process(f.org, f.org)
    const second = await admin.refund.create({ data: { organizationId: f.org, paymentId: f.org, provider: 'STRIPE', providerRefundId: `${f.refund.id}_cutoff`,
      amount: '100', currency: 'USD', status: 'SUCCEEDED', idempotencyKey: `${f.org}_cutoff`, metadata: { stripeAccountId: f.account } } })
    expect(second.recognizedAt).toBeInstanceOf(Date)
    const cutoff = second.recognizedAt!
    const report = await withTenantContext(f.org, tx => readRecordedCashReport(tx, {
      organizationId: f.org, currency: 'USD', from: new Date(cutoff.getTime() - 86400_000), to: cutoff,
    }))
    expect(report.reviewCount).toBe(0)
    expect([report.gross, report.refunded, report.returned, report.net].map(value => value?.toFixed())).toEqual(['100', '140', '40', '0'])
  })
  it('keeps converted provider balance evidence separate from the customer invoice currency', async () => {
    const f = await fixture()
    Object.assign(f.debit, { amount: -2500, net: -2500, currency: 'eur', exchange_rate: 0.625 })
    Object.assign(f.returned, { amount: 2520, net: 2520, currency: 'eur', exchange_rate: 0.63 })
    await f.service.process(f.org, f.org)
    const row = await admin.refundReturn.findUniqueOrThrow({ where: { refundId: f.org } })
    expect([row.amount.toFixed(), row.currency, row.balanceAmount.toFixed(), row.balanceCurrency]).toEqual(['40', 'USD', '25.2', 'EUR'])
    expect((await cash(f.org)).net?.toFixed()).toBe('100')
  })
  it('places returned cash in its own recorded period without rewriting the refund period', async () => {
    const f = await fixture(), now = Date.now()
    await owner.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET LOCAL session_replication_role = replica')
      await tx.payment.update({ where: { id: f.org }, data: { receivedAt: new Date(now - 3 * 86400_000) } })
      await tx.refund.update({ where: { id: f.org }, data: { recognizedAt: new Date(now - 2 * 86400_000) } })
    })
    const beforeReturn = await databaseNow()
    await f.service.process(f.org, f.org)
    const afterReturn = await databaseNow()
    const periods = await withTenantContext(f.org, async tx => Promise.all([
      readRecordedCashReport(tx, { organizationId: f.org, currency: 'USD', from: new Date(now - 4 * 86400_000), to: new Date(now - 86400_000) }),
      readRecordedCashReport(tx, { organizationId: f.org, currency: 'USD', from: beforeReturn, to: afterReturn, dailyTimeZone: 'UTC' }),
    ]))
    expect(periods.map(report => report.net?.toFixed())).toEqual(['60', '40'])
    expect(periods[1]?.gross.toFixed()).toBe('0'); expect(periods[1]?.refunded.toFixed()).toBe('0')
    expect(periods[1]?.daily.reduce((sum, day) => sum + Number(day.returned), 0)).toBe(40)
  })
  it('rolls back the return when its audit fails and retries exactly once after recovery', async () => {
    const f = await fixture(), name = `${prefix}_audit`
    expect(name).toMatch(/^[a-z0-9_]+$/); expect(f.org).toMatch(/^[a-z0-9_]+$/)
    await owner.$executeRawUnsafe(`CREATE FUNCTION public.${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW."organizationId" = '${f.org}' AND NEW.action = 'member_refund_return_recorded' THEN
        RAISE EXCEPTION 'STUVIN declared return audit failure'; END IF; RETURN NEW; END $$`)
    await owner.$executeRawUnsafe(`CREATE TRIGGER ${name} BEFORE INSERT ON public.audit_logs_business FOR EACH ROW EXECUTE FUNCTION public.${name}()`)
    try {
      await expect(f.service.process(f.org, f.org)).rejects.toThrow()
      expect(await admin.refundReturn.count({ where: { organizationId: f.org } })).toBe(0)
      expect((await cash(f.org)).net?.toFixed()).toBe('60')
    } finally {
      await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${name} ON public.audit_logs_business`)
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public.${name}()`)
    }
    await f.service.process(f.org, f.org)
    expect(await admin.refundReturn.count({ where: { organizationId: f.org } })).toBe(1)
    expect((await cash(f.org)).net?.toFixed()).toBe('100')
  })
  it('releases a failed reservation without inventing an earlier successful refund', async () => {
    const f = await fixture()
    await owner.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET LOCAL session_replication_role = replica')
      await tx.refund.update({ where: { id: f.org }, data: { status: 'PROCESSING', recognizedAt: null, recognitionSource: null } })
    })
    const balance = () => withTenantContext(f.org, tx => readMemberInvoiceCashBalance(tx, { organizationId: f.org, invoiceId: f.org }))
    expect((await balance()).reserved.toFixed()).toBe('40')
    expect(await f.service.process(f.org, f.org)).toMatchObject({ outcome: 'REFUND_FAILED_WITHOUT_RECORDED_SUCCESS' })
    expect((await balance()).reserved.toFixed()).toBe('0')
    expect(await admin.refundReturn.count({ where: { organizationId: f.org } })).toBe(0)
    expect(await admin.refund.findUniqueOrThrow({ where: { id: f.org } })).toMatchObject({ status: 'FAILED', recognizedAt: null })
    expect((await cash(f.org)).net?.toFixed()).toBe('100')
  })
  it('records failure arriving before any local refund without fabricating outgoing or returned cash', async () => {
    const f = await fixture()
    await admin.refund.delete({ where: { id: f.org } })
    Reflect.deleteProperty(f.refund, 'balance_transaction'); Reflect.deleteProperty(f.refund, 'failure_balance_transaction')
    expect(await f.service.process(f.org, f.org)).toMatchObject({ outcome: 'REFUND_FAILED_WITHOUT_RECORDED_SUCCESS' })
    const rows = await admin.refund.findMany({ where: { organizationId: f.org } })
    expect(rows).toHaveLength(1); expect(rows[0]).toMatchObject({ status: 'FAILED', recognizedAt: null, providerRefundId: f.refund.id })
    expect(await admin.refundReturn.count({ where: { organizationId: f.org } })).toBe(0)
    expect((await cash(f.org)).net?.toFixed()).toBe('100')
  })
  it('preserves revoked access and the refunded invoice after a full refund comes back', async () => {
    const f = await fixture()
    await owner.$transaction(async tx => {
      await tx.$executeRawUnsafe('SET LOCAL session_replication_role = replica')
      await tx.refund.update({ where: { id: f.org }, data: { amount: '100' } })
      await tx.invoice.update({ where: { id: f.org }, data: { status: 'REFUNDED' } })
    })
    f.refund.amount = 10000; f.debit.amount = -10000; f.debit.net = -10000; f.returned.amount = 10000; f.returned.net = 10000
    await admin.offering.create({ data: { id: f.org, organizationId: f.org, name: 'STUVIN revoked offering fixture', type: 'MEMBERSHIP' } })
    const entitlement = await admin.entitlement.create({ data: { organizationId: f.org, customerId: f.org, offeringId: f.org,
      invoiceId: f.org, status: 'REVOKED', initialCredits: 10, remainingCredits: 0 } })
    await f.service.process(f.org, f.org)
    expect((await cash(f.org)).net?.toFixed()).toBe('100')
    expect(await admin.invoice.findUniqueOrThrow({ where: { id: f.org } })).toMatchObject({ status: 'REFUNDED' })
    expect(await admin.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } })).toEqual(entitlement)
    expect(await admin.creditLedgerEntry.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('recovers after return commit but before webhook acknowledgement without a second money effect', async () => {
    const f = await fixture(), name = `${prefix}_ack`
    await owner.$executeRawUnsafe(`CREATE FUNCTION public.${name}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      IF NEW."organizationId" = '${f.org}' AND NEW.action = 'member_provider_webhook_processed' THEN
        RAISE EXCEPTION 'STUVIN declared lost acknowledgement'; END IF; RETURN NEW; END $$`)
    await owner.$executeRawUnsafe(`CREATE TRIGGER ${name} BEFORE INSERT ON public.audit_logs_business FOR EACH ROW EXECUTE FUNCTION public.${name}()`)
    try {
      await expect(f.service.process(f.org, f.org)).rejects.toThrow()
      expect(await admin.refundReturn.count({ where: { organizationId: f.org } })).toBe(1)
      expect((await cash(f.org)).net?.toFixed()).toBe('100')
    } finally {
      await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${name} ON public.audit_logs_business`)
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public.${name}()`)
    }
    await f.service.process(f.org, f.org)
    expect(await admin.refundReturn.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await admin.auditLogBusiness.count({ where: { organizationId: f.org, action: 'member_refund_return_recorded' } })).toBe(1)
  })
  it('reserves returned money for a new refund intent without increasing the original capture', async () => {
    const f = await fixture(); await f.service.process(f.org, f.org)
    const returned = await admin.refundReturn.findUniqueOrThrow({ where: { refundId: f.org } })
    await processTuitionRefundReturnCompensation({ organizationId: f.org, refundReturnId: returned.id }, prisma)
    const service = new RefundService(prisma)
    const reserved = await service.requestMemberRefund({ organizationId: f.org, paymentId: f.org, amount: new Money('100', 'USD'),
      requestedBy: 'system:declared-fixture', businessRequestId: `${f.org}_retry_request` })
    expect(reserved.isDuplicate).toBe(false); expect(reserved.refund.amount.toFixed()).toBe('100')
    await expect(service.requestMemberRefund({ organizationId: f.org, paymentId: f.org, amount: new Money('1', 'USD'),
      requestedBy: 'system:declared-fixture', businessRequestId: `${f.org}_overflow_request` })).rejects.toThrow()
    expect((await admin.payment.findUniqueOrThrow({ where: { id: f.org } })).amount.toFixed()).toBe('100')
  })
})
