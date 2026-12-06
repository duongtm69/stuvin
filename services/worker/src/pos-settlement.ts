import type { PrismaClient } from '@prisma/client'
import { Prisma, createTenantDb } from '@stuvin/db'
import { PosOrderService } from '@stuvin/pos'

export interface PosSettlementStats {
  scanned: number
  completed: number
  skipped: number
  errors: number
}

export interface PosExpiryStats {
  scanned: number
  expired: number
  skipped: number
  errors: number
}

/** Find overdue unpaid POS invoices; release stock inside the tenant transaction. */
export async function expireDuePosOrders(
  discoveryDb: PrismaClient,
  options: { organizationId?: string; batchSize?: number; now?: Date } = {},
): Promise<PosExpiryStats> {
  const now = options.now ?? new Date()
  const batchSize = Math.min(Math.max(options.batchSize ?? 100, 1), 500)
  const organizationFilter = options.organizationId
    ? Prisma.sql`AND i."organizationId" = ${options.organizationId}`
    : Prisma.empty
  const candidates = await discoveryDb.$queryRaw<Array<{ organizationId: string; orderId: string }>>(
    Prisma.sql`
      SELECT i."organizationId", p.id AS "orderId"
      FROM "invoices" i
      JOIN "pos_orders" p ON p.id = i."sourceId" AND p."organizationId" = i."organizationId"
      WHERE i."sourceType" = 'POS_CHECKOUT'
        AND i.status = 'PENDING'
        AND i."dueAt" <= ${now}
        AND p.status = 'OPEN'
        AND NOT EXISTS (SELECT 1 FROM "payment_transactions" t WHERE t."invoiceId" = i.id)
        AND NOT EXISTS (SELECT 1 FROM "payments" m WHERE m."invoiceId" = i.id)
        ${organizationFilter}
      ORDER BY i."dueAt" ASC, i.id ASC
      LIMIT ${batchSize}
    `,
  )
  const stats: PosExpiryStats = { scanned: candidates.length, expired: 0, skipped: 0, errors: 0 }
  for (const candidate of candidates) {
    try {
      const service = new PosOrderService(createTenantDb(candidate.organizationId))
      if (await service.expirePendingOrder(candidate.organizationId, candidate.orderId, now)) stats.expired += 1
      else stats.skipped += 1
    } catch (error) {
      stats.errors += 1
      console.error(`[pos-expiry] Could not expire order ${candidate.orderId}`, error)
    }
  }
  return stats
}

/** Discover paid POS invoices with the platform role; settle each order with a tenant-scoped service. */
export async function settlePaidPosOrders(
  discoveryDb: PrismaClient,
  options: { organizationId?: string; batchSize?: number } = {},
): Promise<PosSettlementStats> {
  const batchSize = Math.min(Math.max(options.batchSize ?? 100, 1), 500)
  const organizationFilter = options.organizationId
    ? Prisma.sql`AND i."organizationId" = ${options.organizationId}`
    : Prisma.empty
  const candidates = await discoveryDb.$queryRaw<Array<{ organizationId: string; orderId: string }>>(
    Prisma.sql`
      SELECT i."organizationId", p.id AS "orderId"
      FROM "invoices" i
      JOIN "pos_orders" p ON p.id = i."sourceId" AND p."organizationId" = i."organizationId"
      WHERE i."sourceType" = 'POS_CHECKOUT'
        AND i.status = 'PAID'
        AND p.status = 'OPEN'
        ${organizationFilter}
      ORDER BY i."paidAt" ASC NULLS LAST, i.id ASC
      LIMIT ${batchSize}
    `,
  )
  const stats: PosSettlementStats = { scanned: candidates.length, completed: 0, skipped: 0, errors: 0 }
  for (const candidate of candidates) {
    try {
      const service = new PosOrderService(createTenantDb(candidate.organizationId))
      if (await service.settlePaidOrder(candidate.organizationId, candidate.orderId)) stats.completed += 1
      else stats.skipped += 1
    } catch (error) {
      stats.errors += 1
      console.error(`[pos-settlement] Could not settle order ${candidate.orderId}`, error)
    }
  }
  return stats
}
