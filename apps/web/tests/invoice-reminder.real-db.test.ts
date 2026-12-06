/** Actual app-role PostgreSQL and encrypted journal with a declared loopback HTTP provider fixture. */
import { randomUUID } from 'node:crypto'
import { beforeAll, afterAll, describe, expect, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, prisma } from '@stuvin/db'
import { EmailJournal } from '@stuvin/notification'
import { invoiceReminderDispatchPolicy } from '@stuvin/finance'
import { assertIsolatedDatabase } from './helpers/isolated-database'
import { withFinanceAuditFault } from './helpers/finance-audit-fault'
import { drainedTest } from './helpers/drained-test'
import { emailDeliveryFixture } from './helpers/email-delivery-fixture'
const state = vi.hoisted(() => ({ org: '', actor: '', authenticated: true }))
vi.mock('next/headers', () => ({ headers: async () => new Headers() }))
vi.mock('@/lib/tenant', () => ({ requireTenant: async () => ({ organizationId: state.org }) }))
vi.mock('@stuvin/auth', async original => ({ ...(await original<typeof import('@stuvin/auth')>()),
  auth: { api: { getSession: async () => state.authenticated ? { user: { id: state.actor } } : null } },
}))
import { createInvoiceReminderRoute } from '../lib/invoice-reminder-api'

describe('Invoice payment reminders: debt, payer, durable intent and dispatch-time policy', () => {
  const { it, drain, track } = drainedTest(), prefix = `reminder_${randomUUID().replaceAll('-', '')}`
  const mail = emailDeliveryFixture('invoice_reminder'), organizations: string[] = [], users: string[] = []
  const route = createInvoiceReminderRoute(() => mail.runtime)
  let db: PrismaClient, allowed = false, mailReady = false, sequence = 0
  beforeAll(() => track((async () => {
    assertIsolatedDatabase(); db = new PrismaClient({ datasourceUrl: process.env.PLATFORM_DATABASE_URL! })
    expect((await db.$queryRaw<Array<{ ownership: string | null }>>`SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()`)[0]?.ownership).toMatch(/^STUVIN isolated /)
    allowed = true
    await mail.setup(); mailReady = true
    mail.runtime.journal = new EmailJournal(mail.runtime.keys, prisma, invoiceReminderDispatchPolicy)
  })()))
  afterAll(async () => {
    await drain(); if (!db) return
    try { if (allowed) await db.$transaction(async tx => {
      const where = { organizationId: { in: organizations } }
      await tx.emailDispatch.deleteMany({ where }); await tx.auditLogBusiness.deleteMany({ where })
      await tx.refund.deleteMany({ where }); await tx.paymentAttempt.deleteMany({ where }); await tx.paymentTransaction.deleteMany({ where }); await tx.payment.deleteMany({ where })
      await tx.invoice.deleteMany({ where }); await tx.customerProfile.deleteMany({ where }); await tx.membership.deleteMany({ where })
      await tx.organization.deleteMany({ where: { id: { in: organizations } } }); await tx.user.deleteMany({ where: { id: { in: users } } })
    }); if (mailReady) await mail.cleanup() } finally { await db.$disconnect() }
  })
  async function fixture() {
    expect(allowed).toBe(true)
    mail.setMode('accept')
    const org = `${prefix}_${sequence++}`, actor = `${org}_actor`
    organizations.push(org); users.push(actor)
    const invoice = await db.$transaction(async tx => {
      await tx.organization.create({ data: { id: org, slug: org, name: 'STUVIN reminder fixture', currency: 'USD' } })
      await tx.user.create({ data: { id: actor, email: `${actor}@example.invalid`, name: 'STUVIN reminder actor fixture' } })
      await tx.membership.create({ data: { organizationId: org, userId: actor, role: 'ADMIN' } })
      await tx.customerProfile.create({ data: { id: org, organizationId: org, fullName: 'STUVIN invoice payer fixture', email: `${org}@example.invalid` } })
      return tx.invoice.create({ data: { organizationId: org, customerProfileId: org, sourceType: 'MANUAL', sourceId: org, sourceKey: org, pricingSourceType: 'MANUAL', pricingSourceId: org, amount: '100', currency: 'USD', description: 'STUVIN reminder invoice fixture', paymentCode: org } })
    })
    Object.assign(state, { org, actor, authenticated: true }); return { org, actor, invoice, scope: { kind: 'TENANT' as const, organizationId: org } }
  }
  async function queue(f: Awaited<ReturnType<typeof fixture>>, commandKey = randomUUID(), invoiceId = f.invoice.id) {
    const response = await route(new NextRequest('http://localhost/api/finance/invoices/reminders', { method: 'POST', headers: { origin: 'http://localhost', 'content-type': 'application/json', 'idempotency-key': commandKey }, body: JSON.stringify({ invoiceId, commandKey, action: 'SEND_REMINDER', confirmed: true }) }))
    return { response, result: await response.json(), commandKey }
  }
  it('commits encrypted content and audit before HTTP; provider acceptance remains distinct from delivery', async () => {
    const f = await fixture(), before = mail.wire.length, queued = await queue(f)
    expect(queued.response.status).toBe(202)
    expect(queued.result).toMatchObject({ status: 'PENDING', deliveryConfirmed: false })
    expect(mail.wire.length).toBe(before)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org, entityId: queued.result.logId, action: 'INVOICE_REMINDER_QUEUED' } })).toBe(1)
    const persisted = await db.emailDispatch.findUniqueOrThrow({ where: { id: queued.result.logId } })
    expect(persisted.payloadCiphertext).not.toContain(f.org)
    const { processEmailJournalJob } = await import('../../../services/worker/src/email-journal.worker')
    const sweep = await processEmailJournalJob({ batchSize: 100 }, { db, appDb: prisma, runtime: () => ({ journal: mail.runtime.journal, transport: mail.runtime.transport! }) })
    expect(sweep).toMatchObject({ scanned: 1, accepted: 1, failures: 0 })
    expect((await db.emailDispatch.findUniqueOrThrow({ where: { id: queued.result.logId } })).state).toBe('SENT')
    expect(mail.wire.at(-1)).toMatchObject({ committed: true, body: { to: [`${f.org}@example.invalid`] } })
    expect(mail.wire.at(-1)?.body.text).toContain('100.0000 USD')
    const replay = await queue(f, queued.commandKey)
    expect(replay.result).toMatchObject({ status: 'SENT', logId: queued.result.logId, deliveryConfirmed: false })
    expect(mail.wire.length).toBe(before + 1)
    expect((await queue(f)).result.code).toBe('INVOICE_REMINDER_COOLDOWN')
  })
  it('24 simultaneous retries create one encrypted command and one audit record', async () => {
    const f = await fixture(), key = randomUUID()
    const results = await Promise.all(Array.from({ length: 24 }, () => queue(f, key)))
    expect(results.every(r => r.response.status === 202)).toBe(true)
    expect(new Set(results.map(r => r.result.logId)).size).toBe(1)
    expect(await db.emailDispatch.count({ where: { organizationId: f.org } })).toBe(1)
    expect(await db.auditLogBusiness.count({ where: { organizationId: f.org } })).toBe(1)
    const other = await queue(f)
    expect(other.response.status).toBe(409)
    expect(other.result.code).toBe('INVOICE_REMINDER_DELIVERY_REVIEW_REQUIRED')
  })
  it('uses the unpaid ledger remainder rather than the invoice face value', async () => {
    const f = await fixture()
    await db.payment.create({ data: { organizationId: f.org, invoiceId: f.invoice.id, provider: 'CASH', receivedAt: new Date(), externalTransactionId: `${f.org}_partial`, amount: '40', metadata: { currency: 'USD' } } })
    const queued = await queue(f)
    expect(queued.response.status).toBe(202)
    await mail.runtime.journal.dispatch(f.scope, queued.result.logId, mail.runtime.transport!)
    expect(mail.wire.at(-1)?.body.text).toContain('60.0000 USD')
  })
  it('cancels queued content after payment, without allocating an HTTP attempt', async () => {
    const f = await fixture(), queued = await queue(f), before = mail.wire.length
    await db.invoice.update({ where: { id: f.invoice.id }, data: { status: 'PAID', paidAt: new Date() } })
    const result = await mail.runtime.journal.dispatch(f.scope, queued.result.logId, mail.runtime.transport!)
    expect(result.state).toBe('CANCELLED'); expect(mail.wire.length).toBe(before)
    expect(await db.emailDispatchAttempt.count({ where: { dispatchId: queued.result.logId } })).toBe(0)
  })
  it('cancels queued content after partial payment, contact change or payer archival', async () => {
    for (const change of ['payment', 'email', 'archive']) {
      const f = await fixture(), queued = await queue(f), before = mail.wire.length
      if (change === 'payment') await db.payment.create({ data: { organizationId: f.org, invoiceId: f.invoice.id, amount: '10', provider: 'CASH', receivedAt: new Date(), externalTransactionId: f.org } })
      else await db.customerProfile.update({ where: { id: f.org }, data: change === 'email' ? { email: 'changed@example.invalid' } : { archivedAt: new Date() } })
      expect((await mail.runtime.journal.dispatch(f.scope, queued.result.logId, mail.runtime.transport!)).state).toBe('CANCELLED')
      expect(mail.wire.length).toBe(before)
    }
  })
  it('cannot bypass the business policy with a generic journal instance', async () => {
    const f = await fixture(), queued = await queue(f), before = mail.wire.length
    await expect(new EmailJournal(mail.runtime.keys).dispatch(f.scope, queued.result.logId, mail.runtime.transport!)).rejects.toMatchObject({ code: 'EMAIL_INVOICE_REMINDER_POLICY_REQUIRED' })
    expect(mail.wire.length).toBe(before)
    expect(await db.emailDispatchAttempt.count({ where: { dispatchId: queued.result.logId } })).toBe(0)
  })
  it('retains UNKNOWN after a dropped response and does not send again on retry', async () => {
    const f = await fixture(), queued = await queue(f), before = mail.wire.length
    mail.setMode('drop')
    expect((await mail.runtime.journal.dispatch(f.scope, queued.result.logId, mail.runtime.transport!)).state).toBe('UNKNOWN')
    expect((await queue(f, queued.commandKey)).result.status).toBe('UNKNOWN')
    await db.auditLogBusiness.updateMany({ where: { entityId: queued.result.logId }, data: { createdAt: new Date(Date.now() - 2 * 86400_000) } })
    expect((await queue(f)).result.code).toBe('INVOICE_REMINDER_DELIVERY_REVIEW_REQUIRED')
    expect((await mail.runtime.journal.dispatch(f.scope, queued.result.logId, mail.runtime.transport!)).state).toBe('UNKNOWN')
    expect(mail.wire.length).toBe(before + 1)
  })
  it('does not queue a paid, fully received or unresolved-provider invoice', async () => {
    for (const kind of ['paid', 'received', 'provider']) {
      const f = await fixture()
      if (kind === 'paid') await db.invoice.update({ where: { id: f.invoice.id }, data: { status: 'PAID' } })
      if (kind === 'received') await db.payment.create({ data: { organizationId: f.org, invoiceId: f.invoice.id, amount: '100', provider: 'CASH', receivedAt: new Date(), externalTransactionId: f.org } })
      if (kind === 'provider') await db.paymentAttempt.create({ data: { organizationId: f.org, invoiceId: f.invoice.id, domain: 'MEMBER_COMMERCE', provider: 'STRIPE', status: 'PENDING', amount: '100', currency: 'USD', idempotencyKey: f.org } })
      expect((await queue(f)).response.status).toBe(409)
      expect(await db.emailDispatch.count({ where: { organizationId: f.org } })).toBe(0)
    }
  })
  it('does not leak foreign invoices or fall back to another contact when payer email is missing', async () => {
    const foreign = await fixture(), f = await fixture()
    expect((await queue(f, randomUUID(), foreign.invoice.id)).response.status).toBe(404)
    await db.customerProfile.update({ where: { id: f.org }, data: { email: null } })
    expect((await queue(f)).result.code).toBe('INVOICE_PAYER_EMAIL_REQUIRED')
    expect(await db.emailDispatch.count({ where: { organizationId: f.org } })).toBe(0)
  })
  it('checks actual permission on replay and rejects one key for another invoice', async () => {
    const f = await fixture(), queued = await queue(f)
    expect((await queue(f, queued.commandKey, 'missing_invoice')).result.code).toBe('INVOICE_REMINDER_COMMAND_CONFLICT')
    await db.membership.deleteMany({ where: { organizationId: f.org, userId: f.actor } })
    expect((await queue(f, queued.commandKey)).response.status).toBe(403)
    expect((await queue(f)).response.status).toBe(403)
  })
  it('does not leave an orphan encrypted command when audit is rejected inside the same transaction', async () => {
    const f = await fixture(), key = randomUUID(), before = mail.wire.length
    await withFinanceAuditFault(f.org, async () => {
      expect((await queue(f, key)).response.status).toBe(500)
      expect(await db.emailDispatch.count({ where: { organizationId: f.org } })).toBe(0)
    })
    expect(mail.wire.length).toBe(before)
    expect((await queue(f, key)).response.status).toBe(202)
    expect(await db.emailDispatch.count({ where: { organizationId: f.org } })).toBe(1)
  })

})
