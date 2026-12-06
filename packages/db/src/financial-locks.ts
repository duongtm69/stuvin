import type { Prisma } from '@prisma/client'

type FinancialLockClient = Pick<Prisma.TransactionClient, '$queryRaw'>

/** Invoice fences net balances; payment rows are locked in ID order before refund arithmetic. */
export async function lockMemberInvoicePayments(
  tx: FinancialLockClient,
  organizationId: string,
  invoiceId: string,
): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM invoices WHERE id=${invoiceId} AND "organizationId"=${organizationId} FOR UPDATE
  `
  if (rows.length !== 1) return false
  await tx.$queryRaw`SELECT id FROM payments WHERE "invoiceId"=${invoiceId} AND "organizationId"=${organizationId} ORDER BY id FOR UPDATE`
  return true
}

/** Platform billing has separate records and never locks member-commerce tables. */
export async function lockPlatformInvoicePayments(
  tx: FinancialLockClient,
  invoiceId: string,
): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM platform_invoices WHERE id=${invoiceId} FOR UPDATE
  `
  if (rows.length !== 1) return false
  await tx.$queryRaw`SELECT id FROM platform_payments WHERE "invoiceId"=${invoiceId} ORDER BY id FOR UPDATE`
  return true
}
