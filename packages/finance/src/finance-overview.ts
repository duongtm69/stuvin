import { Prisma } from '@stuvin/db'
import { Money } from './money.ts'
import { readTuitionRefundReturnProof } from './tuition-refund-return-compensation.ts'
import { projectMemberInvoiceCash } from './member-invoice-cash.ts'
import { readRecordedCashReport } from './recorded-cash-report.ts'
import { readVerifiedBankApplicationPaymentIds } from './bank-receipt-cash.ts'
import { readInvoiceBankReconciliations } from './invoice-bank-reconciliation.ts'

/** One caller-owned snapshot: cash over 30 days, obligations across every pending invoice. */
export async function readFinanceOverview(tx: Prisma.TransactionClient, organizationId: string) {
  const asOf = (await tx.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp()::timestamptz(3) AS now`)[0]!.now
  const from = new Date(asOf.getTime() - 30 * 86400_000)
  const [studio, invoiceCurrencies, posCurrencies, overdueCount, bankCurrencies, reviewCurrencies] = await Promise.all([
    tx.organization.findUniqueOrThrow({ where: { id: organizationId }, select: { currency: true } }),
    tx.invoice.findMany({ where: { organizationId }, distinct: ['currency'], select: { currency: true } }),
    tx.posOrder.findMany({ where: { organizationId }, distinct: ['currency'], select: { currency: true } }),
    tx.invoice.count({ where: { organizationId, status: 'PENDING', dueAt: { lt: asOf } } }),
    tx.paymentTransaction.findMany({ where: { organizationId, provider: 'SEPAY' }, distinct: ['currency'], select: { currency: true } }),
    tx.bankReceiptReview.findMany({ where: { organizationId }, distinct: ['currency'], select: { currency: true } }),
  ])
  const currencyCodes = [...new Set([studio.currency, ...invoiceCurrencies.map(r => r.currency), ...posCurrencies.map(r => r.currency), ...bankCurrencies.map(r => r.currency), ...reviewCurrencies.map(r => r.currency)])].sort()
  const groups = new Map(currencyCodes.map(currency => [currency, { amount: new Prisma.Decimal(0), pendingCount: 0, reviewCount: 0 }]))
  let cursor: string | undefined
  while (true) {
    const invoices = await tx.invoice.findMany({ where: { organizationId, status: 'PENDING', ...(cursor ? { id: { gt: cursor } } : {}) }, orderBy: { id: 'asc' }, take: 500 })
    if (!invoices.length) break
    const invoiceIds = invoices.map(r => r.id), scope = { organizationId, invoiceId: { in: invoiceIds } }
    const [payments, refunds, returns, attempts, raw, plans] = await Promise.all([
      tx.payment.findMany({ where: scope }),
      tx.refund.findMany({ where: { organizationId, payment: scope } }),
      tx.refundReturn.findMany({ where: { organizationId, refund: { payment: scope } } }),
      tx.paymentAttempt.findMany({ where: { ...scope, status: { notIn: ['FAILED', 'CANCELED'] } } }),
      tx.paymentTransaction.findMany({ where: scope }),
      tx.paymentPlan.findMany({ where: scope, include: { installments: true } }),
    ])
    const [verifiedBankApplicationPaymentIds, bank, tuitionReturns] = await Promise.all([
      readVerifiedBankApplicationPaymentIds(tx, organizationId, payments),
      readInvoiceBankReconciliations(tx, organizationId, invoices),
      readTuitionRefundReturnProof(tx, organizationId, invoiceIds),
    ])
    for (const invoice of invoices) {
      const group = groups.get(invoice.currency)!, rows = payments.filter(r => r.invoiceId === invoice.id), ids = new Set(rows.map(r => r.id))
      const refundRows = refunds.filter(r => ids.has(r.paymentId)), refundIds = new Set(refundRows.map(r => r.id))
      const cash = projectMemberInvoiceCash({ organizationId, invoiceId: invoice.id, currency: invoice.currency, payments: rows, refunds: refundRows, refundReturns: returns.filter(r => refundIds.has(r.refundId)), verifiedBankApplicationPaymentIds,
        unresolvedTuitionRefundReturnIds: tuitionReturns.resolutions.filter(row => row.invoiceId === invoice.id && row.status !== 'COMPENSATED').map(row => row.refundReturnId) })
      const remaining = invoice.amount.sub(cash.net), plan = plans.find(r => r.invoiceId === invoice.id)
      let invalid = bank.get(invoice.id)?.requiresReview || cash.requiresReview || cash.grossRefunded.gt(0) || cash.reserved.gt(0) || remaining.lt(0) || remaining.gt(invoice.amount)
        || attempts.filter(r => r.invoiceId === invoice.id).some(r => r.status !== 'SUCCEEDED' || !r.externalAttemptId || !rows.some(p => p.provider === r.provider && p.externalTransactionId === r.externalAttemptId))
        || rows.some(r => r.metadata && typeof r.metadata === 'object' && !Array.isArray(r.metadata) && typeof r.metadata.currency === 'string' && r.metadata.currency !== invoice.currency)
        || raw.filter(r => r.invoiceId === invoice.id && r.provider !== 'SEPAY').some(r => r.currency !== invoice.currency || !['EXACT', 'UNDERPAID'].includes(r.outcome) || !rows.some(p => p.provider === r.provider && p.externalTransactionId === r.externalTransactionId && p.amount.eq(r.amount)))
        || !!plan && (plan.customerProfileId !== invoice.customerProfileId || !plan.installments.reduce((sum, r) => sum.add(['WAIVED', 'CANCELLED'].includes(r.status) ? 0 : r.remainingAmount), new Prisma.Decimal(0)).eq(remaining))
      try { if (!new Money(invoice.amount, invoice.currency).isPositive()) invalid = true } catch { invalid = true }
      group.pendingCount++
      if (invalid) group.reviewCount++
      else group.amount = group.amount.add(remaining)
    }
    cursor = invoices.at(-1)!.id
  }
  const currencies = []
  for (const currency of currencyCodes) {
    const cash = await readRecordedCashReport(tx, { organizationId, currency, from, to: asOf }), group = groups.get(currency)!
    currencies.push({ currency, recordedCash: cash.net?.toFixed(4) ?? null, cashReviewCount: cash.reviewCount,
      unappliedBankBalance: cash.unappliedBankBalance?.toFixed(4) ?? null, unappliedBankCount: cash.unappliedBankCount, bankReviewCount: cash.bankReviewCount,
      outstanding: group.reviewCount ? null : group.amount.toFixed(4), pendingCount: group.pendingCount, outstandingReviewCount: group.reviewCount })
  }
  return { organizationId, from: from.toISOString(), asOf: asOf.toISOString(), basis: 'RECORDED_CASH_V1' as const, overdueCount, currencies }
}
