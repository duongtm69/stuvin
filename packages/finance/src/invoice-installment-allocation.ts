import { Prisma, type Invoice, type Payment } from '@stuvin/db'
import { getCurrencyDecimals } from './money.ts'

export type InvoiceInstallmentPlan = Prisma.PaymentPlanGetPayload<{
  include: { installments: true }
}>
type InvoiceScope = Pick<Invoice, 'id' | 'organizationId' | 'customerProfileId' | 'amount' | 'currency'>

export class InvoiceInstallmentAllocationError extends Error {
  constructor() { super('INVOICE_INSTALLMENT_RECONCILIATION_REQUIRED') }
}
const invalid = () => new InvoiceInstallmentAllocationError()

/** Callers fence the invoice first. Quotes can validate the same facts without acquiring write locks. */
export async function lockInvoiceInstallmentPlan(tx: Prisma.TransactionClient, organizationId: string, invoiceId: string) {
  const pointer = await tx.paymentPlan.findFirst({ where: { organizationId, invoiceId }, select: { id: true } })
  if (!pointer) return null
  await tx.$queryRaw`SELECT id FROM payment_plans WHERE id=${pointer.id} AND "organizationId"=${organizationId} FOR UPDATE`
  await tx.$queryRaw`SELECT id FROM payment_plan_installments WHERE "planId"=${pointer.id} AND "organizationId"=${organizationId} ORDER BY id FOR UPDATE`
  return tx.paymentPlan.findFirstOrThrow({ where: { id: pointer.id, organizationId, invoiceId },
    include: { installments: { where: { organizationId }, orderBy: [{ dueAt: 'asc' }, { installmentNumber: 'asc' }] } } })
}

/** Validate the commercial schedule and persisted allocations before creating a payment or granting access. */
export async function validateInvoiceInstallmentPlan(tx: Prisma.TransactionClient, invoice: InvoiceScope, plan: InvoiceInstallmentPlan | null,
  balanceBefore: Prisma.Decimal) {
  if (!plan) return
  const precision = getCurrencyDecimals(invoice.currency)
  const validMoney = (value: Prisma.Decimal) => value.isFinite() && value.gte(0) && value.decimalPlaces() <= precision
  if (plan.organizationId !== invoice.organizationId || plan.invoiceId !== invoice.id || plan.customerProfileId !== invoice.customerProfileId
    || plan.status !== 'ACTIVE' || plan.deletedAt || !plan.installments.length || !validMoney(balanceBefore) || balanceBefore.lte(0)
    || ![plan.totalAmount, plan.depositAmount, plan.planFeeAmount, plan.discountAmount].every(validMoney)
    || !plan.totalAmount.eq(invoice.amount) || !plan.totalAmount.sub(plan.discountAmount).add(plan.planFeeAmount).eq(invoice.amount)
    || !plan.installments.reduce((sum, row) => sum.add(row.amount), new Prisma.Decimal(0)).add(plan.depositAmount).eq(invoice.amount)
    || !plan.installments.reduce((sum, row) => sum.add(row.remainingAmount), new Prisma.Decimal(0)).eq(balanceBefore)
    || plan.installments.some(row => row.organizationId !== invoice.organizationId || row.planId !== plan.id
      || !validMoney(row.amount) || !validMoney(row.remainingAmount) || row.remainingAmount.gt(row.amount) || !row.lateFee.isZero()
      || ['WAIVED', 'CANCELLED'].includes(row.status) || (row.status === 'PAID' && !row.remainingAmount.isZero()))) throw invalid()
  if (invoice.customerProfileId && !await tx.customerProfile.findFirst({ where: { id: invoice.customerProfileId,organizationId: invoice.organizationId,deletedAt: null },select: { id: true } })) throw invalid()
  const allocations = await tx.paymentAllocation.findMany({ where: { organizationId: invoice.organizationId,
    OR: [{ invoiceId: invoice.id }, { installment: { planId: plan.id } }] }, include: { payment: true } })
  if (allocations.some(row => row.invoiceId !== invoice.id || !plan.installments.some(inst => inst.id === row.installmentId)
    || !validMoney(row.amount) || row.amount.lte(0) || row.payment.organizationId !== invoice.organizationId
    || row.payment.invoiceId !== invoice.id || !['COMPLETED', 'REFUNDED'].includes(row.payment.status))) throw invalid()
  for (const installment of plan.installments) {
    const applied = allocations.filter(row => row.installmentId === installment.id).reduce((sum, row) => sum.add(row.amount), new Prisma.Decimal(0))
    if (!installment.amount.sub(applied).eq(installment.remainingAmount)) throw invalid()
  }
  for (const allocation of allocations) {
    const total = allocations.filter(row => row.paymentId === allocation.paymentId).reduce((sum, row) => sum.add(row.amount), new Prisma.Decimal(0))
    if (total.gt(allocation.payment.amount)) throw invalid()
  }
}

/** Applies already-recorded money only. The caller owns the transaction, invoice fence and payment authority. */
export async function applyInvoiceInstallmentPayment(tx: Prisma.TransactionClient, input: {
  invoice: InvoiceScope; plan: InvoiceInstallmentPlan | null; payment: Payment; balanceBefore: Prisma.Decimal;
  receivedAt: Date; commandId: string;
}) {
  const { invoice, plan, payment, balanceBefore, receivedAt, commandId } = input
  if (!plan) return
  // Never catch failures from this function inside the transaction: allocations and settlement must roll back together.
  await validateInvoiceInstallmentPlan(tx, invoice, plan, balanceBefore)
  if (payment.organizationId !== invoice.organizationId || payment.invoiceId !== invoice.id || payment.status !== 'COMPLETED'
    || payment.amount.lte(0) || payment.amount.gt(balanceBefore) || !commandId
    || await tx.paymentAllocation.findFirst({ where: { organizationId: invoice.organizationId, paymentId: payment.id } })) throw invalid()
  for (const installment of plan.installments.filter(row => row.amount.isZero() && row.remainingAmount.isZero() && row.status !== 'PAID')) {
    const updated = await tx.paymentPlanInstallment.updateMany({ where: { id: installment.id,organizationId: invoice.organizationId,version: installment.version },
      data: { status: 'PAID',paidAt: receivedAt,version: { increment: 1 } } })
    if (updated.count !== 1) throw invalid()
  }
  let remaining = payment.amount
  const installments = [...plan.installments].sort((a, b) => a.dueAt.getTime() - b.dueAt.getTime() || a.installmentNumber - b.installmentNumber)
  for (const installment of installments) {
    if (remaining.isZero()) break
    if (installment.remainingAmount.isZero()) continue
    const allocated = Prisma.Decimal.min(remaining, installment.remainingAmount), next = installment.remainingAmount.sub(allocated)
    await tx.paymentAllocation.create({ data: { organizationId: invoice.organizationId, paymentId: payment.id, invoiceId: invoice.id,
      installmentId: installment.id, amount: allocated, idempotencyKey: `${commandId}:${installment.id}` } })
    await tx.tuitionLedgerEntry.create({ data: { organizationId: invoice.organizationId, customerProfileId: invoice.customerProfileId,
      invoiceId: invoice.id, installmentId: installment.id, paymentId: payment.id, type: 'CREDIT_PAYMENT', amount: allocated.neg(), balanceAfter: next,
      sourceType: 'PAYMENT_ALLOCATION', sourceId: payment.id, idempotencyKey: `ledger:${commandId}:${installment.id}` } })
    const updated = await tx.paymentPlanInstallment.updateMany({ where: { id: installment.id, organizationId: invoice.organizationId, version: installment.version },
      data: { remainingAmount: next, status: next.isZero() ? 'PAID' : 'PARTIALLY_PAID', paidAt: next.isZero() ? receivedAt : null, version: { increment: 1 } } })
    if (updated.count !== 1) throw invalid()
    remaining = remaining.sub(allocated)
  }
  if (!remaining.isZero()) throw invalid()
  const updated = await tx.paymentPlan.updateMany({ where: { id: plan.id, organizationId: invoice.organizationId, version: plan.version, status: 'ACTIVE' },
    data: { ...(payment.amount.eq(balanceBefore) ? { status: 'COMPLETED' as const } : {}), version: { increment: 1 } } })
  if (updated.count !== 1) throw invalid()
}
