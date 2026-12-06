/**
 * packages/auth/src/quota.ts — Plan Quota Enforcement
 *
 * So sánh UsageCounter vs PlanQuota để ngăn vượt giới hạn gói.
 * Chỉ áp dụng cho các resource có giới hạn (teacher, student, class_schedule...).
 */

import { withTenantContext, type PlanTier, type Prisma } from '@stuvin/db'
import { BASE_PLAN_QUOTAS } from './platform-studio-overrides'
import { normalizePlanTier } from './platform-commercial-catalog'
import { resolveEffectivePlanTier } from './platform-plan-resolver'

export class QuotaExceededError extends Error {
  readonly resourceKey: string
  readonly limit: number

  constructor(resourceKey: string, limit: number) {
    super(
      `Quota exceeded for "${resourceKey}": limit is ${limit === -1 ? 'unlimited' : limit}`,
    )
    this.name = 'QuotaExceededError'
    this.resourceKey = resourceKey
    this.limit = limit
  }
}

/**
 * Lấy hạn mức hiệu lực (Effective Quota Limit) kết hợp Base Plan + Purchased Add-ons + Tenant Quota Override.
 * Formula: Effective = (Override || Base) + Addons
 */
export async function getEffectiveQuotaLimit(
  organizationId: string,
  resourceKey: string,
  transaction?: Prisma.TransactionClient,
): Promise<number> {
  const resolve = async (tx: Prisma.TransactionClient) => {
    const now = new Date()

    // 1. Base Plan Quota
    const [platformSub, org] = await Promise.all([
      tx.platformSubscription.findUnique({
        where: { organizationId },
        select: { planTier: true, status: true, currentPeriodEnd: true },
      }),
      tx.organization.findUnique({
        where: { id: organizationId },
        select: { planTier: true },
      }),
    ])

    const planTier: PlanTier = resolveEffectivePlanTier({
      planTier: org?.planTier,
      platformSubscription: platformSub,
    })
    const canonicalPlanId = normalizePlanTier(planTier)
    const baseQuotas = BASE_PLAN_QUOTAS[canonicalPlanId] || BASE_PLAN_QUOTAS.FREE
    let baseLimit = baseQuotas[resourceKey] ?? -1

    // Consult admin-configured plan_quotas table if present (falls back to canonical catalog)
    const canonicalResourceKey =
      resourceKey === 'location' || resourceKey === 'max_locations' ? 'locations' : resourceKey
    if (typeof tx.planQuota?.findUnique === 'function') {
      const dbPlanQuota = await tx.planQuota.findUnique({
        where: {
          planId_resourceKey: {
            planId: canonicalPlanId,
            resourceKey: canonicalResourceKey,
          },
        },
        select: { limit: true },
      })
      if (dbPlanQuota) {
        // Strict invariant: locations is never allowed to be Unlimited (-1) or < 1
        if (canonicalResourceKey === 'locations') {
          if (dbPlanQuota.limit >= 1) {
            baseLimit = dbPlanQuota.limit
          }
        } else {
          baseLimit = dbPlanQuota.limit
        }
      }
    }

    if (canonicalResourceKey === 'locations' && baseLimit < 1) {
      baseLimit = baseQuotas.locations ?? 1
    }

    if (baseLimit === -1) return -1

    // 2. Purchased Add-ons for this resourceKey
    const activeAddons = await tx.tenantPurchasedAddon.findMany({
      where: {
        organizationId,
        status: 'ACTIVE',
        OR: [
          { resourceKey },
          ...(resourceKey === 'locations' || resourceKey === 'max_locations'
            ? [{ resourceKey: 'locations' }, { resourceKey: 'max_locations' }]
            : []),
        ],
      },
      select: { quantity: true },
    })

    const addonQuota = activeAddons.reduce((sum, addon) => sum + addon.quantity, 0)

    // 3. Tenant Quota Override
    const override = await tx.tenantQuotaOverride.findUnique({
      where: { organizationId_resourceKey: { organizationId, resourceKey } },
    })

    if (override && (!override.expiresAt || override.expiresAt > now)) {
      return override.overrideLimit + addonQuota
    }

    return baseLimit + addonQuota
  }
  return transaction ? resolve(transaction) : withTenantContext(organizationId, resolve)
}

/**
 * Lấy số lượng usage hiện tại. Nếu chưa có bản ghi UsageCounter,
 * tự động truy vấn số lượng thực tế từ DB để khởi tạo đúng 100%.
 */
async function getOrSyncUsage(
  organizationId: string,
  resourceKey: string,
): Promise<number> {
  return withTenantContext(organizationId, async (tx) => {
    const usage = await tx.usageCounter.findUnique({
      where: { organizationId_resourceKey: { organizationId, resourceKey } },
      select: { used: true },
    })

    if (usage !== null) return usage.used

    let count = 0
    if (resourceKey === 'active_students') {
      count = await tx.customerProfile.count({
        where: { organizationId, deletedAt: null, status: 'ACTIVE' },
      })
    } else if (resourceKey === 'locations') {
      count = await tx.location.count({
        where: { organizationId, deletedAt: null },
      })
    } else if (resourceKey === 'instructors') {
      count = await tx.instructorProfile.count({
        where: { organizationId, deletedAt: null },
      })
    } else if (resourceKey === 'staff_accounts') {
      count = await tx.staffProfile.count({
        where: { organizationId, deletedAt: null },
      })
    } else if (resourceKey === 'membership_types') {
      count = await tx.offering.count({
        where: { organizationId, deletedAt: null, type: 'MEMBERSHIP' },
      })
    } else if (resourceKey === 'classes_per_month') {
      const startOfMonth = new Date()
      startOfMonth.setDate(1)
      startOfMonth.setHours(0, 0, 0, 0)
      count = await tx.classSchedule.count({
        where: { organizationId, deletedAt: null, createdAt: { gte: startOfMonth } },
      })
    }

    const synced = await tx.usageCounter.upsert({
      where: { organizationId_resourceKey: { organizationId, resourceKey } },
      create: { organizationId, resourceKey, used: count },
      update: {},
      select: { used: true },
    })

    return synced.used
  })
}

/**
 * Kiểm tra xem organization có thể thêm 1 resource nữa không.
 * Trả về true nếu chưa vượt quota.
 */
export async function checkQuota(
  organizationId: string,
  resourceKey: string,
): Promise<boolean> {
  const limit = await getEffectiveQuotaLimit(organizationId, resourceKey)
  if (limit === -1) return true

  const used = await getOrSyncUsage(organizationId, resourceKey)
  return used < limit
}

/**
 * Require quota — throw nếu vượt giới hạn.
 */
export async function requireQuota(
  organizationId: string,
  resourceKey: string,
): Promise<void> {
  const limit = await getEffectiveQuotaLimit(organizationId, resourceKey)
  if (limit === -1) return

  const used = await getOrSyncUsage(organizationId, resourceKey)
  if (used >= limit) {
    throw new QuotaExceededError(resourceKey, limit)
  }
}

/**
 * Tăng usage counter sau khi tạo thành công một resource.
 * Dùng upsert để xử lý lần đầu tạo.
 */
export async function incrementUsage(
  organizationId: string,
  resourceKey: string,
): Promise<void> {
  await withTenantContext(organizationId, async (tx) => {
    await tx.usageCounter.upsert({
      where: { organizationId_resourceKey: { organizationId, resourceKey } },
      create: { organizationId, resourceKey, used: 1 },
      update: { used: { increment: 1 } },
    })
  })
}

/**
 * Giảm usage counter khi soft-delete một resource.
 * Không cho phép xuống dưới 0.
 */
export async function decrementUsage(
  organizationId: string,
  resourceKey: string,
): Promise<void> {
  await withTenantContext(organizationId, async (tx) => {
    const current = await tx.usageCounter.findUnique({
      where: { organizationId_resourceKey: { organizationId, resourceKey } },
      select: { used: true },
    })

    if (!current || current.used <= 0) return

    await tx.usageCounter.update({
      where: { organizationId_resourceKey: { organizationId, resourceKey } },
      data: { used: { decrement: 1 } },
    })
  })
}
