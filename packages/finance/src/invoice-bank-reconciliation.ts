import { Prisma } from '@stuvin/db'
import { bankReceiptFactsSql } from './bank-receipt-cash.ts'

/** Pending bank facts block asking for another full payment; they are not applied Payment rows. */
export async function readInvoiceBankReconciliation(tx: Prisma.TransactionClient, organizationId: string, invoiceId: string, paymentCode: string, applyingReceiptId?: string) {
  const result = await readInvoiceBankReconciliations(tx, organizationId, [{ id: invoiceId, paymentCode }], applyingReceiptId)
  const state = result.get(invoiceId)
  if (!state) throw new Error('Invoice bank reconciliation snapshot unavailable')
  return state
}

/** Batch the same proof for roster/overview pages instead of querying once per invoice. */
export async function readInvoiceBankReconciliations(tx: Prisma.TransactionClient, organizationId: string,
  invoices: readonly { id: string; paymentCode: string }[], applyingReceiptId?: string) {
  type State = { requiresReview: boolean; pendingTransactionCount: number; reviewCaseCount: number }
  if (!invoices.length) return new Map<string, State>()
  const rows = await tx.$queryRaw<Array<{ invoiceId: string; pending: number; reviews: number }>>(Prisma.sql`
    WITH requested("targetInvoiceId","paymentCode") AS (
      VALUES ${Prisma.join(invoices.map(invoice => Prisma.sql`(${invoice.id}::text,${invoice.paymentCode}::text)`))}
    ), bank AS (${bankReceiptFactsSql(organizationId, undefined, Prisma.sql`
      EXISTS(SELECT 1 FROM payment_transactions scope JOIN requested ON scope."invoiceId"=requested."targetInvoiceId" OR scope."paymentCode"=requested."paymentCode"
        WHERE scope."organizationId"=${organizationId} AND scope.id=b."transactionId")
      OR EXISTS(SELECT 1 FROM bank_receipt_applications scope JOIN requested ON scope."invoiceId"=requested."targetInvoiceId"
        WHERE scope."organizationId"=${organizationId} AND scope."receiptId"=b.id)`)}), related AS (
      SELECT requested."targetInvoiceId",r.* FROM requested JOIN payment_transactions r ON r."organizationId"=${organizationId} AND r.provider='SEPAY'
        AND (r."invoiceId"=requested."targetInvoiceId" OR r."paymentCode"=requested."paymentCode" OR EXISTS(
          SELECT 1 FROM bank_receipt_applications x JOIN bank b ON b.id=x."receiptId"
          WHERE x."organizationId"=${organizationId} AND x."invoiceId"=requested."targetInvoiceId" AND b."transactionId"=r.id))
    ) SELECT requested."targetInvoiceId" AS "invoiceId",(SELECT count(*)::int FROM related r WHERE r."targetInvoiceId"=requested."targetInvoiceId" AND NOT EXISTS(
        SELECT 1 FROM bank b WHERE b."transactionId"=r.id AND b.valid AND b."reviewCount"=0
          AND ((b."applicationCount">0 AND b."unappliedAmount"=0)
            OR (b.id=${applyingReceiptId ?? null} AND b."unappliedAmount">0))
      ) AND NOT EXISTS(
        SELECT 1 FROM payments p JOIN invoices i ON i.id=p."invoiceId" AND i."organizationId"=${organizationId}
        WHERE p."organizationId"=${organizationId} AND p.provider=r.provider AND p."externalTransactionId"=r."externalTransactionId"
          AND p."invoiceId"=requested."targetInvoiceId" AND p."invoiceId"=r."invoiceId" AND p.amount=r.amount AND p.amount>0
          AND p.status IN ('COMPLETED','REFUNDED') AND i.currency=r.currency
          AND p.metadata->>'kind' IS DISTINCT FROM 'STUVIN_BANK_APPLICATION_V1'
      )) AS pending,
      (SELECT count(*)::int FROM bank_receipt_reviews review WHERE review."organizationId"=${organizationId}
        AND EXISTS(SELECT 1 FROM related r WHERE r."targetInvoiceId"=requested."targetInvoiceId" AND r."externalTransactionId"=review."externalTransactionId")) AS reviews
      FROM requested`)
  return new Map(rows.map(row => [row.invoiceId, { requiresReview: row.pending > 0 || row.reviews > 0,
    pendingTransactionCount: row.pending, reviewCaseCount: row.reviews }]))
}
