/**
 * packages/auth/src/platform-studio-overrides.ts
 *
 * Studio Quota & Feature Overrides Management for STUVIN P2.2
 */
import {
  prisma,
  OverrideEffect,
  PlanTier,
} from '@stuvin/db'
import {
  BASE_PLAN_QUOTAS,
  PLAN_TIER_ENTITLEMENTS,
  UNLIMITED,
} from './platform-commercial-catalog'
import { resolveEffectivePlanTier } from './platform-plan-resolver'

export { BASE_PLAN_QUOTAS }

export const CAPABILITY_CATALOG = [
  { key: 'pos.basic', name: 'Bán hàng POS cơ bản', category: 'POS' },
  { key: 'pos.products', name: 'Quản lý sản phẩm & tồn kho', category: 'POS' },
  { key: 'pos.discounts', name: 'Mã giảm giá & Chiết khấu', category: 'POS' },
  { key: 'pos', name: 'Hệ thống Bán hàng POS đầy đủ', category: 'POS' },
  { key: 'schedule.basic', name: 'Lịch học cơ bản', category: 'SCHEDULE' },
  { key: 'schedule.classes', name: 'Lớp học định kỳ & Roster', category: 'SCHEDULE' },
  { key: 'schedule.waitlist', name: 'Hàng chờ tự động (Waitlist)', category: 'SCHEDULE' },
  { key: 'appointments', name: 'Đặt lịch hẹn & Dịch vụ 1:1', category: 'SCHEDULE' },
  { key: 'automatic_waitlist', name: 'Hàng chờ tự động (Automatic Waitlist)', category: 'SCHEDULE' },
  { key: 'customers.basic', name: 'Hồ sơ học viên cơ bản', category: 'CUSTOMERS' },
  { key: 'customers.tags', name: 'Phân nhóm & Nhãn khách hàng', category: 'CUSTOMERS' },
  { key: 'customers.notes', name: 'Ghi chú & Lịch sử chăm sóc', category: 'CUSTOMERS' },
  { key: 'memberships.freeze', name: 'Bảo lưu gói tập / thẻ thành viên', category: 'MEMBERSHIPS' },
  { key: 'payroll.basic', name: 'Tính lương HLV cơ bản', category: 'PAYROLL' },
  { key: 'payroll', name: 'Hệ thống Tính lương HLV & Hoa hồng nâng cao', category: 'PAYROLL' },
  { key: 'marketing.leads', name: 'Thu thập Leads & Pipeline', category: 'MARKETING' },
  { key: 'marketing.automation', name: 'Tự động hóa hành trình & Spotfiller', category: 'MARKETING' },
  { key: 'marketing_tools', name: 'Bộ công cụ Marketing chuyên sâu', category: 'MARKETING' },
  { key: 'inbox_messaging', name: 'Hộp thư hội thoại đa kênh (Inbox)', category: 'INBOX' },
  { key: 'community.feed', name: 'Bảng tin & Cộng đồng Studio', category: 'COMMUNITY' },
  { key: 'finance.invoices', name: 'Hóa đơn học phí & Báo cáo thu chi', category: 'FINANCE' },
  { key: 'finance.dunning', name: 'Thu hồi nợ tự động (Dunning)', category: 'FINANCE' },
  { key: 'insights.kpis', name: 'Phân tích doanh thu & KPIs nâng cao', category: 'ANALYTICS' },
  { key: 'advanced_analytics', name: 'Báo cáo Phân tích Chuyên sâu (Advanced Analytics)', category: 'ANALYTICS' },
  { key: 'loyalty', name: 'Chương trình Tích điểm & Khách hàng thân thiết', category: 'LOYALTY' },
  { key: 'custom_domain', name: 'Tên miền riêng (Custom Domain)', category: 'SETTINGS' },
  { key: 'zalo_zns', name: 'Thông báo Zalo ZNS thương hiệu', category: 'NOTIFICATIONS' },
  { key: 'stuvin_branding_removal', name: 'Gỡ bỏ logo thương hiệu STUVIN (White-label)', category: 'BRANDING' },
  { key: 'cross_location', name: 'Quản trị chuỗi liên cơ sở (Cross-Location)', category: 'SCALE' },
  { key: 'api_access', name: 'Truy cập Open API & Webhooks', category: 'DEVELOPER' },
  { key: 'reports.streaming_csv', name: 'Xuất dữ liệu Streaming CSV', category: 'ANALYTICS' },
]

export class StudioOverridesService {
  /**
   * Computes effective quotas for a studio combining base plan tier and active overrides.
   */
  static async getEffectiveStudioQuotas(organizationId: string) {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      include: {
        platformSubscription: true,
        quotaOverrides: true,
        purchasedAddons: {
          where: { status: 'ACTIVE' },
        },
      },
    })

    if (!org) {
      throw new Error(`Studio ${organizationId} không tồn tại`)
    }

    const planTier: PlanTier = resolveEffectivePlanTier(org)
    const baseQuotas = BASE_PLAN_QUOTAS[planTier] || BASE_PLAN_QUOTAS.STARTER
    const now = new Date()

    // Active overrides
    const activeOverrides = (org.quotaOverrides || []).filter(
      (o: { expiresAt: string | number | Date | null }) => !o.expiresAt || new Date(o.expiresAt) > now,
    )
    const overrideMap = new Map<string, { overrideLimit: number; reason: string; expiresAt: Date | null }>(
      activeOverrides.map((o: { resourceKey: string; overrideLimit: number; reason: string; expiresAt: Date | null }) => [o.resourceKey, o]),
    )

    // Active purchased addons map (sum quantity per resourceKey)
    const addonMap = new Map<string, number>()
    for (const addon of org.purchasedAddons || []) {
      const current = addonMap.get(addon.resourceKey) || 0
      addonMap.set(addon.resourceKey, current + addon.quantity)
      // Alias support
      if (addon.resourceKey === 'locations') {
        const curAlias = addonMap.get('max_locations') || 0
        addonMap.set('max_locations', curAlias + addon.quantity)
      }
    }

    // Get live counts
    const [locationsCount, staffCount, studentCount, classesCount] = await Promise.all([
      prisma.location.count({ where: { organizationId, deletedAt: null } }).catch(() => 0),
      prisma.membership.count({ where: { organizationId, deletedAt: null } }).catch(() => 0),
      prisma.customerProfile.count({ where: { organizationId, deletedAt: null } }).catch(() => 0),
      prisma.classSchedule.count({ where: { organizationId, deletedAt: null } }).catch(() => 0),
    ])

    const usageMap: Record<string, number> = {
      active_students: studentCount,
      classes_per_month: classesCount,
      staff_accounts: staffCount,
      instructors: staffCount,
      locations: locationsCount,
      membership_types: 0,
      automation_workflows: 0,
      payroll_instructors: 0,
      // Backward-compatible aliases
      max_locations: locationsCount,
      max_staff: staffCount,
      max_students: studentCount,
      active_classes: classesCount,
      marketing_emails: 0,
    }

    const result = Object.entries(baseQuotas).map(([resourceKey, baseLimit]) => {
      const override = overrideMap.get(resourceKey)
      const addonQuota = addonMap.get(resourceKey) || 0
      const isUnlimited = baseLimit === UNLIMITED || baseLimit === -1
      const effectiveLimit: number = isUnlimited
        ? UNLIMITED
        : (override ? override.overrideLimit : (baseLimit ?? 0)) + addonQuota

      const currentUsage = usageMap[resourceKey] ?? 0
      const percentage = isUnlimited
        ? 0
        : effectiveLimit > 0
          ? Math.min(100, Math.round((currentUsage / effectiveLimit) * 100))
          : 0
      const isOverLimit = !isUnlimited && effectiveLimit > 0 && currentUsage >= effectiveLimit

      return {
        resourceKey,
        baseLimit,
        addonQuota,
        overrideLimit: override?.overrideLimit ?? null,
        effectiveLimit,
        isUnlimited,
        currentUsage,
        percentage,
        isOverLimit,
        overrideReason: override?.reason ?? null,
        expiresAt: override?.expiresAt ? override.expiresAt.toISOString() : null,
      }
    })

    return { planTier, quotas: result }
  }

  /**
   * Sets a tenant quota override.
   */
  static async setTenantQuotaOverride(params: {
    organizationId: string
    resourceKey: string
    overrideLimit: number
    reason: string
    actorId: string
    expiresAt?: Date | null
  }) {
    const { organizationId, resourceKey, overrideLimit, reason, actorId, expiresAt } = params

    if (!reason || reason.trim().length < 5) {
      throw new Error('Lý do override quota (reason) là bắt buộc (tối thiểu 5 ký tự)')
    }

    return prisma.tenantQuotaOverride.upsert({
      where: {
        organizationId_resourceKey: {
          organizationId,
          resourceKey,
        },
      },
      create: {
        organizationId,
        resourceKey,
        overrideLimit,
        reason,
        actorId,
        expiresAt: expiresAt ?? null,
      },
      update: {
        overrideLimit,
        reason,
        actorId,
        expiresAt: expiresAt ?? null,
      },
    })
  }

  /**
   * Computes effective capabilities for a studio.
   */
  static async getEffectiveStudioCapabilities(organizationId: string) {
    const org = await prisma.organization.findUnique({
      where: { id: organizationId },
      include: {
        platformSubscription: true,
        featureOverrides: true,
      },
    })

    if (!org) {
      throw new Error(`Studio ${organizationId} not found`)
    }

    const planTier = resolveEffectivePlanTier(org)
    const subscriptionStatus = org.platformSubscription?.status ?? 'ACTIVE'
    const now = new Date()

    const activeOverrides = (org.featureOverrides || []).filter(
      (o: { expiresAt: string | number | Date | null }) => !o.expiresAt || new Date(o.expiresAt) > now,
    )
    const overrideMap = new Map<string, { effect: OverrideEffect; reason: string; expiresAt: Date | null }>(
      activeOverrides.map((o: { capabilityKey: string; effect: OverrideEffect; reason: string; expiresAt: Date | null }) => [o.capabilityKey, o]),
    )

    const entitledFeatures = PLAN_TIER_ENTITLEMENTS[planTier] ?? []

    const capabilities = CAPABILITY_CATALOG.map((cap) => {
      const isPlanEntitled =
        entitledFeatures.includes('*') ||
        entitledFeatures.includes(cap.key) ||
        planTier === 'SCALE' ||
        planTier === 'ENTERPRISE' ||
        planTier === 'PRO' ||
        planTier === 'PROFESSIONAL'

      const override = overrideMap.get(cap.key)
      const overrideEffect: OverrideEffect = override?.effect ?? 'INHERIT'

      let effectiveAccess = isPlanEntitled
      if (overrideEffect === 'ALLOW') effectiveAccess = true
      if (overrideEffect === 'DENY') effectiveAccess = false

      // Lifecycle check: if suspended, only billing allowed
      if (['SUSPENDED', 'CANCELLED', 'TRIAL_EXPIRED'].includes(subscriptionStatus)) {
        if (!['billing.paywall', 'settings.export', 'finance.read'].includes(cap.key)) {
          effectiveAccess = false
        }
      }

      return {
        ...cap,
        isDeployed: true,
        isPlanEntitled,
        overrideEffect,
        overrideReason: override?.reason ?? null,
        expiresAt: override?.expiresAt ? override.expiresAt.toISOString() : null,
        effectiveAccess,
      }
    })

    return {
      organizationId,
      planTier,
      subscriptionStatus,
      capabilities,
    }
  }

  /**
   * Sets a tenant capability override.
   */
  static async setTenantFeatureOverride(params: {
    organizationId: string
    capabilityKey: string
    effect: OverrideEffect
    reason: string
    actorId: string
    expiresAt?: Date | null
  }) {
    const { organizationId, capabilityKey, effect, reason, actorId, expiresAt } = params

    if (!reason || reason.trim().length < 5) {
      throw new Error('Lý do override tính năng (reason) là bắt buộc (tối thiểu 5 ký tự)')
    }

    return prisma.tenantFeatureOverride.upsert({
      where: {
        organizationId_capabilityKey: {
          organizationId,
          capabilityKey,
        },
      },
      create: {
        organizationId,
        capabilityKey,
        effect,
        reason,
        actorId,
        expiresAt: expiresAt ?? null,
      },
      update: {
        effect,
        reason,
        actorId,
        expiresAt: expiresAt ?? null,
      },
    })
  }
}
