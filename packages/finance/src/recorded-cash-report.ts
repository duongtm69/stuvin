import { Prisma } from '@stuvin/db'
import { bankReceiptFactsSql, legacyUnverifiedBankFactsSql } from './bank-receipt-cash.ts'
import { getCurrencyDecimals } from './money.ts'

export interface RecordedCashReport {
  currency: string
  basis: 'RECORDED_CASH_V1'
  gross: Prisma.Decimal
  refunded: Prisma.Decimal
  returned: Prisma.Decimal
  net: Prisma.Decimal | null
  reviewCount: number
  lifetimeReviewCount: number
  unappliedBankBalance: Prisma.Decimal | null
  unappliedBankCount: number
  bankReviewCount: number
  excludedCurrencyPaymentCount: number
  excludedNonCashPaymentCount: number
  customers: Array<{ customerId: string; net: Prisma.Decimal }>
  categories: Array<{ key: string; gross: Prisma.Decimal; refunded: Prisma.Decimal; returned: Prisma.Decimal; net: Prisma.Decimal | null; transactionCount: number }>
  dailyTimeZone: string | null
  daily: Array<{ date: string; gross: Prisma.Decimal; refunded: Prisma.Decimal; returned: Prisma.Decimal; net: Prisma.Decimal | null; reviewCount: number }>
}

type ReportRow = {
  kind: string
  customerId: string | null
  gross: Prisma.Decimal
  refunded: Prisma.Decimal
  returned: Prisma.Decimal
  reviewCount: bigint
  lifetimeReviewCount: bigint
  unappliedBankBalance: Prisma.Decimal
  unappliedBankCount: bigint
  bankReviewCount: bigint
  excludedCurrencyPaymentCount: bigint
  excludedNonCashPaymentCount: bigint
  category: string | null
  transactionCount: bigint
  day: string | null
}

/** Aggregate in PostgreSQL; never replace missing evidence with a guessed currency or date.
 * The caller supplies the existing tenant transaction. This is recorded cash, not earned revenue.
 */
export async function readRecordedCashReport(
  tx: Prisma.TransactionClient,
  input: { organizationId: string; currency: string; from: Date; to: Date; toExclusive?: boolean; dailyTimeZone?: string },
): Promise<RecordedCashReport> {
  const { organizationId: org, currency, from, to } = input
  if (!org?.trim() || !/^[A-Z]{3}$/.test(currency) || !Number.isFinite(from.getTime())
    || !Number.isFinite(to.getTime()) || from > to) throw new Error('Invalid recorded cash report scope')
  const precision = getCurrencyDecimals(currency)
  const includeDaily = input.dailyTimeZone !== undefined
  const dailyTimeZone = includeDaily
    ? new Intl.DateTimeFormat('en', { timeZone: input.dailyTimeZone }).resolvedOptions().timeZone : 'UTC'
  if (includeDaily && (to.getTime() - from.getTime() > 366 * 86400_000 ||
    (dailyTimeZone !== 'UTC' && !dailyTimeZone.includes('/')))) throw new Error('Invalid daily cash report scope')
  const beforeEnd = (field: Prisma.Sql) => Prisma.sql`${field} ${input.toExclusive ? Prisma.sql`<` : Prisma.sql`<=`} ${to}`
  const rows = await tx.$queryRaw<ReportRow[]>(Prisma.sql`
    WITH payment_facts AS (
      SELECT p.*, COALESCE(i.currency, po.currency) AS currency,
        COALESCE(i."customerProfileId", po."customerId") AS "customerId",
        CASE WHEN po.id IS NOT NULL OR i."sourceType" = 'POS_CHECKOUT' THEN 'POS_CHECKOUT'
          WHEN i."sourceType" = 'PACKAGE' THEN COALESCE(o1.type::text, o2.type::text, 'OTHER')
          ELSE COALESCE(i."sourceType"::text, 'OTHER') END AS category,
        (p."invoiceId" IS NULL OR i.id IS NOT NULL)
          AND (p."posOrderId" IS NULL OR po.id IS NOT NULL)
          AND (i.id IS NOT NULL OR po.id IS NOT NULL)
          AND (p.metadata->>'kind' IS DISTINCT FROM 'STUVIN_BANK_APPLICATION_V1' OR EXISTS(
            SELECT 1 FROM bank_receipt_applications application JOIN bank_receipts receipt ON receipt.id=application."receiptId" AND receipt."organizationId"=${org}
              WHERE application."organizationId"=${org} AND application."paymentId"=p.id AND application.id=p.metadata->>'applicationId'))
          AND (i.id IS NULL OR po.id IS NULL OR (i.currency = po.currency
            AND i."sourceType" = 'POS_CHECKOUT' AND i."sourceId" = po.id
            AND (i."customerProfileId" IS NULL OR po."customerId" IS NULL OR i."customerProfileId" = po."customerId"))) AS bound
      FROM payments p
      LEFT JOIN invoices i ON i.id = p."invoiceId" AND i."organizationId" = ${org}
      LEFT JOIN pos_orders po ON po.id = p."posOrderId" AND po."organizationId" = ${org}
      LEFT JOIN offerings o1 ON i."sourceType" = 'PACKAGE' AND o1.id = i."sourceId" AND o1."organizationId" = ${org}
      LEFT JOIN offerings o2 ON i."sourceType" = 'PACKAGE' AND o2.id = i."pricingSourceId" AND o2."organizationId" = ${org}
      WHERE p."organizationId" = ${org}
    ), bank_facts AS (${bankReceiptFactsSql(org, { to, toExclusive: input.toExclusive === true })}), legacy_bank AS (${legacyUnverifiedBankFactsSql(org)}),
    bank_issue_candidates AS (
      SELECT 'bank:'||b."externalTransactionId" AS id,b."receivedAt" AS at FROM bank_facts b WHERE NOT b.valid AND b.currency=${currency}
      UNION ALL SELECT 'bank:'||"externalTransactionId","receivedAt" FROM legacy_bank WHERE currency=${currency}
      UNION ALL SELECT 'bank:'||r."externalTransactionId",NULL::timestamp FROM bank_receipt_reviews r
        WHERE r."organizationId"=${org} AND r.currency=${currency} AND r.reason<>'SETTLEMENT_CONFLICT'
    ), bank_issues AS (
      SELECT id,CASE WHEN bool_or(at IS NULL) THEN NULL::timestamp ELSE min(at) END AS at FROM bank_issue_candidates GROUP BY id
    ), bank_summary AS (
      SELECT COALESCE(SUM(b."unappliedAmount") FILTER(WHERE b.valid AND b."unappliedAmount">0 AND b.currency=${currency} AND ${beforeEnd(Prisma.sql`b."receivedAt"`)}),0) AS balance,
        count(*) FILTER(WHERE b.valid AND b."unappliedAmount">0 AND b.currency=${currency} AND ${beforeEnd(Prisma.sql`b."receivedAt"`)}) AS count,
        (SELECT count(*) FROM bank_issues WHERE at IS NULL OR ${beforeEnd(Prisma.sql`at`)}) AS reviews FROM bank_facts b
    ), bank_application_movements AS (
      SELECT b.id||':applied:'||p.category AS id,p."customerId",p.category,b."receivedAt" AS at,sum(application.amount) AS gross
      FROM bank_receipt_applications application JOIN bank_facts b ON b.id=application."receiptId" AND b.valid
      JOIN payment_facts p ON p.id=application."paymentId" AND p.bound
      WHERE application."organizationId"=${org} AND b.currency=${currency} AND ${beforeEnd(Prisma.sql`application."recordedAt"`)}
      GROUP BY b.id,p."customerId",p.category,b."receivedAt"
    ), return_facts AS (
      SELECT x.*, r."paymentId", p."customerId", p.category, p.currency AS "captureCurrency",
        COALESCE(r.status = 'SUCCEEDED' AND r.provider = 'STRIPE' AND p.provider = 'STRIPE'
          AND p.bound AND p.amount > 0 AND p.status IN ('COMPLETED','REFUNDED') AND r.amount <= p.amount
          AND x.amount = r.amount AND x.currency = r.currency AND x.currency = p.currency
          AND x.amount > 0 AND x.amount = trunc(x.amount, ${precision}::integer)
          AND x.provider = 'STRIPE' AND x."providerRefundId" = r."providerRefundId"
          AND x."providerAccountId" = r.metadata->>'stripeAccountId'
          AND x."providerAccountId" = p.metadata->>'stripeAccountId'
          AND x."recognizedAt" >= r."recognizedAt" AND r."recognizedAt" >= p."receivedAt"
          AND x."proofHash" ~ '^[a-f0-9]{64}$' AND x."balanceAmount" > 0
          AND x.evidence->>'kind' = 'STRIPE_REFUND_RETURN_V1'
          AND x.evidence->>'paymentIntentId' = p.metadata->>'providerPaymentIntentId'
          AND x.evidence->>'refundStatus' = 'failed'
          AND x.evidence->>'returnBalanceTransactionId' = x."providerBalanceTransactionId"
          AND x.evidence->>'originalBalanceTransactionId' = x."providerOriginalBalanceTransactionId", false) AS valid
      FROM refund_returns x LEFT JOIN refunds r ON r.id = x."refundId" AND r."organizationId" = ${org}
      LEFT JOIN payment_facts p ON p.id = r."paymentId"
      WHERE x."organizationId" = ${org}
    ), refund_facts AS (
      SELECT r.*, p.currency AS "captureCurrency", p."customerId", p."invoiceId", p."posOrderId",
        p.category,
        p.provider AS "captureProvider", p.metadata AS "captureMetadata", p."receivedAt" AS "capturedAt",
        COALESCE(p.bound AND p.amount > 0 AND p.status IN ('COMPLETED', 'REFUNDED')
          AND r.currency = p.currency AND r.amount > 0 AND r.amount <= p.amount AND r.amount = trunc(r.amount, ${precision}::integer)
          AND p.amount = trunc(p.amount, ${precision}::integer)
          AND (r.provider = p.provider OR (r.provider = 'CASH' AND p."posOrderId" IS NOT NULL
            AND r.metadata->>'orderId' = p."posOrderId"))
          AND (SELECT COALESCE(SUM(other.amount - COALESCE((SELECT SUM(x.amount) FROM return_facts x WHERE x."refundId" = other.id AND x.valid),0)),0) FROM refunds other
            WHERE other."organizationId" = ${org} AND other."paymentId" = p.id
              AND other.status = 'SUCCEEDED') <= p.amount
          AND (r.provider <> 'STRIPE' OR (r.metadata->>'stripeAccountId' IS NOT NULL
            AND r.metadata->>'stripeAccountId' <> '' AND r.metadata->>'stripeAccountId' = p.metadata->>'stripeAccountId'))
          AND (r."providerRefundId" IS NULL OR NOT EXISTS (
            SELECT 1 FROM refunds other WHERE other."organizationId" = ${org} AND other.id <> r.id
              AND other.provider = r.provider AND other."providerRefundId" = r."providerRefundId"
              AND other.status = 'SUCCEEDED'
              AND (r.provider <> 'STRIPE' OR other.metadata->>'stripeAccountId' = r.metadata->>'stripeAccountId')
          )), false) AS valid
      FROM refunds r LEFT JOIN payment_facts p ON p.id = r."paymentId"
      WHERE r."organizationId" = ${org} AND r.status = 'SUCCEEDED'
    ), legacy_matches AS (
      SELECT p.id AS "paymentId", r.id AS "refundId"
      FROM payment_facts p JOIN refund_facts r ON r.id = p.metadata->>'refundId'
      WHERE p.amount < 0 AND p.bound AND p.amount = -r.amount AND p.currency = r.currency
        AND p."invoiceId" IS NOT DISTINCT FROM r."invoiceId"
        AND p."posOrderId" IS NOT DISTINCT FROM r."posOrderId"
        AND p.metadata->>'originalPaymentId' = r."paymentId" AND p.metadata->>'currency' = r.currency
        AND (
          (p.provider = 'STRIPE' AND r.provider = 'STRIPE' AND p.status = 'COMPLETED'
            AND p.metadata->>'stripeAccountId' = r.metadata->>'stripeAccountId'
            AND p."externalTransactionId" = (r.metadata->>'stripeAccountId') || ':refund:' || r."providerRefundId")
          OR (p.provider = 'CASH' AND r.provider = 'CASH' AND p.status = 'REFUNDED'
            AND p."posOrderId" IS NOT NULL AND p.metadata->>'orderId' = p."posOrderId"
            AND r.metadata->>'orderId' = p."posOrderId"
            AND p."externalTransactionId" = 'pos-refund:' || r.id)
        )
    ), movements AS (
      SELECT p.id, p."customerId", p.category, p."receivedAt" AS at, p.amount AS gross, 0::numeric AS refunded, 0::numeric AS returned
      FROM payment_facts p WHERE p.amount > 0 AND p.bound AND p.currency = ${currency}
        AND p.provider <> 'GIFT_CARD' AND p.status IN ('COMPLETED','REFUNDED')
        AND p.amount = trunc(p.amount, ${precision}::integer)
        AND NOT EXISTS(SELECT 1 FROM bank_receipts b WHERE b."organizationId"=${org} AND b.provider=p.provider AND b."externalTransactionId"=p."externalTransactionId")
        AND NOT EXISTS(SELECT 1 FROM bank_receipt_applications application WHERE application."organizationId"=${org} AND application."paymentId"=p.id)
      UNION ALL
      SELECT b.id,b."customerId",b.category,b."receivedAt",b.amount,0::numeric,0::numeric
      FROM bank_facts b WHERE b.valid AND b.currency=${currency} AND b."applicationCount"=0
      UNION ALL
      SELECT b.id||':unapplied',b."customerId",'UNAPPLIED_BANK_FUNDS',b."receivedAt",b."unappliedAmount",0::numeric,0::numeric
      FROM bank_facts b WHERE b.valid AND b.currency=${currency} AND b."applicationCount">0 AND b."unappliedAmount">0
      UNION ALL
      SELECT id,"customerId",category,at,gross,0::numeric,0::numeric FROM bank_application_movements
      UNION ALL
      SELECT r.id, r."customerId", r.category, r."recognizedAt", 0::numeric, r.amount, 0::numeric
      FROM refund_facts r WHERE r.valid AND r.currency = ${currency} AND r.provider <> 'GIFT_CARD'
        AND r."recognizedAt" IS NOT NULL AND r."recognizedAt" >= r."capturedAt"
      UNION ALL
      SELECT x.id, x."customerId", x.category, x."recognizedAt", 0::numeric, 0::numeric, x.amount
      FROM return_facts x WHERE x.valid AND x.currency = ${currency}
    ), issues AS (
      SELECT p.id, p."receivedAt" AS at FROM payment_facts p
      WHERE p.provider <> 'GIFT_CARD' AND (p.currency = ${currency} OR p.currency IS NULL)
        AND (NOT p.bound OR p.currency IS NULL OR p.amount = 0
          OR p.amount <> trunc(p.amount, ${precision}::integer) OR (p.amount < 0 AND NOT EXISTS (
            SELECT 1 FROM legacy_matches m WHERE m."paymentId" = p.id
              AND (SELECT count(*) FROM legacy_matches duplicate WHERE duplicate."refundId" = m."refundId") = 1
          )))
      UNION ALL
      SELECT r.id, CASE WHEN NOT r.valid OR r."recognizedAt" < r."capturedAt" THEN NULL ELSE r."recognizedAt" END FROM refund_facts r
      WHERE r.provider <> 'GIFT_CARD' AND (r.currency = ${currency} OR r."captureCurrency" = ${currency} OR r."captureCurrency" IS NULL)
        AND (NOT r.valid OR r."recognizedAt" IS NULL OR r."recognizedAt" < r."capturedAt")
      UNION ALL
      SELECT x.id, NULL::timestamp FROM return_facts x
      WHERE NOT x.valid AND (x.currency = ${currency} OR x."captureCurrency" = ${currency} OR x."captureCurrency" IS NULL)
      UNION ALL SELECT id,at FROM bank_issues
    ), summary AS (
      SELECT COALESCE(SUM(gross) FILTER (WHERE at >= ${from} AND ${beforeEnd(Prisma.sql`at`)}),0) AS gross,
        COALESCE(SUM(refunded) FILTER (WHERE at >= ${from} AND ${beforeEnd(Prisma.sql`at`)}),0) AS refunded,
        COALESCE(SUM(returned) FILTER (WHERE at >= ${from} AND ${beforeEnd(Prisma.sql`at`)}),0) AS returned FROM movements
    ), review AS (
      SELECT count(*) FILTER(WHERE at IS NULL OR (at >= ${from} AND ${beforeEnd(Prisma.sql`at`)})) AS period,
        count(*) FILTER(WHERE at IS NULL OR ${beforeEnd(Prisma.sql`at`)}) AS lifetime FROM issues
    ), excluded_sources AS (
      SELECT p.currency,p.provider,p.amount,p."receivedAt" FROM payment_facts p
      WHERE NOT EXISTS(SELECT 1 FROM bank_receipts b WHERE b."organizationId"=${org} AND b.provider=p.provider AND b."externalTransactionId"=p."externalTransactionId")
        AND NOT EXISTS(SELECT 1 FROM bank_receipt_applications application WHERE application."organizationId"=${org} AND application."paymentId"=p.id)
      UNION ALL SELECT currency,provider,amount,"receivedAt" FROM bank_facts
    ), excluded AS (
      SELECT count(*) FILTER(WHERE p.currency IS DISTINCT FROM ${currency}) AS currency,
        count(*) FILTER(WHERE p.provider = 'GIFT_CARD' AND p.currency = ${currency}) AS noncash
      FROM excluded_sources p WHERE p.amount > 0 AND p."receivedAt" >= ${from} AND ${beforeEnd(Prisma.sql`p."receivedAt"`)}
    ), customers AS (
      SELECT m."customerId", SUM(m.gross) AS gross, SUM(m.refunded) AS refunded, SUM(m.returned) AS returned
      FROM movements m JOIN customer_profiles cp ON cp.id = m."customerId"
        AND cp."organizationId" = ${org} AND cp."deletedAt" IS NULL
      WHERE ${beforeEnd(Prisma.sql`m.at`)} GROUP BY m."customerId"
      ORDER BY SUM(m.gross - m.refunded + m.returned) DESC, m."customerId" LIMIT 10
    ), categories AS (
      SELECT category, SUM(gross) AS gross, SUM(refunded) AS refunded, SUM(returned) AS returned, count(*) AS transactions
      FROM movements WHERE at >= ${from} AND ${beforeEnd(Prisma.sql`at`)} GROUP BY category
    ), day_keys AS (
      SELECT day::date AS day FROM generate_series(
        date_trunc('day', (${from}::timestamp AT TIME ZONE 'UTC') AT TIME ZONE ${dailyTimeZone}),
        date_trunc('day', (${to}::timestamp AT TIME ZONE 'UTC') AT TIME ZONE ${dailyTimeZone}), interval '1 day'
      ) days(day)
      WHERE ${includeDaily} AND (${from} <> ${to} OR NOT ${input.toExclusive === true})
        AND ${beforeEnd(Prisma.sql`((day AT TIME ZONE ${dailyTimeZone}) AT TIME ZONE 'UTC')`)}
    ), day_cash AS (
      SELECT d.day, COALESCE(sum(m.gross),0) AS gross, COALESCE(sum(m.refunded),0) AS refunded, COALESCE(sum(m.returned),0) AS returned
      FROM day_keys d LEFT JOIN movements m ON m.at >= ${from} AND ${beforeEnd(Prisma.sql`m.at`)}
        AND ((m.at AT TIME ZONE 'UTC') AT TIME ZONE ${dailyTimeZone})::date = d.day GROUP BY d.day
    ), day_review AS (
      SELECT d.day, count(i.id) AS count FROM day_keys d LEFT JOIN issues i ON i.at IS NULL
        OR (i.at >= ${from} AND ${beforeEnd(Prisma.sql`i.at`)}
          AND ((i.at AT TIME ZONE 'UTC') AT TIME ZONE ${dailyTimeZone})::date = d.day) GROUP BY d.day
    )
    SELECT 'SUMMARY'::text AS kind, NULL::text AS "customerId", s.gross, s.refunded, s.returned,
      r.period AS "reviewCount", r.lifetime AS "lifetimeReviewCount",
      bs.balance AS "unappliedBankBalance",bs.count AS "unappliedBankCount",bs.reviews AS "bankReviewCount",
      e.currency AS "excludedCurrencyPaymentCount", e.noncash AS "excludedNonCashPaymentCount",
      NULL::text AS category, 0::bigint AS "transactionCount", NULL::text AS day
    FROM summary s CROSS JOIN review r CROSS JOIN excluded e CROSS JOIN bank_summary bs
    UNION ALL
    SELECT 'CUSTOMER', c."customerId", c.gross, c.refunded, c.returned, 0::bigint, 0::bigint, 0::numeric, 0::bigint, 0::bigint, 0::bigint, 0::bigint, NULL::text, 0::bigint, NULL::text FROM customers c
    UNION ALL
    SELECT 'CATEGORY', NULL::text, c.gross, c.refunded, c.returned, 0::bigint, 0::bigint, 0::numeric, 0::bigint, 0::bigint, 0::bigint, 0::bigint, c.category, c.transactions, NULL::text FROM categories c
    UNION ALL
    SELECT 'DAY', NULL::text, c.gross, c.refunded, c.returned, r.count, 0::bigint, 0::numeric, 0::bigint, 0::bigint, 0::bigint, 0::bigint, NULL::text, 0::bigint, to_char(c.day,'YYYY-MM-DD')
    FROM day_cash c JOIN day_review r ON r.day = c.day
  `)
  const summary = rows.find(row => row.kind === 'SUMMARY')
  if (!summary) throw new Error('Recorded cash summary is unavailable')
  const reviewCount = Number(summary.reviewCount), lifetimeReviewCount = Number(summary.lifetimeReviewCount)
  return {
    currency, basis: 'RECORDED_CASH_V1', unappliedBankBalance: Number(summary.bankReviewCount) ? null : summary.unappliedBankBalance, unappliedBankCount: Number(summary.unappliedBankCount), bankReviewCount: Number(summary.bankReviewCount), gross: summary.gross, refunded: summary.refunded, returned: summary.returned,
    dailyTimeZone: includeDaily ? dailyTimeZone : null,
    daily: rows.filter(row => row.kind === 'DAY' && row.day !== null).map(row => ({
      date: row.day!, gross: row.gross, refunded: row.refunded, returned: row.returned,
      net: Number(row.reviewCount) ? null : row.gross.sub(row.refunded).add(row.returned), reviewCount: Number(row.reviewCount),
    })).sort((a, b) => a.date.localeCompare(b.date)),
    net: reviewCount ? null : summary.gross.sub(summary.refunded).add(summary.returned), reviewCount, lifetimeReviewCount,
    excludedCurrencyPaymentCount: Number(summary.excludedCurrencyPaymentCount),
    excludedNonCashPaymentCount: Number(summary.excludedNonCashPaymentCount),
    categories: rows.filter(row => row.kind === 'CATEGORY' && row.category !== null).map(row => ({
      key: row.category!, gross: row.gross, refunded: row.refunded, returned: row.returned,
      net: reviewCount ? null : row.gross.sub(row.refunded).add(row.returned), transactionCount: Number(row.transactionCount),
    })).sort((a, b) => b.gross.sub(b.refunded).add(b.returned).comparedTo(a.gross.sub(a.refunded).add(a.returned)) || a.key.localeCompare(b.key)),
    customers: lifetimeReviewCount ? [] : rows.filter(row => row.kind === 'CUSTOMER' && row.customerId !== null)
      .map(row => ({ customerId: row.customerId!, net: row.gross.sub(row.refunded).add(row.returned) }))
      .sort((a, b) => b.net.comparedTo(a.net) || a.customerId.localeCompare(b.customerId)),
  }
}
