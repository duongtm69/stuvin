import { Prisma } from '@stuvin/db'

export const isBankApplicationPayment = (payment: { metadata: Prisma.JsonValue | null }) =>
  Boolean(payment.metadata && typeof payment.metadata === 'object' && !Array.isArray(payment.metadata)
    && payment.metadata.kind === 'STUVIN_BANK_APPLICATION_V1')

/** A marker is not proof. Every consumer checks the immutable journal against the actual captured receipt. */
export async function readVerifiedBankApplicationPaymentIds(tx: Prisma.TransactionClient, organizationId: string,
  payments: readonly { id: string; metadata: Prisma.JsonValue | null }[]): Promise<string[]> {
  return (await readVerifiedBankApplicationEvidence(tx, organizationId, payments)).map(row => row.paymentId)
}

/** Transaction identities let fulfillment distinguish resolved applied cash from an outstanding raw match. */
export async function readVerifiedBankApplicationEvidence(tx: Prisma.TransactionClient, organizationId: string,
  payments: readonly { id: string; metadata: Prisma.JsonValue | null }[]): Promise<Array<{ paymentId: string; transactionId: string }>> {
  const ids = payments.filter(isBankApplicationPayment).map(payment => payment.id)
  if (!ids.length) return []
  return tx.$queryRaw<Array<{ paymentId: string; transactionId: string }>>(Prisma.sql`
    WITH bank AS (${bankReceiptFactsSql(organizationId, undefined, Prisma.sql`b.id IN (
      SELECT scope."receiptId" FROM bank_receipt_applications scope
      WHERE scope."organizationId"=${organizationId} AND scope."paymentId" IN (${Prisma.join(ids)}))`)})
    SELECT x."paymentId",b."transactionId" FROM bank_receipt_applications x JOIN bank b ON b.id=x."receiptId"
    WHERE x."organizationId"=${organizationId} AND x."paymentId" IN (${Prisma.join(ids)})
      AND b.valid AND b."reviewCount"=0`)
}

/** Capture identity is immutable; application time determines the remaining balance at a report cutoff. */
export function bankReceiptFactsSql(organizationId: string, snapshot?: { to: Date; toExclusive: boolean }, receiptScope: Prisma.Sql = Prisma.sql`TRUE`) {
  const applicationTime = snapshot ? snapshot.toExclusive ? Prisma.sql`x."recordedAt"<${snapshot.to}` : Prisma.sql`x."recordedAt"<=${snapshot.to}` : Prisma.sql`TRUE`
  const applied = Prisma.sql`CASE WHEN used."applicationCount">0 THEN used."appliedAmount" WHEN p.id IS NOT NULL THEN b.amount ELSE 0::numeric END`
  return Prisma.sql`
    SELECT b.*,suggested.id AS "suggestedInvoiceId",r."paymentCode",r.outcome,
      (SELECT count(*)::int FROM bank_receipt_reviews review WHERE review."organizationId"=${organizationId} AND review."externalTransactionId"=b."externalTransactionId") AS "reviewCount",
      COALESCE((SELECT array_agg(DISTINCT review.reason ORDER BY review.reason) FROM bank_receipt_reviews review WHERE review."organizationId"=${organizationId} AND review."externalTransactionId"=b."externalTransactionId"),ARRAY[]::text[]) AS "reviewReasons",
      p.id AS "paymentId",used."applicationCount",${applied} AS "appliedAmount",b.amount-(${applied}) AS "unappliedAmount",
      CASE WHEN used."invoiceCount"=1 THEN used."invoiceId" ELSE NULL END AS "appliedInvoiceId",
      CASE WHEN cp."deletedAt" IS NULL THEN cp.id ELSE NULL END AS "customerId",
      CASE WHEN cp."deletedAt" IS NULL THEN cp."fullName" ELSE NULL END AS "customerName",
      CASE WHEN p.id IS NULL THEN 'UNAPPLIED_BANK_FUNDS'
        WHEN i."sourceType"='POS_CHECKOUT' THEN 'POS_CHECKOUT'
        WHEN i."sourceType"='PACKAGE' THEN COALESCE(o1.type::text,o2.type::text,'OTHER')
        ELSE COALESCE(i."sourceType"::text,'OTHER') END AS category,
      COALESCE(r.id IS NOT NULL AND a.id IS NOT NULL AND b.provider='SEPAY' AND b.currency='VND'
        AND b.amount>0 AND b.amount=trunc(b.amount) AND b.amount=r.amount AND b.currency=r.currency
        AND b.provider=r.provider AND b."externalTransactionId"=r."externalTransactionId" AND b."receivedAt"=r."receivedAt"
        AND b."bodyHash" ~ '^[a-f0-9]{64}$' AND b."proofHash" ~ '^[a-f0-9]{64}$' AND r."rawPayload"->>'transferType'='in'
        AND NOT EXISTS(SELECT 1 FROM bank_receipt_reviews review WHERE review."organizationId"=${organizationId} AND review."externalTransactionId"=b."externalTransactionId" AND review.reason<>'SETTLEMENT_CONFLICT')
        AND CASE WHEN used."applicationCount">0 THEN used.valid AND used."totalApplied">0 AND used."totalApplied"<=b.amount
          AND used."ownerCount"=1 AND used."originalPaymentCount"=1 AND p.id IS NOT NULL
        ELSE p.id IS NULL OR (p.amount=b.amount AND p.amount>0 AND p.status IN ('COMPLETED','REFUNDED')
          AND p.metadata->>'kind' IS DISTINCT FROM 'STUVIN_BANK_APPLICATION_V1'
          AND p."invoiceId"=r."invoiceId" AND p."posOrderId" IS NULL AND i.id IS NOT NULL AND i.currency=b.currency
          AND (i."customerProfileId" IS NULL OR cp.id IS NOT NULL)) END,false) AS valid
    FROM bank_receipts b
    LEFT JOIN payment_transactions r ON r.id=b."transactionId" AND r."organizationId"=${organizationId}
    LEFT JOIN payment_provider_accounts a ON a.id=b."providerAccountId" AND a."organizationId"=${organizationId}
    LEFT JOIN invoices suggested ON suggested.id=r."invoiceId" AND suggested."organizationId"=${organizationId}
    LEFT JOIN payments p ON p.provider=b.provider AND p."externalTransactionId"=b."externalTransactionId" AND p."organizationId"=${organizationId}
    LEFT JOIN invoices i ON i.id=p."invoiceId" AND i."organizationId"=${organizationId}
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS "applicationCount",COALESCE(sum(x.amount),0) AS "totalApplied",
        COALESCE(sum(x.amount) FILTER(WHERE ${applicationTime}),0) AS "appliedAmount",
        count(DISTINCT x."customerProfileId")::int AS "ownerCount",
        min(x."customerProfileId") FILTER(WHERE ${applicationTime}) AS "ownerId",
        count(DISTINCT x."invoiceId") FILTER(WHERE ${applicationTime})::int AS "invoiceCount",
        min(x."invoiceId") FILTER(WHERE ${applicationTime}) AS "invoiceId",
        count(*) FILTER(WHERE ap."externalTransactionId"=b."externalTransactionId")::int AS "originalPaymentCount",
        COALESCE(bool_and(COALESCE(x."receiptProofHash"=b."proofHash" AND x.currency=b.currency AND x.amount>0 AND x.amount=trunc(x.amount)
          AND ap.id IS NOT NULL AND ai.id IS NOT NULL AND ac.id IS NOT NULL AND ap.provider=b.provider AND ap.amount=x.amount
          AND ap."invoiceId"=x."invoiceId" AND ai.currency=b.currency AND ai."customerProfileId"=x."customerProfileId"
          AND ap.status IN ('COMPLETED','REFUNDED') AND ap."posOrderId" IS NULL AND ap."receivedAt"=b."receivedAt"
          AND (ap."externalTransactionId"=b."externalTransactionId" OR ap."externalTransactionId"='bank-application:'||x.id)
          AND ap.metadata->>'kind'='STUVIN_BANK_APPLICATION_V1' AND ap.metadata->>'applicationId'=x.id
          AND ap.metadata->>'receiptId'=b.id AND ap.metadata->>'receiptProofHash'=b."proofHash" AND ap.metadata->>'currency'=b.currency,false)),false) AS valid
      FROM bank_receipt_applications x
      LEFT JOIN payments ap ON ap.id=x."paymentId" AND ap."organizationId"=${organizationId}
      LEFT JOIN invoices ai ON ai.id=x."invoiceId" AND ai."organizationId"=${organizationId}
      LEFT JOIN customer_profiles ac ON ac.id=x."customerProfileId" AND ac."organizationId"=${organizationId}
      WHERE x."receiptId"=b.id AND x."organizationId"=${organizationId}
    ) used ON true
    LEFT JOIN customer_profiles cp ON cp.id=CASE WHEN used."applicationCount">0 THEN used."ownerId" ELSE i."customerProfileId" END AND cp."organizationId"=${organizationId}
    LEFT JOIN offerings o1 ON i."sourceType"='PACKAGE' AND o1.id=i."sourceId" AND o1."organizationId"=${organizationId}
    LEFT JOIN offerings o2 ON i."sourceType"='PACKAGE' AND o2.id=i."pricingSourceId" AND o2."organizationId"=${organizationId}
    WHERE b."organizationId"=${organizationId} AND (${receiptScope})`
}
/** No bank proof is inferred from an old raw row or its initial invoice match. */
export function legacyUnverifiedBankFactsSql(organizationId: string) {
  return Prisma.sql`SELECT r.id,r.currency,r."receivedAt",r."externalTransactionId" FROM payment_transactions r
    WHERE r."organizationId"=${organizationId} AND r.provider='SEPAY'
    AND NOT EXISTS(SELECT 1 FROM bank_receipts b WHERE b."organizationId"=${organizationId} AND b."transactionId"=r.id)
    AND NOT EXISTS(SELECT 1 FROM payments p WHERE p."organizationId"=${organizationId} AND p.provider=r.provider
      AND p."externalTransactionId"=r."externalTransactionId" AND p.amount=r.amount AND p.amount>0 AND p."invoiceId"=r."invoiceId")`
}
