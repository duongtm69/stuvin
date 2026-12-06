import { Prisma, prisma, type PrismaClient } from '@stuvin/db'
import { z } from 'zod'
import { bankReceiptFactsSql, legacyUnverifiedBankFactsSql } from './bank-receipt-cash.ts'

export const bankReceiptListSchema = z.object({
  status: z.enum(['ALL', 'APPLIED', 'PARTIALLY_APPLIED', 'UNAPPLIED', 'REVIEW', 'UNVERIFIED']).default('ALL'),
  search: z.string().trim().max(100).default(''),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
}).strict()
type Row = {
  id: string; bankReceiptId: string | null; transactionId: string | null; externalTransactionId: string;
  amount: Prisma.Decimal; currency: string; receivedAt: Date; recordedAt: Date | null;
  suggestedInvoiceId: string | null; appliedInvoiceId: string | null; applicationCount: number; appliedAmount: Prisma.Decimal; unappliedAmount: Prisma.Decimal; paymentId: string | null; paymentCode: string | null; outcome: string;
  status: 'APPLIED' | 'PARTIALLY_APPLIED' | 'UNAPPLIED' | 'REVIEW' | 'UNVERIFIED'; customerId: string | null; customerName: string | null;
  accountSuffix: string; gateway: string | null;
  valid: boolean; evidenceType: 'RECEIPT' | 'LEGACY' | 'REVIEW'; reviewReasons: string[];
}

/** Read authenticated receipts and explicitly unverified legacy evidence in one tenant snapshot. */
export class BankReceiptReadService {
  constructor(private readonly db: PrismaClient = prisma) {}

  async list(organizationId: string, actorId: string, raw: z.input<typeof bankReceiptListSchema>, authorize: (tx: Prisma.TransactionClient) => Promise<void>) {
    if (!organizationId || !actorId) throw new Error('Unauthorized')
    const input = bankReceiptListSchema.parse(raw)
    return this.db.$transaction(async tx => {
      await tx.$executeRaw`SELECT set_config('app.current_organization_id',${organizationId},true)`
      await authorize(tx)
      const facts = Prisma.sql`WITH bank_facts AS (${bankReceiptFactsSql(organizationId)}), legacy AS (${legacyUnverifiedBankFactsSql(organizationId)}), receipt_list AS (
        SELECT b.id,b.id AS "bankReceiptId",b."transactionId",b."externalTransactionId",b.amount,b.currency,b."receivedAt",b."recordedAt",
          b."suggestedInvoiceId",b."appliedInvoiceId",b."applicationCount",b."appliedAmount",b."unappliedAmount",b."paymentId",b."paymentCode",b.outcome::text AS outcome,b."customerId",b."customerName",
          CASE WHEN NOT b.valid OR b."reviewCount">0 THEN 'REVIEW' WHEN b."appliedAmount"=0 THEN 'UNAPPLIED' WHEN b."unappliedAmount">0 THEN 'PARTIALLY_APPLIED' ELSE 'APPLIED' END AS status,
          right(COALESCE(r."rawPayload"->>'accountNumber',r."rawPayload"->>'bankAccountNumber',''),4) AS "accountSuffix",r."rawPayload"->>'gateway' AS gateway,
          b.valid,'RECEIPT'::text AS "evidenceType",b."reviewReasons"
        FROM bank_facts b JOIN payment_transactions r ON r.id=b."transactionId" AND r."organizationId"=${organizationId}
        UNION ALL
        SELECT r.id,NULL::text,r.id,r."externalTransactionId",r.amount,r.currency,r."receivedAt",NULL::timestamp,
          i.id,NULL::text,0::integer,0::numeric,NULL::numeric,NULL::text,r."paymentCode",r.outcome::text,NULL::text,NULL::text,
          CASE WHEN EXISTS(SELECT 1 FROM bank_receipt_reviews review WHERE review."organizationId"=${organizationId} AND review."externalTransactionId"=r."externalTransactionId") THEN 'REVIEW' ELSE 'UNVERIFIED' END,
          right(COALESCE(r."rawPayload"->>'accountNumber',r."rawPayload"->>'bankAccountNumber',''),4),r."rawPayload"->>'gateway',false,'LEGACY',
          COALESCE((SELECT array_agg(DISTINCT review.reason ORDER BY review.reason) FROM bank_receipt_reviews review WHERE review."organizationId"=${organizationId} AND review."externalTransactionId"=r."externalTransactionId"),ARRAY[]::text[])
        FROM legacy l JOIN payment_transactions r ON r.id=l.id AND r."organizationId"=${organizationId}
        LEFT JOIN invoices i ON i.id=r."invoiceId" AND i."organizationId"=${organizationId}
        UNION ALL
        SELECT review.id,NULL::text,NULL::text,review."externalTransactionId",review.amount,review.currency,review."receivedAt",review."recordedAt",
          NULL::text,NULL::text,0::integer,0::numeric,NULL::numeric,NULL::text,NULL::text,'REVIEW',NULL::text,NULL::text,'REVIEW','',NULL::text,false,'REVIEW',ARRAY[review.reason]::text[]
        FROM (SELECT DISTINCT ON ("externalTransactionId") * FROM bank_receipt_reviews WHERE "organizationId"=${organizationId}
          ORDER BY "externalTransactionId","recordedAt" DESC,id DESC) review
        WHERE NOT EXISTS(SELECT 1 FROM bank_receipts b WHERE b."organizationId"=${organizationId} AND b."externalTransactionId"=review."externalTransactionId")
          AND NOT EXISTS(SELECT 1 FROM legacy l WHERE l."externalTransactionId"=review."externalTransactionId")
      )`
      const filter = Prisma.sql`(${input.status}='ALL' OR b.status=${input.status} OR (${input.status}='REVIEW' AND b.status='UNVERIFIED'))
        AND (${input.search}='' OR position(lower(${input.search}) in lower(b."externalTransactionId"))>0
          OR position(lower(${input.search}) in lower(COALESCE(b."paymentCode",'')))>0)`
      const [rows, count] = await Promise.all([
        tx.$queryRaw<Row[]>(Prisma.sql`${facts} SELECT b.* FROM receipt_list b WHERE ${filter}
          ORDER BY b."receivedAt" DESC,b.id DESC LIMIT ${input.pageSize} OFFSET ${(input.page-1)*input.pageSize}`),
        tx.$queryRaw<Array<{ count: bigint; legacy: bigint }>>(Prisma.sql`${facts} SELECT
          count(*) FILTER(WHERE ${filter}) AS count,count(*) FILTER(WHERE b."evidenceType"='LEGACY') AS legacy FROM receipt_list b`),
      ])
      const total = Number(count[0]!.count)
      return { organizationId, actorId, legacyUnverifiedCount: Number(count[0]!.legacy),
        pagination: { page: input.page, pageSize: input.pageSize, total, totalPages: Math.ceil(total/input.pageSize) },
        data: rows.map(row => ({ id: row.id, bankReceiptId: row.bankReceiptId, transactionId: row.transactionId,
          externalTransactionId: row.externalTransactionId, amount: row.amount.toFixed(4), currency: row.currency,
          receivedAt: row.receivedAt.toISOString(), recordedAt: row.recordedAt?.toISOString() ?? null,
          invoiceId: row.applicationCount > 0 ? row.appliedInvoiceId : row.suggestedInvoiceId, suggestedInvoiceId: row.suggestedInvoiceId, applicationCount: row.applicationCount, paymentId: row.paymentId, paymentCode: row.paymentCode,
          originalMatch: row.outcome, status: row.status, cashConfirmed: row.valid, evidenceType: row.evidenceType, reviewReasons: row.reviewReasons,
          appliedAmount: row.valid ? row.appliedAmount.toFixed(4) : null, unappliedAmount: row.valid ? row.unappliedAmount.toFixed(4) : null,
          customerId: row.customerId, customerName: row.customerName, accountSuffix: row.accountSuffix, gateway: row.gateway })) }
    }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, maxWait: 10000, timeout: 20000 })
  }
}
