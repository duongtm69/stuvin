import type { PrismaClient } from '@prisma/client'
import { Prisma, withTenantContext } from '@stuvin/db'

export interface CheckoutExpiryStats {
  scanned: number
  expired: number
  skipped: number
  errors: number
}

/**
 * Releases unpaid class checkout reservations only after the invoice due date.
 * The cross-tenant query discovers IDs; every business mutation uses the tenant role.
 */
export async function expireDueClassCheckouts(
  discoveryDb: PrismaClient,
  options: { organizationId?: string; batchSize?: number; now?: Date } = {},
): Promise<CheckoutExpiryStats> {
  const now = options.now ?? new Date()
  const batchSize = Math.min(Math.max(options.batchSize ?? 100, 1), 500)
  const organizationFilter = options.organizationId
    ? Prisma.sql`AND s."organizationId" = ${options.organizationId}`
    : Prisma.empty
  const candidates = await discoveryDb.$queryRaw<Array<{ id: string; organizationId: string }>>(
    Prisma.sql`
      SELECT s.id, s."organizationId"
      FROM "online_checkout_sessions" s
      JOIN "invoices" i ON i.id = s."invoiceId" AND i."organizationId" = s."organizationId"
      WHERE s."sessionType" = 'CLASS_ENROLLMENT'
        AND s.status = 'HELD'
        AND s."holdExpiresAt" <= ${now}
        AND i.status = 'PENDING'
        AND i."dueAt" <= ${now}
        AND NOT EXISTS (SELECT 1 FROM "payment_transactions" p WHERE p."invoiceId" = i.id)
        ${organizationFilter}
      ORDER BY i."dueAt" ASC, s.id ASC
      LIMIT ${batchSize}
    `,
  )

  const stats: CheckoutExpiryStats = { scanned: candidates.length, expired: 0, skipped: 0, errors: 0 }
  for (const candidate of candidates) {
    try {
      const expired = await withTenantContext(candidate.organizationId, async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`org:${candidate.organizationId}:checkout:${candidate.id}`}))`
        const session = await tx.onlineCheckoutSession.findFirst({
          where: {
            id: candidate.id,
            organizationId: candidate.organizationId,
            sessionType: 'CLASS_ENROLLMENT',
            status: 'HELD',
            holdExpiresAt: { lte: now },
          },
          select: { id: true, invoiceId: true },
        })
        if (!session?.invoiceId) return false

        const invoice = await tx.invoice.findFirst({
          where: {
            id: session.invoiceId,
            organizationId: candidate.organizationId,
            status: 'PENDING',
            dueAt: { lte: now },
          },
          select: { id: true, discountId: true },
        })
        if (!invoice) return false

        const lockedInvoice = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id FROM "invoices"
          WHERE id = ${invoice.id} AND "organizationId" = ${candidate.organizationId} AND status = 'PENDING'
          FOR UPDATE
        `
        if (lockedInvoice.length !== 1) return false

        const recordedTransfers = await tx.paymentTransaction.count({
          where: { organizationId: candidate.organizationId, invoiceId: invoice.id },
        })
        if (recordedTransfers > 0) return false

        const cancelled = await tx.invoice.updateMany({
          where: { id: invoice.id, organizationId: candidate.organizationId, status: 'PENDING', dueAt: { lte: now } },
          data: { status: 'CANCELLED' },
        })
        if (cancelled.count !== 1) return false

        const expiredSession = await tx.onlineCheckoutSession.updateMany({
          where: { id: session.id, organizationId: candidate.organizationId, status: 'HELD', holdExpiresAt: { lte: now } },
          data: { status: 'EXPIRED' },
        })
        if (expiredSession.count !== 1) {
          throw new Error(`Checkout session ${session.id} changed while expiring its invoice`)
        }

        if (invoice.discountId) {
          await tx.discount.updateMany({
            where: { id: invoice.discountId, organizationId: candidate.organizationId, uses: { gt: 0 } },
            data: { uses: { decrement: 1 }, version: { increment: 1 } },
          })
        }
        return true
      })
      if (expired) stats.expired++
      else stats.skipped++
    } catch (error) {
      stats.errors++
      console.error(`[checkout-expiry] Failed to expire checkout ${candidate.id}`, error)
    }
  }
  return stats
}
