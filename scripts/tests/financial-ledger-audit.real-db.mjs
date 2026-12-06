import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { auditFinancialLedger, financialLedgerChecks } from '../audit-financial-ledger-isolated.mjs'

// Intentionally inconsistent financial rows are owned PostgreSQL test fixtures only.
const database = 'stuvin_web_gate_class_review_20261022_01'
const url = new URL(process.env.PLATFORM_DATABASE_URL ?? '')
assert.equal(url.username, 'stuvin_platform_admin'); assert.equal(url.pathname, '/stuvin_dev'); assert.equal(url.port, '5434')
assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname)); url.pathname = '/' + database
const { PrismaClient } = createRequire(new URL('../../packages/db/package.json', import.meta.url))('@prisma/client')
const db = new PrismaClient({ datasourceUrl: url.toString() })
const prefix = 'ledger_audit_' + randomUUID().replaceAll('-', '')
const org = prefix + '_a', otherOrg = prefix + '_b', orgs = [org, otherOrg]
const id = suffix => prefix + '_' + suffix
const now = new Date()
const invoice = (suffix, status = 'PAID', amount = '100', sourceType = 'MANUAL', sourceId = id(suffix)) => ({
  id: id(suffix), organizationId: org, sourceType, sourceId, sourceKey: id(suffix), amount, currency: 'USD',
  description: 'STUVIN declared ledger audit fixture', pricingSourceType: 'MANUAL', pricingSourceId: id(suffix), status,
  paymentCode: id(suffix),
})
const payment = (suffix, invoiceSuffix, amount = '100', overrides = {}) => ({
  id: id(suffix), organizationId: org, invoiceId: invoiceSuffix ? id(invoiceSuffix) : null, amount, provider: 'MANUAL',
  externalTransactionId: id(suffix), status: 'COMPLETED', receivedAt: now, ...overrides,
})
const refund = (suffix, paymentSuffix, amount, status = 'SUCCEEDED', overrides = {}) => ({
  id: id(suffix), organizationId: org, paymentId: id(paymentSuffix), amount, currency: 'USD', status,
  provider: 'MANUAL', idempotencyKey: id(suffix), ...overrides,
})
let platformInvoiceSequence = 0
const platformInvoice = (suffix, status = 'PAID', amount = '100') => {
  const offset = platformInvoiceSequence++ * 60000
  return ({
  id: id(suffix), organizationId: org, subscriptionId: id('subscription'), amount, currency: 'USD', status,
  periodStart: new Date(now.getTime() - 86400_000 + offset), periodEnd: new Date(now.getTime() + offset), dueAt: now,
}) }
const platformPayment = (suffix, invoiceSuffix, overrides = {}) => ({
  id: id(suffix), organizationId: org, invoiceId: id(invoiceSuffix), amount: '100', currency: 'USD', provider: 'MANUAL', transactionRef: id(suffix), ...overrides,
})
let seeded = false
try {
  const [identity] = await db.$queryRawUnsafe("SELECT current_user role,shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()")
  assert.equal(identity.role, 'stuvin_platform_admin')
  assert.equal(identity.ownership, 'STUVIN isolated class checkout review evidence 2026-10-22; template0; class_review_20261022_01')
  await db.$transaction(async tx => {
    await tx.organization.createMany({ data: orgs.map(value => ({ id: value, slug: value, name: 'STUVIN ledger audit fixture' })) })
    await tx.invoice.createMany({ data: [
      invoice('good', 'PAID', '100000000000000.01'), invoice('legacy'), invoice('cross', 'PENDING'),
      invoice('cap'), invoice('partial_status'), invoice('underpaid', 'PAID', '120'), invoice('refunded', 'REFUNDED'),
      invoice('pos_invoice', 'PAID', '100', 'POS_CHECKOUT', id('pos_good')),
    ] })
    await tx.posOrder.createMany({ data: [
      { id: id('pos_good'), organizationId: org, orderNumber: id('pos_good'), status: 'COMPLETED', currency: 'USD', totalAmount: '100', paidAmount: '100' },
      { id: id('pos_legacy'), organizationId: org, orderNumber: id('pos_legacy'), status: 'COMPLETED', currency: 'USD', totalAmount: '20', paidAmount: '20' },
    ] })
    await tx.payment.createMany({ data: [
      payment('good_payment', 'good', '100000000000000.01'), payment('legacy_payment', 'legacy'), payment('negative', 'legacy', '-10', { status: 'REFUNDED' }),
      payment('no_invoice_a', null, '20'), payment('no_invoice_b', null, '30'), payment('cross_payment', 'cross', '100', { organizationId: otherOrg }),
      payment('cap_payment', 'cap'), payment('partial_status_payment', 'partial_status', '100', { status: 'REFUNDED' }),
      payment('underpaid_payment', 'underpaid'), payment('refunded_payment', 'refunded'),
      payment('pos_payment', 'pos_invoice', '100', { posOrderId: id('pos_good') }),
    ] })
    await tx.refund.createMany({ data: [
      refund('good_refund', 'good_payment', '0.01'),
      refund('bad_refund', 'legacy_payment', '500000', 'SUCCEEDED', { currency: 'EUR' }),
      refund('cap_reserved', 'cap_payment', '80', 'REQUESTED'), refund('cap_completed', 'cap_payment', '30'),
      refund('partial_completed', 'partial_status_payment', '20'), refund('invoice_partial_completed', 'refunded_payment', '20'),
    ] })
    await tx.tuitionLedgerEntry.createMany({ data: [
      { id: id('original_ledger'), organizationId: org, invoiceId: id('good'), paymentId: id('good_payment'), type: 'CREDIT_PAYMENT', amount: '-0.01', balanceAfter: '0', sourceType: 'AUDIT_FIXTURE', sourceId: id('original_ledger'), idempotencyKey: id('original_ledger') },
      { id: id('valid_reversal'), organizationId: org, invoiceId: id('good'), paymentId: id('good_payment'), type: 'DEBIT_REFUND', amount: '0.01', balanceAfter: '0.01', sourceType: 'AUDIT_FIXTURE', sourceId: id('valid_reversal'), idempotencyKey: id('valid_reversal'), reversalOfId: id('original_ledger') },
      { id: id('invalid_reversal'), organizationId: org, invoiceId: id('legacy'), paymentId: id('legacy_payment'), type: 'DEBIT_REFUND', amount: '1', balanceAfter: '1', sourceType: 'AUDIT_FIXTURE', sourceId: id('invalid_reversal'), idempotencyKey: id('invalid_reversal'), reversalOfId: id('not_a_ledger_entry') },
    ] })
    await tx.platformSubscription.create({ data: { id: id('subscription'), organizationId: org, planTier: 'PRO', status: 'ACTIVE', currentPeriodStart: now, currentPeriodEnd: new Date(now.getTime() + 86400_000) } })
    await tx.platformInvoice.createMany({ data: [platformInvoice('platform_good'), platformInvoice('platform_cross', 'PENDING'), platformInvoice('platform_cap'), platformInvoice('platform_underpaid', 'PAID', '120'), platformInvoice('platform_refunded', 'REFUNDED')] })
    await tx.platformPayment.createMany({ data: [
      platformPayment('platform_good_payment', 'platform_good'), platformPayment('platform_cross_payment', 'platform_cross', { organizationId: otherOrg, currency: 'EUR' }),
      platformPayment('platform_cap_payment', 'platform_cap'), platformPayment('platform_underpaid_payment', 'platform_underpaid'), platformPayment('platform_refunded_payment', 'platform_refunded'),
    ] })
    await tx.platformRefund.createMany({ data: [
      { id: id('platform_bad_refund'), platformPaymentId: id('platform_cross_payment'), amount: '500000', currency: 'USD', provider: 'MANUAL', idempotencyKey: id('platform_bad_refund') },
      { id: id('platform_cap_reserved'), platformPaymentId: id('platform_cap_payment'), amount: '80', currency: 'USD', provider: 'MANUAL', idempotencyKey: id('platform_cap_reserved'), status: 'PROCESSING' },
      { id: id('platform_cap_completed'), platformPaymentId: id('platform_cap_payment'), amount: '30', currency: 'USD', provider: 'MANUAL', idempotencyKey: id('platform_cap_completed'), status: 'SUCCEEDED' },
      { id: id('platform_partial_completed'), platformPaymentId: id('platform_refunded_payment'), amount: '20', currency: 'USD', provider: 'MANUAL', idempotencyKey: id('platform_partial_completed'), status: 'SUCCEEDED' },
    ] })
  })
  seeded = true
  await assert.rejects(db.refund.create({ data: refund('blocked_cross_tenant_refund', 'legacy_payment', '1', 'SUCCEEDED', { organizationId: otherOrg }) }),
    error => error?.code === 'P2003', 'The composite payment/organization FK must reject a cross-tenant refund')
  const report = await auditFinancialLedger(db)
  assert.equal(report.read_only, 'on'); assert.equal(report.status, 'RECONCILIATION_REQUIRED')
  const expected = new Map([
    ['TUITION_REVERSAL_LEDGER_REFERENCE_MISMATCH', 'invalid_reversal'],
    ['MEMBER_CAPTURE_WITHOUT_INVOICE_REVIEW', 'no_invoice_a'], ['MEMBER_PAYMENT_INVOICE_TENANT_MISMATCH', 'cross_payment'],
    ['MEMBER_NEGATIVE_PAYMENT_LEGACY_REVIEW', 'negative'], ['MEMBER_REFUND_CAPTURE_EVIDENCE_MISMATCH', 'bad_refund'],
    ['MEMBER_CAPTURE_REFUND_CAP_EXCEEDED', 'cap_payment'], ['MEMBER_REFUNDED_PAYMENT_REQUIRES_RECONCILIATION', 'partial_status_payment'],
    ['MEMBER_PAID_INVOICE_WITHOUT_FULL_CAPTURE', 'underpaid'], ['MEMBER_REFUNDED_INVOICE_NONZERO_STRUCTURED_NET_REVIEW', 'refunded'],
    ['POS_COMPLETED_ORDER_INVOICE_REVIEW', 'pos_legacy'], ['PLATFORM_PAYMENT_INVOICE_TENANT_OR_CURRENCY_MISMATCH', 'platform_cross_payment'],
    ['PLATFORM_REFUND_CAPTURE_EVIDENCE_MISMATCH', 'platform_bad_refund'], ['PLATFORM_CAPTURE_REFUND_CAP_EXCEEDED', 'platform_cap_payment'],
    ['PLATFORM_PAID_INVOICE_WITHOUT_FULL_CAPTURE', 'platform_underpaid'], ['PLATFORM_REFUNDED_INVOICE_NONZERO_NET_REVIEW', 'platform_refunded'],
  ])
  assert.equal(expected.size, financialLedgerChecks.length)
  for (const [code, suffix] of expected) {
    const check = report.checks.find(value => value.code === code)
    assert.ok(check?.sample.some(row => row.id === id(suffix)), 'Missing actual financial classifier: ' + code)
  }
  const validIds = ['good', 'good_payment', 'good_refund', 'pos_good', 'pos_invoice', 'pos_payment', 'platform_good', 'platform_good_payment', 'original_ledger', 'valid_reversal'].map(id)
  assert.ok(report.checks.every(check => check.sample.every(row => !validIds.includes(row.id))), 'A valid exact-money, partial-refund or POS graph was incorrectly reported')
  assert.ok(!report.checks.find(row => row.code === 'MEMBER_CAPTURE_REFUND_CAP_EXCEEDED').sample.some(row => row.id === id('legacy_payment')), 'Different tenants/currencies were added into one refund cap')
  assert.ok(!report.checks.find(row => row.code === 'PLATFORM_CAPTURE_REFUND_CAP_EXCEEDED').sample.some(row => row.id === id('platform_cross_payment')), 'Different currencies were added into one platform refund cap')
  const page = await auditFinancialLedger(db, { limit: 1 })
  const limited = page.checks.find(row => row.code === 'MEMBER_CAPTURE_WITHOUT_INVOICE_REVIEW')
  assert.equal(limited.count, '2'); assert.equal(limited.sample.length, 1); assert.equal(limited.truncated, true)
  const exact = await db.payment.findUniqueOrThrow({ where: { id: id('good_payment') } })
  assert.equal(exact.amount.toString(), '100000000000000.01')
  let rejectedWrite = false
  try {
    await auditFinancialLedger({ $transaction: (run, options) => db.$transaction(async tx => {
      const result = await run(tx)
      await tx.organization.update({ where: { id: org }, data: { name: 'STUVIN forbidden audit write' } })
      return result
    }, options) })
  } catch (error) {
    assert.match(String(error?.message), /read.only|25006/i)
    rejectedWrite = true
  }
  assert.equal(rejectedWrite, true)
  assert.equal((await db.organization.findUniqueOrThrow({ where: { id: org } })).name, 'STUVIN ledger audit fixture')
  console.log(JSON.stringify({ status: 'PASS', database, prefix, classifierAssertions: expected.size, crossTenantRefundRejectedByActualForeignKey: true, actualReadOnlyWriteRejected: true, exactMoneyUnchanged: true, boundedSampleAndActualCount: true }))
} finally {
  if (seeded) {
    await db.$transaction([
      db.platformRefund.deleteMany({ where: { platformPayment: { organizationId: { in: orgs } } } }),
      db.platformPayment.deleteMany({ where: { organizationId: { in: orgs } } }), db.platformInvoice.deleteMany({ where: { organizationId: { in: orgs } } }),
      db.platformSubscription.deleteMany({ where: { organizationId: { in: orgs } } }),
      db.tuitionLedgerEntry.deleteMany({ where: { organizationId: { in: orgs } } }),
      db.refund.deleteMany({ where: { organizationId: { in: orgs } } }), db.payment.deleteMany({ where: { organizationId: { in: orgs } } }),
      db.invoice.deleteMany({ where: { organizationId: { in: orgs } } }), db.posOrder.deleteMany({ where: { organizationId: { in: orgs } } }),
      db.organization.deleteMany({ where: { id: { in: orgs } } }),
    ])
    assert.equal(await db.organization.count({ where: { id: { in: orgs } } }), 0)
  }
  await db.$disconnect()
}
