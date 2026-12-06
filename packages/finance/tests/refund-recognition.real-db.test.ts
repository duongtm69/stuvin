/** Stored financial fixtures on PostgreSQL; no claim of a provider transfer or staff authentication. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect } from 'vitest'
import { Prisma, type PrismaClient, withTenantContext } from '@stuvin/db'
import { isolatedMemberDatabase, memberTestClients, memberTestSchemaClient } from './helpers/isolated-member-db.ts'
import { drainedTest } from './helpers/drained-test.ts'

describe('Database refund recognition and immutable successful records', () => {
  const { it, drain, track } = drainedTest(), { admin, app } = memberTestClients()
  const prefix = `refund_recognition_${randomUUID().replaceAll('-', '')}`
  const organizations: string[] = []
  let owner: PrismaClient, sequence = 0

  beforeAll(() => track((async () => {
    expect(isolatedMemberDatabase).toBe(true)
    owner = memberTestSchemaClient()
    const [database] = await owner.$queryRaw<Array<{ ownership: string | null }>>`
      SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()
    `
    expect(database?.ownership).toMatch(/^STUVIN isolated /)
    const triggers = await owner.$queryRaw<Array<{ tgenabled: string }>>`
      SELECT tgenabled::text AS tgenabled FROM pg_trigger WHERE tgrelid='public.refunds'::regclass AND tgname='stuvin_refund_recorded_recognition'
    `
    expect(triggers).toEqual([{ tgenabled: 'O' }])
    expect(await app.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    expect(await admin.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_platform_admin' }])
  })()))

  afterAll(async () => {
    await drain()
    try {
      if (isolatedMemberDatabase) {
        await admin.$transaction([
          admin.refund.deleteMany({ where: { organizationId: { in: organizations } } }),
          admin.payment.deleteMany({ where: { organizationId: { in: organizations } } }),
          admin.invoice.deleteMany({ where: { organizationId: { in: organizations } } }),
          admin.organization.deleteMany({ where: { id: { in: organizations } } }),
        ])
        expect(await admin.organization.count({ where: { id: { in: organizations } } })).toBe(0)
      }
    } finally { await Promise.all([owner?.$disconnect(), admin.$disconnect(), app.$disconnect()]) }
  })

  async function graph(status: 'REQUESTED' | 'SUCCEEDED' = 'SUCCEEDED') {
    if (!isolatedMemberDatabase) throw new Error('Owned local clone required')
    const org = `${prefix}_${sequence++}`, invoice = `${org}_invoice`, payment = `${org}_payment`, refund = `${org}_refund`
    organizations.push(org)
    await admin.$transaction([
      admin.organization.create({ data: { id: org, slug: org, name: 'STUVIN refund recognition fixture', currency: 'USD' } }),
      admin.invoice.create({ data: { id: invoice, organizationId: org, sourceType: 'MANUAL', sourceId: invoice,
        sourceKey: invoice, pricingSourceType: 'MANUAL', pricingSourceId: invoice, paymentCode: invoice,
        description: 'STUVIN declared receipt', amount: '100', currency: 'USD', status: 'PAID' } }),
      admin.payment.create({ data: { id: payment, organizationId: org, invoiceId: invoice, provider: 'MANUAL',
        amount: '100', externalTransactionId: payment, receivedAt: new Date() } }),
    ])
    const record = await admin.refund.create({ data: { id: refund, organizationId: org, paymentId: payment,
      provider: 'MANUAL', amount: '40', currency: 'USD', status, idempotencyKey: refund,
      reason: 'STUVIN recorded decision', requestedBy: `${org}_actor`, approvedBy: `${org}_approver`,
      metadata: { fixture: true }, createdAt: new Date('2020-01-01T00:00:00Z') } })
    return { org, invoice, payment, refund, record }
  }

  it('stamps successful facts using current database time, independently of request time', async () => {
    const [start] = await owner.$queryRaw<Array<{ observed: Date }>>`SELECT clock_timestamp() observed`
    const g = await graph()
    const [end] = await owner.$queryRaw<Array<{ observed: Date }>>`SELECT clock_timestamp() observed`
    expect(g.record.recognitionSource).toBe('RECORDED_TRANSACTION')
    expect(g.record.recognizedAt?.getTime()).toBeGreaterThanOrEqual(start!.observed.getTime() - 5)
    expect(g.record.recognizedAt?.getTime()).toBeLessThanOrEqual(end!.observed.getTime() + 5)
    expect(g.record.createdAt.toISOString()).toBe('2020-01-01T00:00:00.000Z')
  })

  it('keeps requested/processing facts unrecognized, then stamps the first success in the app role', async () => {
    const g = await graph('REQUESTED')
    expect([g.record.recognizedAt, g.record.recognitionSource]).toEqual([null, null])
    await withTenantContext(g.org, async tx => {
      const processing = await tx.refund.update({ where: { id: g.refund }, data: { status: 'PROCESSING' } })
      expect([processing.recognizedAt, processing.recognitionSource]).toEqual([null, null])
      const succeeded = await tx.refund.update({ where: { id: g.refund }, data: { status: 'SUCCEEDED' } })
      expect(succeeded.recognitionSource).toBe('RECORDED_TRANSACTION')
      expect(succeeded.recognizedAt).toBeInstanceOf(Date)
    }, app)
  })

  it('retains the timestamp across a no-op update instead of using updatedAt', async () => {
    const g = await graph()
    const next = await admin.refund.update({ where: { id: g.refund }, data: { reason: g.record.reason,
      updatedAt: new Date(g.record.recognizedAt!.getTime() + 86_400_000) } })
    expect(next.recognizedAt).toEqual(g.record.recognizedAt)
    expect(next.updatedAt).not.toEqual(next.recognizedAt)
  })

  const variants: Array<{ name: string; data: Prisma.RefundUncheckedUpdateInput }> = [
    { name: 'id', data: { id: 'forbidden-refund-id' } },
    { name: 'tenant', data: { organizationId: 'forbidden-refund-tenant' } },
    { name: 'capture', data: { paymentId: 'forbidden-refund-capture' } },
    { name: 'amount', data: { amount: '41' } },
    { name: 'currency', data: { currency: 'EUR' } },
    { name: 'status', data: { status: 'FAILED' } },
    { name: 'reason', data: { reason: 'A different decision' } },
    { name: 'request actor', data: { requestedBy: 'different-requester' } },
    { name: 'approval actor', data: { approvedBy: 'different-approver' } },
    { name: 'provider', data: { provider: 'STRIPE' } },
    { name: 'provider receipt', data: { providerRefundId: 'different-receipt' } },
    { name: 'idempotency key', data: { idempotencyKey: 'different-key' } },
    { name: 'metadata', data: { metadata: { fixture: false } } },
    { name: 'request timestamp', data: { createdAt: new Date('2021-01-01T00:00:00Z') } },
    { name: 'recognition backdate', data: { recognizedAt: new Date('2021-01-01T00:00:00Z') } },
    { name: 'recognition removal', data: { recognizedAt: null } },
    { name: 'recognition provenance', data: { recognitionSource: 'VERIFIED_LEGACY_AUDIT' } },
    { name: 'provenance removal', data: { recognitionSource: null } },
  ]
  for (const variant of variants) it(`rejects ${variant.name} mutation in app, platform and ordinary schema-owner writes`, async () => {
    const g = await graph()
    await expect(withTenantContext(g.org, tx => tx.refund.update({ where: { id: g.refund }, data: variant.data }), app))
      .rejects.toThrow('IMMUTABLE_REFUND_RECORD')
    for (const db of [admin, owner]) {
      await expect(db.refund.update({ where: { id: g.refund }, data: variant.data })).rejects.toThrow('IMMUTABLE_REFUND_RECORD')
    }
    expect(await admin.refund.findUniqueOrThrow({ where: { id: g.refund } })).toEqual(g.record)
  })

  for (const status of ['REQUESTED', 'SUCCEEDED'] as const) {
    for (const supplied of [{ recognizedAt: new Date() }, { recognitionSource: 'VERIFIED_LEGACY_AUDIT' as const }]) {
      it(`refuses caller-supplied recognition on a ${status} insert (${Object.keys(supplied)[0]})`, async () => {
        const g = await graph('REQUESTED')
        await expect(admin.refund.create({ data: { organizationId: g.org, paymentId: g.payment, provider: 'MANUAL',
          amount: '1', currency: 'USD', status, idempotencyKey: `${g.refund}_supplied`, ...supplied } }))
          .rejects.toThrow('REFUND_RECOGNITION_IS_DATABASE_MANAGED')
      })
    }
  }

  it('uses UTC database time even when the connection timezone changes', async () => {
    const g = await graph('REQUESTED')
    const { recognized, start, end } = await owner.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('TimeZone','Asia/Ho_Chi_Minh',true)`
      const [start] = await tx.$queryRaw<Array<{ observed: Date }>>`SELECT clock_timestamp() observed`
      const recognized = await tx.refund.update({ where: { id: g.refund }, data: { status: 'SUCCEEDED' } })
      const [end] = await tx.$queryRaw<Array<{ observed: Date }>>`SELECT clock_timestamp() observed`
      return { recognized, start: start!.observed, end: end!.observed }
    })
    expect(recognized.recognizedAt!.getTime()).toBeGreaterThanOrEqual(start.getTime() - 5)
    expect(recognized.recognizedAt!.getTime()).toBeLessThanOrEqual(end.getTime() + 5)
  })

  for (const data of [{ amount: '0' }, { amount: '-1' }, { currency: 'usd' }, { currency: 'US' }]) {
    it(`rejects a malformed successful money fact (${JSON.stringify(data)})`, async () => {
      const g = await graph('REQUESTED')
      await expect(admin.refund.create({ data: { organizationId: g.org, paymentId: g.payment, provider: 'MANUAL',
        amount: '1', currency: 'USD', status: 'SUCCEEDED', idempotencyKey: `${g.refund}_invalid`, ...data } }))
        .rejects.toThrow('refunds_')
    })
  }

  it('rolls recognition back together with a failed financial transaction', async () => {
    const g = await graph('REQUESTED')
    await expect(withTenantContext(g.org, async tx => {
      await tx.refund.update({ where: { id: g.refund }, data: { status: 'SUCCEEDED' } })
      throw new Error('STUVIN declared audit failure')
    }, app)).rejects.toThrow('STUVIN declared audit failure')
    expect(await admin.refund.findUniqueOrThrow({ where: { id: g.refund } })).toEqual(g.record)
  })

  it('does not grant either runtime role the forensic trigger bypass', async () => {
    for (const db of [admin, app]) {
      await expect(db.$transaction(tx => tx.$executeRawUnsafe('SET LOCAL session_replication_role = replica')))
        .rejects.toThrow()
    }
  })
})
