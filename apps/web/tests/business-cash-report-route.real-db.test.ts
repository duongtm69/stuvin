/** Real PostgreSQL/RLS/RBAC and route handlers. Session/tenant resolution are declared request fixtures, not login certification. */
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@stuvin/db'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { drainedTest } from './helpers/drained-test'

const requestState = vi.hoisted(() => ({ org: '', actor: '', authenticated: true }))
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@/lib/tenant', () => ({ requireTenant: async () => ({ organizationId: requestState.org }) }))
vi.mock('@stuvin/auth', async original => ({
  ...(await original<typeof import('@stuvin/auth')>()),
  auth: { api: { getSession: async () => requestState.authenticated ? { user: { id: requestState.actor } } : null } },
}))
import { GET } from '../app/api/analytics/reports/route'

describe('Business cash JSON/CSV with actual tenant ledger and permissions', () => {
  const { it, drain, track } = drainedTest()
  const prefix = `business_cash_${randomUUID().replaceAll('-', '')}`, orgs: string[] = [], users: string[] = []
  let db: PrismaClient, sequence = 0
  beforeAll(() => track((async () => {
    assertIsolatedDatabase()
    db = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL! })
    const [database] = await db.$queryRaw<Array<{ ownership: string | null }>>`
      SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()
    `
    expect(database?.ownership).toMatch(/^STUVIN isolated /)
  })()))
  afterAll(async () => {
    await drain()
    if (!db) return
    try {
      const where = { organizationId: { in: orgs } }
      await db.$transaction([
        db.attendanceRecord.deleteMany({ where }), db.enrollment.deleteMany({ where }),
        db.classSession.deleteMany({ where }), db.classSchedule.deleteMany({ where }),
        db.refund.deleteMany({ where }), db.payment.deleteMany({ where }), db.invoice.deleteMany({ where }),
        db.customerProfile.deleteMany({ where }), db.membership.deleteMany({ where }),
        db.organization.deleteMany({ where: { id: { in: orgs } } }), db.user.deleteMany({ where: { id: { in: users } } }),
      ])
      expect(await db.organization.count({ where: { id: { in: orgs } } })).toBe(0)
    } finally { await db.$disconnect() }
  })
  async function fixture() {
    const org = `${prefix}_${sequence++}`, actor = `${org}_actor`, outsider = `${org}_outsider`
    orgs.push(org); users.push(actor, outsider)
    const at = new Date(Date.now() - 60_000)
    await db.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN report route fixture', currency: 'USD' } })
      await tx.user.createMany({ data: [actor, outsider].map(id => ({ id, email: `${id}@example.invalid`, name: 'STUVIN report actor fixture' })) })
      await tx.membership.create({ data: { organizationId: org, userId: actor, role: 'ADMIN' } })
      await tx.customerProfile.create({ data: { id: org, organizationId: org, fullName: 'STUVIN report customer fixture' } })
      await tx.invoice.create({ data: { id: org, organizationId: org, customerProfileId: org,
        sourceType: 'MANUAL', sourceId: org, sourceKey: org, pricingSourceType: 'MANUAL', pricingSourceId: org,
        paymentCode: org, description: 'STUVIN report invoice fixture', amount: '100', currency: 'USD', status: 'PAID' } })
      await tx.payment.create({ data: { id: org, organizationId: org, invoiceId: org, amount: '100', provider: 'CASH', externalTransactionId: org, receivedAt: at } })
      await tx.refund.create({ data: { organizationId: org, paymentId: org, amount: '40', currency: 'USD', status: 'SUCCEEDED', provider: 'CASH', idempotencyKey: org } })
      await tx.classSchedule.create({ data: { id: org, organizationId: org, name: '=STUVIN Report Fixture', maxCapacity: 5, startAt: at, endAt: at } })
      await tx.classSession.create({ data: { id: org, organizationId: org, classScheduleId: org, startsAt: at, endsAt: at, status: 'COMPLETED' } })
      await tx.enrollment.create({ data: { organizationId: org, customerProfileId: org, classScheduleId: org, classSessionId: org, status: 'ATTENDED' } })
      await tx.attendanceRecord.create({ data: { organizationId: org, customerProfileId: org, classSessionId: org, status: 'PRESENT', recordedBy: actor } })
    })
    Object.assign(requestState, { org, actor, authenticated: true })
    return { org, actor, outsider }
  }
  const request = (query = '') => GET(new NextRequest('http://localhost/api/analytics/reports?days=30' + query))

  it('returns the same canonical net as Revenue Intelligence and real attendance under RLS', async () => {
    const f = await fixture(), r = await request(), body = await r.json()
    expect(r.status).toBe(200); expect(r.headers.get('cache-control')).toBe('private, no-store')
    expect(body.data).toMatchObject({ totalRevenue: '60', currency: 'USD', cashReportReviewCount: 0,
      revenueBreakdown: [{ amount: '60', grossAmount: '100', refundedAmount: '40', txCount: 2 }],
      classAttendance: [{ id: f.org, booked: 1, attended: 1, fillRatePct: 20 }] })
  })
  it('exports net cash CSV with private/no-store headers', async () => {
    await fixture(); const r = await request('&format=csv&type=revenue')
    expect(r.status).toBe(200); expect(r.headers.get('content-type')).toContain('text/csv')
    expect(r.headers.get('cache-control')).toBe('private, no-store')
    expect(await r.text()).toBe('Category,Amount_USD,Percentage,Transactions\n"Hóa đơn thủ công",60,100%,2')
  })
  it('does not export an unresolved money total as CSV and keeps the reason in JSON', async () => {
    const f = await fixture()
    await db.payment.create({ data: { organizationId: f.org, invoiceId: f.org, amount: '-10', provider: 'CASH', externalTransactionId: `${f.org}_opaque`, receivedAt: new Date() } })
    const csv = await request('&format=csv&type=revenue')
    expect(csv.status).toBe(409)
    expect(await csv.json()).toMatchObject({ code: 'CASH_REPORT_RECONCILIATION_REQUIRED', reviewCount: 1 })
    expect((await (await request()).json()).data.totalRevenue).toBeNull()
  })
  it('enforces actual database membership permissions and never uses a forged studio query', async () => {
    const f = await fixture()
    requestState.actor = f.outsider
    expect((await request()).status).toBe(403)
    requestState.actor = f.actor
    const r = await request('&organizationId=another-studio')
    expect(r.status).toBe(200); expect((await r.json()).data.totalRevenue).toBe('60')
    requestState.authenticated = false
    expect((await request()).status).toBe(401)
  })
  it('neutralizes a stored formula-like class name in attendance CSV', async () => {
    await fixture(); const r = await request('&format=csv&type=classes')
    expect(r.status).toBe(200)
    expect(await r.text()).toContain('"\'=STUVIN Report Fixture",5,1,1,20%')
  })
})
