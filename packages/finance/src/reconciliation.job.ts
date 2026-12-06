/**
 * reconciliation.job.ts — Finance reconciliation fallback for event durability
 *
 * Policy Rules (Review Gate Requirements):
 * 1. Legacy Enrollment Policy (Policy B):
 *    - If enrollment.enrollmentFeeAmountSnapshot is null (legacy enrollment created prior to migration 0009),
 *      ReconciliationJob MUST NOT fall back to live ClassSchedule price.
 *    - It logs [reconcile] REVIEW_REQUIRED and skips invoice creation to prevent incorrect billing.
 *
 * 2. Strict Tenant Scoped Batch Processing:
 *    - Reconciles tenant-by-tenant. Each organization is processed using a dedicated
 *      tenant-scoped InvoiceRepository created with createTenantDb(orgId).
 *    - Cross-tenant reads or writes are impossible.
 */

import { PrismaClient, Prisma } from '@prisma/client'
import type { InvoiceRepository } from './finance.repository.ts'

export class ReconciliationJob {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * runForOrganization — reconciles unmatched ACTIVE enrollments for a SINGLE tenant.
   * Strictly requires a tenant-scoped InvoiceRepository.
   */
  async runForOrganization(
    organizationId: string,
    invoiceRepo: InvoiceRepository,
    batchSize = 100,
  ): Promise<{ scanned: number; created: number; skipped: number; errors: number }> {
    const stats = { scanned: 0, created: 0, skipped: 0, errors: 0 }

    // Get enrollment IDs that already have an Invoice for this organization
    const enrolledWithInvoice = await this.getEnrollmentIdsWithInvoice(organizationId)

    const whereNot = enrolledWithInvoice.length > 0 ? { id: { in: enrolledWithInvoice } } : undefined

    // Query ACTIVE enrollments belonging STRICTLY to organizationId
    const enrollments = await this.prisma.enrollment.findMany({
      where: {
        organizationId,
        status: 'ACTIVE',
        deletedAt: null,
        ...(whereNot ? { NOT: whereNot } : {}),
      },
      include: {
        classSchedule: {
          select: {
            id: true,
            name: true,
          },
        },
      },
      take: batchSize,
      orderBy: { enrolledAt: 'asc' },
    })

    stats.scanned = enrollments.length

    for (const enrollment of enrollments) {
      // Policy B: Snapshot MUST be non-null. Do NOT fall back to live ClassSchedule price!
      if (!enrollment.enrollmentFeeAmountSnapshot) {
        console.warn(
          `[reconcile] REVIEW_REQUIRED: Enrollment ${enrollment.id} (org: ${organizationId}) has null pricing snapshot. Skipping invoice generation to avoid using un-audited live price.`,
        )
        stats.skipped++
        continue
      }

      const feeAmount = enrollment.enrollmentFeeAmountSnapshot
      const feeCurrency = enrollment.enrollmentFeeCurrencySnapshot ?? 'VND'
      const pricingSourceType = enrollment.pricingSourceType ?? 'CLASS_SCHEDULE'
      const pricingSourceId = enrollment.pricingSourceId ?? enrollment.classScheduleId

      if (feeAmount.lte(new Prisma.Decimal(0))) {
        stats.skipped++
        continue
      }

      const sourceKey = `enrollment:${enrollment.id}:activation`

      // Idempotency check using tenant-isolated repository
      const existing = await invoiceRepo.findBySourceKey(sourceKey)
      if (existing) {
        stats.skipped++
        continue
      }

      const input = {
        organizationId,
        studentId: enrollment.customerProfileId,
        customerProfileId: enrollment.customerProfileId,
        sourceType: 'ENROLLMENT' as const,
        sourceId: enrollment.id,
        sourceKey,
        amount: feeAmount.toString(), // Immutable snapshot Decimal → string
        currency: feeCurrency,
        description: `[Reconciled] Học phí lớp ${enrollment.classSchedule.name}`,
        pricingSourceType,
        pricingSourceId,
      }

      try {
        await invoiceRepo.createWithPaymentCode(input)
        stats.created++
        console.log(`[reconcile] Invoice created for enrollment ${enrollment.id} org=${organizationId}`)
      } catch (err: unknown) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          stats.skipped++
        } else {
          stats.errors++
          console.error(`[reconcile] Error for enrollment ${enrollment.id}:`, err)
        }
      }
    }

    return stats
  }

  /**
   * runSystemWide — iterates over all active organizations and runs tenant-isolated reconciliation.
   *
   * @param createTenantRepoFn - factory function (orgId) => InvoiceRepository
   */
  async runSystemWide(
    createTenantRepoFn: (orgId: string) => InvoiceRepository,
    batchSizePerOrg = 100,
  ): Promise<{ scanned: number; created: number; skipped: number; errors: number }> {
    const total = { scanned: 0, created: 0, skipped: 0, errors: 0 }

    // Find all distinct active organization IDs from active enrollments
    const activeOrgs = await this.prisma.enrollment.findMany({
      where: { status: 'ACTIVE', deletedAt: null },
      select: { organizationId: true },
      distinct: ['organizationId'],
    })

    for (const { organizationId } of activeOrgs) {
      const tenantRepo = createTenantRepoFn(organizationId)
      const res = await this.runForOrganization(organizationId, tenantRepo, batchSizePerOrg)
      total.scanned += res.scanned
      total.created += res.created
      total.skipped += res.skipped
      total.errors += res.errors
    }

    return total
  }

  private async getEnrollmentIdsWithInvoice(organizationId: string): Promise<string[]> {
    const invoices = await this.prisma.invoice.findMany({
      where: {
        organizationId,
        sourceType: 'ENROLLMENT',
      },
      select: { sourceId: true },
    })
    return invoices.map((i: { sourceId: string }) => i.sourceId)
  }
}
