import { platformPrisma, prisma, PrismaClient } from '@stuvin/db'

export const isolatedMemberDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? ''), app = new URL(process.env.APP_DATABASE_URL ?? ''), platform = new URL(process.env.PLATFORM_DATABASE_URL ?? '')
    return process.env.TEST_USE_APP_ROLE === 'true' && admin.username === 'stuvin' && app.username === 'stuvin_app'
      && admin.pathname === app.pathname
      && admin.pathname === platform.pathname && platform.username === 'stuvin_platform_admin'
      && [admin, app, platform].every(url => ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname))
  } catch { return false }
})()

/** Fixture access and the runtime app role deliberately use separate connections. */
export function memberTestClients() {
  return {
    admin: platformPrisma,
    app: prisma,
  }
}

/** Schema-owner access is limited to DDL failure injection on an isolated local clone. */
export function memberTestSchemaClient() {
  if (!isolatedMemberDatabase) throw new Error('Schema failure injection requires an isolated local database')
  const url = new URL(process.env.DATABASE_URL!)
  url.searchParams.set('connection_limit', '1')
  return new PrismaClient({ datasources: { db: { url: url.toString() } } })
}

/** Records controlled bank facts for finalization tests; never used by application code. */
export async function recordMemberPaymentFixture(admin: PrismaClient, organizationId: string, invoiceId: string, settledAt = new Date()) {
  const invoice = await admin.invoice.findFirstOrThrow({ where: { id: invoiceId, organizationId } })
  if (!['PENDING', 'PAID'].includes(invoice.status)) throw new Error('Fixture invoice is not payable')
  if (invoice.amount.gt(0)) {
    await admin.payment.upsert({
      where: { provider_externalTransactionId: { provider: 'MANUAL', externalTransactionId: `member-proof-fixture:${invoiceId}` } },
      update: {},
      create: { organizationId, invoiceId, amount: invoice.amount, provider: 'MANUAL', externalTransactionId: `member-proof-fixture:${invoiceId}`, receivedAt: settledAt },
    })
  }
  if (invoice.status !== 'PAID' || !invoice.paidAt) await admin.invoice.update({ where: { id: invoiceId }, data: { status: 'PAID', paidAt: settledAt } })
}
