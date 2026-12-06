import { Prisma, lockMemberInvoicePayments } from '@stuvin/db'
import { readMemberInvoiceCashBalance } from './member-invoice-cash.ts'
import { bankReceiptFactsSql, isBankApplicationPayment, readVerifiedBankApplicationPaymentIds } from './bank-receipt-cash.ts'

/** Read current monetary authority under the same invoice/payment fences used by refunds. */
export async function readVerifiedInvoicePaymentEvidence(tx: Prisma.TransactionClient, organizationId: string, invoiceId: string, options: { allowZero?: boolean } = {}) {
  if (!await lockMemberInvoicePayments(tx, organizationId, invoiceId)) throw new Error('PAYMENT_EVIDENCE_INVOICE_NOT_FOUND')
  const invoice = await tx.invoice.findFirstOrThrow({ where: { id: invoiceId, organizationId } })
  const review = (reason: string) => ({ invoice, reason })
  if (invoice.status !== 'PAID' || !invoice.paidAt || !invoice.amount.isFinite() || (invoice.amount.lt(0) || (invoice.amount.isZero() && !options.allowZero)) || !/^[A-Z]{3}$/.test(invoice.currency))
    return review('INVOICE_NOT_SETTLED')
  const cash = await readMemberInvoiceCashBalance(tx, { organizationId, invoiceId })
  if (cash.requiresReview || !cash.net.eq(invoice.amount) || cash.reserved.gt(0) || cash.grossRefunded.gt(0)) return review('PAYMENT_RECONCILIATION_REQUIRED')
  const payments = await tx.payment.findMany({ where: { organizationId, invoiceId } })
  if (options.allowZero && invoice.amount.isZero() && !payments.length) return { invoice, reason: null }
  if (!payments.length || payments.some(payment => !['CASH', 'MANUAL', 'SEPAY'].includes(payment.provider))) return review('UNSUPPORTED_SETTLEMENT_PROVIDER')
  const bank = payments.filter(payment => payment.provider === 'SEPAY')
  const applications = bank.filter(isBankApplicationPayment)
  const verified = new Set(await readVerifiedBankApplicationPaymentIds(tx, organizationId, applications))
  if (applications.some(payment => !verified.has(payment.id))) return review('BANK_RECEIPT_EVIDENCE_CONFLICT')
  const legacy = bank.filter(payment => !isBankApplicationPayment(payment))
  if (legacy.length) {
    const facts = await tx.$queryRaw<Array<{ paymentId: string }>>(Prisma.sql`
      WITH bank AS (${bankReceiptFactsSql(organizationId, undefined, Prisma.sql`b."externalTransactionId" IN (${Prisma.join(legacy.map(payment => payment.externalTransactionId))})`)})
      SELECT "paymentId" FROM bank WHERE valid AND "reviewCount"=0`)
    const confirmed = new Set(facts.map(fact => fact.paymentId))
    if (legacy.some(payment => !confirmed.has(payment.id))) return review('BANK_RECEIPT_EVIDENCE_CONFLICT')
  }
  return { invoice, reason: null }
}
