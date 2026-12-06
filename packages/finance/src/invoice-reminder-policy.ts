import { createHash } from 'node:crypto'
import type { Prisma } from '@stuvin/db'
import { Money } from './money.ts'
import { readMemberInvoiceCashBalance } from './member-invoice-cash.ts'
import { readInvoiceBankReconciliation } from './invoice-bank-reconciliation.ts'

export const INVOICE_REMINDER_PURPOSE = 'invoice_payment_reminder'
export class InvoiceReminderError extends Error {
  constructor(readonly code: string, readonly status: number, message: string) { super(message) }
}
const review = () => new InvoiceReminderError('INVOICE_REMINDER_REVIEW_REQUIRED', 409, 'Cần đối soát công nợ trước khi gửi nhắc thanh toán.')
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
/** Invoice lock precedes customer and journal locks, matching collection and enqueue. */
export async function readInvoiceReminderProof(tx: Prisma.TransactionClient, organizationId: string, invoiceId: string) {
  const locked = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM invoices WHERE id=${invoiceId} AND "organizationId"=${organizationId} FOR UPDATE`
  if (!locked.length) throw new InvoiceReminderError('INVOICE_NOT_FOUND', 404, 'Không tìm thấy hóa đơn trong studio.')
  const invoice = await tx.invoice.findFirstOrThrow({ where: { id: invoiceId, organizationId } })
  if (invoice.status !== 'PENDING') throw review()
  if (!invoice.customerProfileId) throw new InvoiceReminderError('INVOICE_PAYER_UNAVAILABLE', 409, 'Hóa đơn chưa liên kết người thanh toán.')
  try { if (!new Money(invoice.amount, invoice.currency).isPositive()) throw review() } catch { throw review() }
  await tx.$queryRaw`SELECT id FROM customer_profiles WHERE id=${invoice.customerProfileId} AND "organizationId"=${organizationId} FOR SHARE`
  const [payer, cash, payments, attempts, raw, studio, bank] = await Promise.all([
    tx.customerProfile.findFirst({ where: { id: invoice.customerProfileId, organizationId, deletedAt: null, archivedAt: null, status: 'ACTIVE' }, select: { id: true, fullName: true, email: true } }),
    readMemberInvoiceCashBalance(tx, { organizationId, invoiceId }),
    tx.payment.findMany({ where: { organizationId, invoiceId }, orderBy: { id: 'asc' } }),
    tx.paymentAttempt.findMany({ where: { organizationId, invoiceId, status: { notIn: ['FAILED', 'CANCELED'] } }, orderBy: { id: 'asc' } }),
    tx.paymentTransaction.findMany({ where: { organizationId, invoiceId }, orderBy: { id: 'asc' } }),
    tx.organization.findUnique({ where: { id: organizationId }, select: { name: true } }),
    readInvoiceBankReconciliation(tx, organizationId, invoiceId, invoice.paymentCode),
  ])
  if (!payer || !studio) throw new InvoiceReminderError('INVOICE_PAYER_UNAVAILABLE', 409, 'Người thanh toán trên hóa đơn hiện không thể nhận nhắc nợ.')
  if (bank.requiresReview || cash.requiresReview || cash.grossRefunded.gt(0) || cash.reserved.gt(0)
    || attempts.some(row => row.status !== 'SUCCEEDED' || !row.externalAttemptId || !payments.some(p => p.provider === row.provider && p.externalTransactionId === row.externalAttemptId))
    || payments.some(row => row.metadata && typeof row.metadata === 'object' && !Array.isArray(row.metadata) && typeof row.metadata.currency === 'string' && row.metadata.currency !== invoice.currency)
    || raw.filter(row => row.provider !== 'SEPAY').some(row => row.currency !== invoice.currency || !['EXACT', 'UNDERPAID'].includes(row.outcome) || !payments.some(p => p.provider === row.provider && p.externalTransactionId === row.externalTransactionId && p.amount.eq(row.amount)))) throw review()
  const remaining = invoice.amount.sub(cash.net)
  if (!remaining.isFinite() || remaining.lte(0) || remaining.gt(invoice.amount)) throw review()
  return { invoice, payer, studio, amount: remaining.toFixed(4),
    proofHash: digest([invoice, payer, studio, cash, payments, attempts, raw]) }
}
/** Called before the journal allocates an HTTP attempt. No stale queued debt is sent. */
export async function invoiceReminderDispatchPolicy(tx: Prisma.TransactionClient, dispatchId: string): Promise<string | null> {
  const records = await tx.auditLogBusiness.findMany({ where: { entity: 'EmailDispatch', entityId: dispatchId, action: 'INVOICE_REMINDER_QUEUED' }, take: 2 })
  const record = records[0], meta = record?.metadata
  if (records.length !== 1 || !record || !meta || typeof meta !== 'object' || Array.isArray(meta)
    || typeof meta.invoiceId !== 'string' || typeof meta.proofHash !== 'string') return 'INVOICE_REMINDER_PROOF_MISSING'
  try {
    const proof = await readInvoiceReminderProof(tx, record.organizationId, meta.invoiceId)
    const journal = await tx.emailDispatch.findFirst({ where: { id: dispatchId, organizationId: record.organizationId, purpose: INVOICE_REMINDER_PURPOSE }, select: { recipientHash: true } })
    return proof.proofHash === meta.proofHash && journal?.recipientHash === meta.recipientHash ? null : 'INVOICE_REMINDER_TERMS_CHANGED'
  } catch (error) {
    if (error instanceof InvoiceReminderError) return error.code
    throw error
  }
}
