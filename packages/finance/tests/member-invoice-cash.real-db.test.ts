/** Real PostgreSQL read-model fixtures; no provider settlement is certified here. */
import { randomUUID } from 'node:crypto'
import { beforeAll, afterAll, describe, expect } from 'vitest'
import { platformPrisma, prisma, withTenantContext } from '@stuvin/db'
import { readMemberInvoiceCashBalance } from '../src/member-invoice-cash.ts'
import { verifyPaidInvoiceBalance } from '../src/subscription/manual-plan-snapshot.ts'
import { assertIsolatedDatabase } from './helpers/assert-isolated-database.ts'
import { drainedTest } from './helpers/drained-test.ts'

assertIsolatedDatabase()

describe('member invoice cash reader with PostgreSQL tenant context', () => {
  const { it, drain, afterPending } = drainedTest()
  const prefix = `cash_projection_${randomUUID().replaceAll('-', '')}`
  const org = `${prefix}_a`, foreignOrg = `${prefix}_b`
  const invoice = `${prefix}_invoice`, foreignInvoice = `${prefix}_foreign_invoice`
  const payment = `${prefix}_capture`, returned = `${prefix}_refund`

  beforeAll(() => afterPending(async () => {
    expect(await platformPrisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_platform_admin' }])
    await platformPrisma.$transaction([
      platformPrisma.organization.createMany({ data: [org, foreignOrg].map(id => ({ id, name: 'STUVIN cash read-model fixture', slug: id })) }),
      platformPrisma.invoice.createMany({ data: [
        { id: invoice, organizationId: org, amount: 60, sourceId: invoice, sourceKey: invoice, paymentCode: invoice },
        { id: foreignInvoice, organizationId: foreignOrg, amount: 999, sourceId: foreignInvoice, sourceKey: foreignInvoice, paymentCode: foreignInvoice },
      ].map(row => ({ ...row, currency: 'USD', status: 'PAID' as const, sourceType: 'PACKAGE' as const,
        pricingSourceType: 'OFFERING_PRICE', pricingSourceId: prefix, description: 'STUVIN declared cash fixture' })) }),
      platformPrisma.payment.createMany({ data: [
        { id: payment, organizationId: org, invoiceId: invoice, amount: 100, externalTransactionId: `${prefix}:pi`,
          metadata: { stripeAccountId: prefix, providerPaymentIntentId: `${prefix}_pi` } },
        { id: `${prefix}_negative`, organizationId: org, invoiceId: invoice, amount: -40, externalTransactionId: `${prefix}:refund:re_fixture`,
          metadata: { refundId: returned, originalPaymentId: payment, stripeAccountId: prefix, currency: 'USD' } },
        { id: `${prefix}_foreign_capture`, organizationId: foreignOrg, invoiceId: foreignInvoice, amount: 999,
          externalTransactionId: `${prefix}:foreign`, metadata: { stripeAccountId: `${prefix}_foreign` } },
      ].map(row => ({ ...row, provider: 'STRIPE' as const, receivedAt: new Date('2026-10-23T00:00:00Z') })) }),
      platformPrisma.refund.createMany({ data: [
        { id: returned, organizationId: org, paymentId: payment, amount: 40, status: 'SUCCEEDED' as const,
          providerRefundId: 're_fixture', idempotencyKey: returned },
        { id: `${prefix}_pending`, organizationId: org, paymentId: payment, amount: 10, status: 'PROCESSING' as const,
          providerRefundId: null, idempotencyKey: `${prefix}_pending` },
        { id: `${prefix}_foreign_refund`, organizationId: foreignOrg, paymentId: `${prefix}_foreign_capture`, amount: 333,
          status: 'SUCCEEDED' as const, providerRefundId: 're_foreign', idempotencyKey: `${prefix}_foreign_refund` },
      ].map(row => ({ ...row, currency: 'USD', provider: 'STRIPE' as const, metadata: { stripeAccountId: prefix } })) }),
    ])
  }))

  afterAll(async () => {
    await drain()
    try {
      await platformPrisma.$transaction([
        platformPrisma.refund.deleteMany({ where: { organizationId: { in: [org, foreignOrg] } } }),
        platformPrisma.payment.deleteMany({ where: { organizationId: { in: [org, foreignOrg] } } }),
        platformPrisma.invoice.deleteMany({ where: { organizationId: { in: [org, foreignOrg] } } }),
        platformPrisma.organization.deleteMany({ where: { id: { in: [org, foreignOrg] } } }),
      ])
    } finally { await Promise.all([platformPrisma.$disconnect(), prisma.$disconnect()]) }
  })

  it('reads canonical refunds and one legacy correction without counting another studio', async () => {
    await withTenantContext(org, async tx => {
      expect(await tx.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
      const result = await readMemberInvoiceCashBalance(tx, { organizationId: org, invoiceId: invoice })
      expect([result.captured, result.refunded, result.reserved, result.net, result.availableToReserve].map(value => value.toString()))
        .toEqual(['100', '40', '10', '60', '50'])
      expect(result.recognizedLegacyAdjustments).toEqual([`${prefix}_negative`])
      expect(result.issues).toEqual([])
      const original = await tx.payment.findUniqueOrThrow({ where: { id: payment } })
      expect(original.amount.toString()).toBe('100')
      expect(original.status).toBe('COMPLETED')
    })
  })

  it('rejects a foreign invoice even when the caller supplies its correct foreign studio ID', async () => {
    await expect(withTenantContext(org, tx => readMemberInvoiceCashBalance(tx, {
      organizationId: foreignOrg, invoiceId: foreignInvoice,
    }))).rejects.toMatchObject({ code: 'INVOICE_NOT_FOUND' })
  })

  it('accepts an invoice funded exactly after returning an overpayment, including a legacy correction', async () => {
    await withTenantContext(org, async tx => {
      const paid = await verifyPaidInvoiceBalance(tx, org, invoice, '60', 'USD')
      expect(paid.id).toBe(invoice)
      expect(paid.amount.toString()).toBe('60')
    })
  })

  it('refuses an opaque negative adjustment even if ignoring it would make the invoice look funded', async () => {
    await expect(withTenantContext(org, async tx => {
      await tx.payment.update({ where: { id: `${prefix}_negative` }, data: { metadata: {} } })
      return verifyPaidInvoiceBalance(tx, org, invoice, '60', 'USD')
    })).rejects.toMatchObject({ code: 'PLAN_CHANGE_RECONCILIATION_REQUIRED', message: 'The invoice payment records require reconciliation' })
  })

  it('refuses a net underpayment after a proven refund, regardless of gross captured cash', async () => {
    await expect(withTenantContext(org, async tx => {
      await tx.invoice.update({ where: { id: invoice }, data: { amount: 61 } })
      return verifyPaidInvoiceBalance(tx, org, invoice, '61', 'USD')
    })).rejects.toMatchObject({ code: 'PLAN_CHANGE_RECONCILIATION_REQUIRED', message: 'The invoice does not have sufficient verified payment' })
  })

  it('rejects invoice and studio mismatches independently of the caller role', async () => {
    await expect(platformPrisma.$transaction(tx => readMemberInvoiceCashBalance(tx, {
      organizationId: org, invoiceId: foreignInvoice,
    }))).rejects.toMatchObject({ code: 'INVOICE_NOT_FOUND' })
  })
})
