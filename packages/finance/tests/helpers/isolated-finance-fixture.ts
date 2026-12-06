import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach } from 'vitest'
import { PrismaClient } from '@stuvin/db'
import { drainedTest } from './drained-test.ts'

/** Privileged legacy business tests, not an app-role or login certification. Owns one real fixture studio. */
export function isolatedFinanceFixture(kind: 'allocation' | 'plan' | 'dunning' | 'discount') {
  function requireClone() {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    if (!urls.every(url => ['127.0.0.1', 'localhost'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname)) || !urls.every(url => url.pathname === urls[0]!.pathname) || urls[0]!.username !== 'stuvin' || urls[1]!.username !== 'stuvin_app' || urls[2]!.username !== 'stuvin_platform_admin') throw new Error('Finance fixtures require an isolated local clone and all three database roles')
  }
  requireClone()
  const { it, drain } = drainedTest()
  const organizationId = `finance_${kind}_${randomUUID().replaceAll('-', '')}`
  const db = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL! })
  const where = { organizationId }
  async function clear() {
    requireClone()
    await db.$transaction([
      db.outboxEvent.deleteMany({ where }), db.tuitionLedgerEntry.deleteMany({ where }),
      db.paymentAllocation.deleteMany({ where }), db.paymentPlanInstallment.deleteMany({ where }),
      db.paymentPlan.deleteMany({ where }), db.refund.deleteMany({ where }),
      db.paymentAttempt.deleteMany({ where }), db.paymentTransaction.deleteMany({ where }),
      db.payment.deleteMany({ where }), db.invoiceLine.deleteMany({ where: { invoice: where } }),
      db.invoice.deleteMany({ where }), db.discount.deleteMany({ where }),
    ])
  }
  beforeAll(async () => { await db.organization.create({ data: { id: organizationId, slug: organizationId, name: 'STUVIN isolated finance fixture' } }) })
  beforeEach(clear)
  afterAll(async () => {
    try { await drain(); await clear(); await db.organization.deleteMany({ where: { id: organizationId } }) }
    finally { await db.$disconnect() }
  })
  return { db, organizationId, it }
}
