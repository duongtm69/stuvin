import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

/**
 * Read-only reconciliation candidates, never proof of a transfer or a repair command.
 * Keep amounts in PostgreSQL numeric/text; never reconstruct invoices from status alone.
 */
export const financialLedgerChecks = [
  {
    code: 'TUITION_REVERSAL_LEDGER_REFERENCE_MISMATCH',
    sql: `SELECT e.id,e."organizationId",e."invoiceId",e."paymentId",e."reversalOfId"
      FROM tuition_ledger_entries e LEFT JOIN tuition_ledger_entries original ON original.id=e."reversalOfId"
      WHERE e."reversalOfId" IS NOT NULL AND (original.id IS NULL
        OR original."organizationId"<>e."organizationId" OR original."invoiceId" IS DISTINCT FROM e."invoiceId"
        OR original."paymentId" IS DISTINCT FROM e."paymentId" OR original."installmentId" IS DISTINCT FROM e."installmentId")`,
  },
  {
    code: 'MEMBER_CAPTURE_WITHOUT_INVOICE_REVIEW',
    sql: `SELECT p.id, p."organizationId", p.amount::text amount, p.status::text status
      FROM payments p WHERE p.amount > 0 AND p.status IN ('COMPLETED','REFUNDED') AND p."invoiceId" IS NULL`,
  },
  {
    code: 'MEMBER_PAYMENT_INVOICE_TENANT_MISMATCH',
    sql: `SELECT p.id, p."organizationId", p."invoiceId", i."organizationId" AS "invoiceOrganizationId"
      FROM payments p JOIN invoices i ON i.id=p."invoiceId" WHERE p."organizationId"<>i."organizationId"`,
  },
  {
    code: 'MEMBER_NEGATIVE_PAYMENT_LEGACY_REVIEW',
    sql: `SELECT p.id, p."organizationId", p."invoiceId", p.amount::text amount, p.status::text status
      FROM payments p WHERE p.amount<0`,
  },
  {
    code: 'MEMBER_REFUND_CAPTURE_EVIDENCE_MISMATCH',
    sql: `SELECT r.id,r."organizationId",r."paymentId",r.amount::text amount,r.currency,r.status::text status
      FROM refunds r LEFT JOIN payments p ON p.id=r."paymentId" LEFT JOIN invoices i ON i.id=p."invoiceId"
      WHERE p.id IS NULL OR p.amount<=0 OR i.id IS NULL OR r.amount<=0
        OR r."organizationId"<>p."organizationId" OR p."organizationId"<>i."organizationId" OR r.currency<>i.currency`,
  },
  {
    code: 'MEMBER_CAPTURE_REFUND_CAP_EXCEEDED',
    sql: `SELECT p.id,p."organizationId",p.amount::text captured,
        sum(r.amount)::text "reservedAndCompleted"
      FROM payments p JOIN invoices i ON i.id=p."invoiceId" AND i."organizationId"=p."organizationId"
      JOIN refunds r ON r."paymentId"=p.id AND r.status IN ('REQUESTED','PROCESSING','SUCCEEDED')
        AND r."organizationId"=p."organizationId" AND r.currency=i.currency AND r.amount>0
      WHERE p.amount>0 GROUP BY p.id HAVING sum(r.amount)>p.amount`,
  },
  {
    code: 'MEMBER_REFUNDED_PAYMENT_REQUIRES_RECONCILIATION',
    sql: `SELECT p.id,p."organizationId",p."invoiceId",p.amount::text captured,
        coalesce(sum(r.amount) FILTER (WHERE r.status='SUCCEEDED'),0)::text "structuredCompletedRefunds"
      FROM payments p JOIN invoices i ON i.id=p."invoiceId" AND i."organizationId"=p."organizationId"
      LEFT JOIN refunds r ON r."paymentId"=p.id AND r.currency=i.currency AND r."organizationId"=p."organizationId" AND r.amount>0
      WHERE p.amount>0 AND p.status='REFUNDED' GROUP BY p.id
      HAVING coalesce(sum(r.amount) FILTER (WHERE r.status='SUCCEEDED'),0)<>p.amount`,
  },
  {
    code: 'MEMBER_PAID_INVOICE_WITHOUT_FULL_CAPTURE',
    sql: `SELECT i.id,i."organizationId",i.amount::text amount,i.currency,
        coalesce(sum(p.amount) FILTER (WHERE p.amount>0 AND p.status IN ('COMPLETED','REFUNDED')),0)::text captured
      FROM invoices i LEFT JOIN payments p ON p."invoiceId"=i.id AND p."organizationId"=i."organizationId"
      WHERE i.status='PAID' GROUP BY i.id
      HAVING coalesce(sum(p.amount) FILTER (WHERE p.amount>0 AND p.status IN ('COMPLETED','REFUNDED')),0)<i.amount`,
  },
  {
    code: 'MEMBER_REFUNDED_INVOICE_NONZERO_STRUCTURED_NET_REVIEW',
    sql: `SELECT i.id,i."organizationId",i.currency,
        coalesce(c.captured,0)::text captured,coalesce(r.completed,0)::text "structuredCompletedRefunds"
      FROM invoices i
      LEFT JOIN (SELECT p."invoiceId",sum(p.amount) captured FROM payments p JOIN invoices i ON i.id=p."invoiceId" AND i."organizationId"=p."organizationId" WHERE p.amount>0 AND p.status IN ('COMPLETED','REFUNDED') GROUP BY p."invoiceId") c ON c."invoiceId"=i.id
      LEFT JOIN (SELECT p."invoiceId",sum(r.amount) completed FROM refunds r JOIN payments p ON p.id=r."paymentId" JOIN invoices i ON i.id=p."invoiceId"
        WHERE r.status='SUCCEEDED' AND r.amount>0 AND r."organizationId"=p."organizationId" AND p."organizationId"=i."organizationId" AND r.currency=i.currency GROUP BY p."invoiceId") r ON r."invoiceId"=i.id
      WHERE i.status='REFUNDED' AND coalesce(c.captured,0)<>coalesce(r.completed,0)`,
  },
  {
    code: 'POS_COMPLETED_ORDER_INVOICE_REVIEW',
    sql: `SELECT o.id,o."organizationId",o.currency,o."totalAmount"::text total,o."paidAmount"::text "declaredPaid"
      FROM pos_orders o WHERE o.status::text IN ('COMPLETED','REFUNDED','PARTIALLY_REFUNDED') AND o."deletedAt" IS NULL
        AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i."organizationId"=o."organizationId"
          AND i."sourceType"='POS_CHECKOUT' AND i."sourceId"=o.id AND i.currency=o.currency AND i.amount=o."totalAmount")`,
  },
  {
    code: 'PLATFORM_PAYMENT_INVOICE_TENANT_OR_CURRENCY_MISMATCH',
    sql: `SELECT p.id,p."organizationId",p."invoiceId",p.currency,p.amount::text amount
      FROM platform_payments p JOIN platform_invoices i ON i.id=p."invoiceId"
      WHERE p."organizationId"<>i."organizationId" OR p.currency<>i.currency OR p.amount<=0`,
  },
  {
    code: 'PLATFORM_REFUND_CAPTURE_EVIDENCE_MISMATCH',
    sql: `SELECT r.id,p."organizationId",r."platformPaymentId",r.amount::text amount,r.currency,r.status::text status
      FROM platform_refunds r LEFT JOIN platform_payments p ON p.id=r."platformPaymentId"
      WHERE p.id IS NULL OR r.amount<=0 OR r.currency<>p.currency OR p.amount<=0`,
  },
  {
    code: 'PLATFORM_CAPTURE_REFUND_CAP_EXCEEDED',
    sql: `SELECT p.id,p."organizationId",p.amount::text captured,sum(r.amount)::text "reservedAndCompleted"
      FROM platform_payments p JOIN platform_refunds r ON r."platformPaymentId"=p.id AND r.status IN ('REQUESTED','PROCESSING','SUCCEEDED') AND r.currency=p.currency AND r.amount>0
      GROUP BY p.id HAVING sum(r.amount)>p.amount`,
  },
  {
    code: 'PLATFORM_PAID_INVOICE_WITHOUT_FULL_CAPTURE',
    sql: `SELECT i.id,i."organizationId",i.amount::text amount,i.currency,coalesce(sum(p.amount),0)::text captured
      FROM platform_invoices i LEFT JOIN platform_payments p ON p."invoiceId"=i.id AND p."organizationId"=i."organizationId" AND p.currency=i.currency AND p.amount>0
      WHERE i.status='PAID' GROUP BY i.id HAVING coalesce(sum(p.amount),0)<i.amount`,
  },
  {
    code: 'PLATFORM_REFUNDED_INVOICE_NONZERO_NET_REVIEW',
    sql: `SELECT i.id,i."organizationId",i.currency,coalesce(c.captured,0)::text captured,coalesce(r.completed,0)::text "completedRefunds"
      FROM platform_invoices i
      LEFT JOIN (SELECT p."invoiceId",sum(p.amount) captured FROM platform_payments p JOIN platform_invoices i ON i.id=p."invoiceId"
        WHERE p."organizationId"=i."organizationId" AND p.currency=i.currency AND p.amount>0 GROUP BY p."invoiceId") c ON c."invoiceId"=i.id
      LEFT JOIN (SELECT p."invoiceId",sum(r.amount) completed FROM platform_refunds r JOIN platform_payments p ON p.id=r."platformPaymentId" JOIN platform_invoices i ON i.id=p."invoiceId"
        WHERE r.status='SUCCEEDED' AND r.amount>0 AND r.currency=p.currency AND p.currency=i.currency AND p."organizationId"=i."organizationId" GROUP BY p."invoiceId") r ON r."invoiceId"=i.id
      WHERE i.status='REFUNDED' AND coalesce(c.captured,0)<>coalesce(r.completed,0)`,
  },
]

export async function auditFinancialLedger(db, { limit = 100 } = {}) {
  assert.ok(Number.isSafeInteger(limit) && limit >= 1 && limit <= 1000, 'Limit must be an integer from 1 to 1000')
  return db.$transaction(async tx => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY')
    const [snapshot] = await tx.$queryRawUnsafe("SELECT current_database() database,current_user role,current_setting('transaction_read_only') read_only,pg_current_snapshot()::text snapshot")
    assert.equal(snapshot.read_only, 'on')
    const checks = []
    for (const check of financialLedgerChecks) {
      // The outer aggregate still returns the actual total when the sample is empty.
      const [result] = await tx.$queryRawUnsafe(`WITH findings AS (${check.sql}), sample AS (SELECT * FROM findings ORDER BY id LIMIT $1)
        SELECT (SELECT count(*)::text FROM findings) count,coalesce((SELECT jsonb_agg(to_jsonb(sample)) FROM sample),'[]'::jsonb) sample`, limit)
      checks.push({ code: check.code, count: result.count, sample: result.sample, truncated: BigInt(result.count) > BigInt(limit) })
    }
    return { status: checks.some(check => check.count !== '0') ? 'RECONCILIATION_REQUIRED' : 'NO_FINDINGS_IN_IMPLEMENTED_CHECKS',
      ...snapshot, capturedAt: new Date().toISOString(), limit, checks,
      candidateOnly: true, provesExternalTransfers: false, repairsPerformed: 0, coversAllFinancialInvariants: false }
  }, { isolationLevel: 'RepeatableRead' })
}

async function main() {
  const [database, expectedOwnership, output] = process.argv.slice(2)
  assert.match(database ?? '', /^stuvin_web_gate_[a-z0-9_]+$/)
  assert.ok(expectedOwnership?.startsWith('STUVIN isolated '), 'Pass the exact ownership comment of your isolated clone')
  const url = new URL(process.env.PLATFORM_DATABASE_URL ?? '')
  assert.equal(decodeURIComponent(url.username), 'stuvin_platform_admin')
  assert.equal(url.pathname, '/stuvin_dev'); assert.equal(url.port, '5434')
  assert.ok(['localhost', '127.0.0.1'].includes(url.hostname))
  // Change the source path before constructing any Prisma client or opening a connection.
  url.pathname = '/' + database
  const { PrismaClient } = createRequire(new URL('../packages/db/package.json', import.meta.url))('@prisma/client')
  const db = new PrismaClient({ datasourceUrl: url.toString() })
  try {
    const [identity] = await db.$queryRawUnsafe("SELECT current_user role, r.rolsuper, r.rolbypassrls, shobj_description(d.oid,'pg_database') ownership FROM pg_roles r JOIN pg_database d ON d.datname=current_database() WHERE r.rolname=current_user")
    assert.equal(identity.role, 'stuvin_platform_admin'); assert.equal(identity.rolsuper, false); assert.equal(identity.rolbypassrls, true)
    assert.equal(identity.ownership, expectedOwnership)
    const report = await auditFinancialLedger(db)
    if (output) writeFileSync(output, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 })
    else process.stdout.write(JSON.stringify(report, null, 2) + '\n')
    process.exitCode = report.status === 'RECONCILIATION_REQUIRED' ? 2 : 0
  } finally { await db.$disconnect() }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    // Prisma error messages can contain input or connection details. Do not emit them.
    console.error(JSON.stringify({ status: 'AUDIT_FAILED_NO_REPAIR', type: error?.name ?? 'Unknown', code: typeof error?.code === 'string' ? error.code : null }))
    process.exitCode = 1
  })
}
