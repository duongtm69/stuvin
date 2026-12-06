import { Prisma, type BankReceipt, type TenantPrismaClient } from '@stuvin/db'
import { InvoiceRepository } from './finance.repository.ts'
import { recordBankReceiptReview } from './bank-receipt-review.ts'
import { bankReceiptFactsSql } from './bank-receipt-cash.ts'

export async function markBankReceiptSettlementReview(tx: Prisma.TransactionClient, receipt: BankReceipt, code: string) {
  return recordBankReceiptReview(tx, { organizationId: receipt.organizationId, bankReceiptId: receipt.id,
    externalTransactionId: receipt.externalTransactionId, amount: receipt.amount, currency: receipt.currency, receivedAt: receipt.receivedAt,
    proof: { providerAccountId: receipt.providerAccountId, accountVersion: receipt.accountVersion, bodyHash: receipt.bodyHash },
    reason: 'SETTLEMENT_CONFLICT', details: { code } })
}

/** Replays a receipt command under a caller-owned tenant transaction. It does not invent partial applications. */
export async function settleExactBankReceipt(tx: Prisma.TransactionClient, organizationId: string, receiptId: string, expectedProofHash: string) {
  const receipt = await tx.bankReceipt.findFirst({ where: { id: receiptId, organizationId } })
  if (!receipt || receipt.proofHash !== expectedProofHash) throw new Error('BANK_RECEIPT_COMMAND_BINDING_MISMATCH')
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`bank-ingress:SEPAY:${receipt.externalTransactionId}`},0))`
  if (await tx.bankReceiptReview.findFirst({ where: { organizationId, externalTransactionId: receipt.externalTransactionId } })) return { outcome: 'review_required' as const }
  const fact = await tx.paymentTransaction.findFirst({ where: { organizationId, id: receipt.transactionId } })
  if (!fact || fact.provider !== 'SEPAY' || fact.externalTransactionId !== receipt.externalTransactionId || !fact.amount.eq(receipt.amount)
    || fact.currency !== receipt.currency || fact.receivedAt.getTime() !== receipt.receivedAt.getTime()) throw new Error('BANK_RECEIPT_RAW_BINDING_MISMATCH')
  // Staff applications consume the same receipt under this fence. A replay never settles its full face value again.
  if (await tx.bankReceiptApplication.findFirst({ where: { organizationId, receiptId }, select: { id: true } })) {
    const [proof] = await tx.$queryRaw<Array<{ valid: boolean; reviewCount: number }>>(Prisma.sql`
      WITH bank AS (${bankReceiptFactsSql(organizationId, undefined, Prisma.sql`b.id=${receiptId}`)}) SELECT valid,"reviewCount" FROM bank WHERE id=${receiptId}`)
    if (proof?.valid && proof.reviewCount === 0) return { outcome: 'duplicate' as const }
    await markBankReceiptSettlementReview(tx, receipt, 'BANK_APPLICATION_PROOF_REQUIRES_REVIEW')
    return { outcome: 'review_required' as const }
  }
  if (fact.outcome !== 'EXACT' || !fact.invoiceId) return { outcome: 'unapplied' as const }
  const payment = await tx.payment.findFirst({ where: { organizationId, provider: 'SEPAY', externalTransactionId: receipt.externalTransactionId } })
  if (payment && payment.invoiceId === fact.invoiceId && payment.amount.eq(receipt.amount) && ['COMPLETED', 'REFUNDED'].includes(payment.status)) return { outcome: 'duplicate' as const }
  const invoice = await tx.invoice.findFirst({ where: { id: fact.invoiceId, organizationId } })
  if (payment || !invoice || invoice.status !== 'PENDING' || invoice.currency !== receipt.currency || !invoice.amount.eq(receipt.amount)
    || await tx.payment.findFirst({ where: { organizationId, invoiceId: fact.invoiceId }, select: { id: true } })) {
    await markBankReceiptSettlementReview(tx, receipt, 'EXACT_RECEIPT_REQUIRES_BALANCE_OR_INVOICE_REVIEW')
    return { outcome: 'review_required' as const }
  }
  try {
    const result = await new InvoiceRepository(tx as unknown as TenantPrismaClient).confirmPaymentAtomic(invoice.id, {
      organizationId, provider: 'SEPAY', amount: receipt.amount, externalTransactionId: receipt.externalTransactionId,
      receivedAt: receipt.receivedAt, ...(fact.providerReferenceCode ? { providerReferenceCode: fact.providerReferenceCode } : {}), metadata: fact.rawPayload,
    }, { bankReceiptId: receipt.id })
    if (!result) {
      await markBankReceiptSettlementReview(tx, receipt, 'EXACT_RECEIPT_REQUIRES_CURRENT_SETTLEMENT_REVIEW')
      return { outcome: 'review_required' as const }
    }
    return { outcome: 'paid' as const, paymentId: result.payment.id, invoiceId: invoice.id }
  } catch (error) {
    // Only pre-write authority checks can be converted into a review in this transaction.
    // SQL/domain write errors must abort settlement; the received-cash transaction already committed.
    if (error instanceof Error && ['BANK_SETTLEMENT_OTHER_COLLECTION_AUTHORITY','BANK_SETTLEMENT_INSTALLMENT_REVIEW_REQUIRED'].includes(error.message)) {
      await markBankReceiptSettlementReview(tx, receipt, error.message === 'BANK_SETTLEMENT_INSTALLMENT_REVIEW_REQUIRED' ? 'PAYMENT_PLAN_RECONCILIATION_REQUIRED' : 'OTHER_COLLECTION_AUTHORITY_REQUIRES_REVIEW')
      return { outcome: 'review_required' as const }
    }
    throw error
  }
}
