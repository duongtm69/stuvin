/**
 * packages/auth/src/platform-commercial-lifecycle.ts
 *
 * Authoritative Commercial Lifecycle & Transition State Machine for STUVIN P2.2
 */
import {
  prisma,
  platformPrisma,
  PlanTier,
  PlatformSubscriptionStatus,
  LifecycleTransitionSource,
} from '@stuvin/db'

const getPlatformDb = () => {
  if ((prisma.organization?.findUnique as any)?.mock) {
    return prisma
  }
  return platformPrisma ?? prisma
}

export const CANONICAL_LIFECYCLE_STATES = [
  'PENDING_ACTIVATION',
  'TRIAL',
  'ACTIVE',
  'PAST_DUE',
  'GRACE_PERIOD',
  'RESTRICTED',
  'SUSPENDED',
  'CANCELLED',
  'TRIAL_EXPIRED',
  'ARCHIVED',
] as const

export const ALLOWED_LIFECYCLE_TRANSITIONS: Record<string, string[]> = {
  PENDING_ACTIVATION: ['TRIAL', 'ACTIVE', 'CANCELLED'],
  TRIAL: ['ACTIVE', 'TRIAL_EXPIRED', 'CANCELLED'],
  TRIALING: ['ACTIVE', 'TRIAL_EXPIRED', 'CANCELLED'], // Backward-compatible alias
  TRIAL_EXPIRED: ['ACTIVE', 'ARCHIVED', 'CANCELLED'],
  ACTIVE: ['PAST_DUE', 'RESTRICTED', 'SUSPENDED', 'CANCELLED', 'ARCHIVED'],
  PAST_DUE: ['ACTIVE', 'GRACE_PERIOD', 'RESTRICTED', 'SUSPENDED', 'CANCELLED'],
  GRACE_PERIOD: ['ACTIVE', 'RESTRICTED', 'SUSPENDED', 'CANCELLED'],
  RESTRICTED: ['ACTIVE', 'SUSPENDED', 'CANCELLED'],
  SUSPENDED: ['ACTIVE', 'ARCHIVED', 'CANCELLED'],
  CANCELLED: ['ACTIVE', 'ARCHIVED'],
  ARCHIVED: [],
}

export interface TransitionLifecycleParams {
  organizationId: string
  toStatus: PlatformSubscriptionStatus
  source: LifecycleTransitionSource
  reason: string
  actorId?: string | undefined
  correlationId?: string | undefined
  metadata?: Record<string, unknown> | undefined
  ipAddress?: string | undefined
  userAgent?: string | undefined
}

export class CommercialLifecycleService {
  /**
   * Helper to check whether a transition between two lifecycle states is allowed.
   */
  static canTransition(fromStatus: string, toStatus: string): boolean {
    const allowed = ALLOWED_LIFECYCLE_TRANSITIONS[fromStatus.toUpperCase()] || []
    return allowed.includes(toStatus.toUpperCase())
  }

  /**
   * Executes a verified lifecycle state transition with persistence & audit trail.
   */
  static async transitionStudioLifecycle(params: TransitionLifecycleParams) {
    const { organizationId, toStatus, source, reason, actorId, correlationId, metadata } = params

    if (!reason || reason.trim().length < 5) {
      throw new Error('Lý do chuyển đổi trạng thái (reason) là bắt buộc (tối thiểu 5 ký tự)')
    }

    const db = getPlatformDb()
    const org = await db.organization.findUnique({
      where: { id: organizationId },
      include: {
        platformSubscription: true,
      },
    })

    if (!org) {
      throw new Error(`Studio ${organizationId} không tồn tại`)
    }

    const currentSub = org.platformSubscription
    const fromStatus: PlatformSubscriptionStatus = currentSub?.status ?? 'TRIAL'

    // Normalize comparison
    const normFrom = fromStatus === 'TRIALING' ? 'TRIAL' : fromStatus
    const normTo = toStatus === 'TRIALING' ? 'TRIAL' : toStatus

    if (normFrom === normTo) {
      return { success: true, fromStatus, toStatus: normTo, idempotentNoop: true }
    }

    const allowedNext = ALLOWED_LIFECYCLE_TRANSITIONS[normFrom] || []
    if (!allowedNext.includes(normTo) && source !== 'ADMIN') {
      throw new Error(
        `Chuyển đổi trạng thái bất hợp lệ: Không thể chuyển từ ${normFrom} sang ${normTo} (Nguồn: ${source})`,
      )
    }

    // Execute atomic transition in database transaction
    const result = await db.$transaction(async (tx) => {
      // 1. Update/Upsert PlatformSubscription
      const subscription = await tx.platformSubscription.upsert({
        where: { organizationId },
        create: {
          organizationId,
          planTier: org.planTier || 'STARTER',
          status: normTo as PlatformSubscriptionStatus,
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
        update: {
          status: normTo as PlatformSubscriptionStatus,
          ...(normTo === 'CANCELLED' ? { canceledAt: new Date(), cancelReason: reason } : {}),
        },
      })

      // 2. Persist immutable lifecycle event
      const event = await tx.platformSubscriptionLifecycleEvent.create({
        data: {
          subscriptionId: subscription.id,
          organizationId,
          fromStatus,
          toStatus: normTo as PlatformSubscriptionStatus,
          source,
          reason,
          actorId: actorId ?? null,
          correlationId: correlationId ?? null,
          metadata: JSON.parse(JSON.stringify(metadata ?? {})),
        },
      })

      // 3. Guarantee Organization.deletedAt remains NULL unless ARCHIVED
      if (normTo === 'ARCHIVED') {
        await tx.organization.update({
          where: { id: organizationId },
          data: { deletedAt: new Date(), deletedBy: actorId ?? 'system' },
        })
      } else if (org.deletedAt) {
        await tx.organization.update({
          where: { id: organizationId },
          data: { deletedAt: null, deletedBy: null },
        })
      }

      return { subscription, event }
    })

    return {
      success: true,
      subscriptionId: result.subscription.id,
      fromStatus,
      toStatus: normTo,
      eventId: result.event.id,
      effectiveAt: result.event.effectiveAt,
    }
  }

  /**
   * Retrieves complete lifecycle history for a studio.
   */
  static async getLifecycleHistory(organizationId: string) {
    return getPlatformDb().platformSubscriptionLifecycleEvent.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    })
  }

  /**
   * Trial Expiration Fallback Policy (Closed Beta Default: Freemium Fallback to ACTIVE FREE)
   */
  static async handleTrialExpiration(params: {
    organizationId: string
    fallbackPolicy?: 'FREE' | 'LOCKED'
    actorId?: string
    reason?: string
  }) {
    const { organizationId, fallbackPolicy = 'FREE', actorId } = params

    const db = getPlatformDb()
    const org = await db.organization.findUnique({
      where: { id: organizationId },
      include: { platformSubscription: true },
    })

    if (!org) {
      throw new Error(`Studio ${organizationId} không tồn tại`)
    }

    if (fallbackPolicy === 'FREE') {
      // Freemium fallback: set planTier = FREE, status = ACTIVE
      const result = await db.$transaction(async (tx) => {
        const subscription = await tx.platformSubscription.upsert({
          where: { organizationId },
          create: {
            organizationId,
            planTier: 'FREE',
            status: 'ACTIVE',
            currentPeriodStart: new Date(),
            currentPeriodEnd: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
          },
          update: {
            planTier: 'FREE',
            status: 'ACTIVE',
          },
        })

        const event = await tx.platformSubscriptionLifecycleEvent.create({
          data: {
            subscriptionId: subscription.id,
            organizationId,
            fromStatus: org.platformSubscription?.status ?? 'TRIAL',
            toStatus: 'ACTIVE',
            source: 'TRIAL_EXPIRY',
            reason:
              params.reason ??
              'Dùng thử kết thúc; chuyển tự động sang gói Miễn phí (Freemium Fallback)',
            actorId: actorId ?? null,
            metadata: {
              fallbackPolicy: 'FREE',
              previousPlanTier: org.platformSubscription?.planTier ?? org.planTier,
            },
          },
        })

        await tx.organization.update({
          where: { id: organizationId },
          data: { planTier: 'FREE', deletedAt: null },
        })

        return { subscription, event }
      })

      return {
        success: true,
        planTier: 'FREE',
        status: 'ACTIVE',
        eventId: result.event.id,
      }
    } else {
      // Locked policy: status = TRIAL_EXPIRED, keep planTier
      return this.transitionStudioLifecycle({
        organizationId,
        toStatus: 'TRIAL_EXPIRED',
        source: 'TRIAL_EXPIRY',
        reason: params.reason ?? 'Dùng thử kết thúc mà không chuyển đổi gói trả phí',
        actorId,
      })
    }
  }

  /**
   * True Commercial Downgrade (e.g. PRO -> FREE).
   * Invariant: Never deletes existing over-quota records. Data remains retained and readable.
   */
  static async executePlanDowngrade(params: {
    organizationId: string
    targetPlan: PlanTier
    reason: string
    actorId?: string
  }) {
    const { organizationId, targetPlan, reason, actorId } = params

    const db = getPlatformDb()
    const org = await db.organization.findUnique({
      where: { id: organizationId },
      include: { platformSubscription: true },
    })

    if (!org) {
      throw new Error(`Studio ${organizationId} không tồn tại`)
    }

    const previousPlan = org.platformSubscription?.planTier ?? org.planTier

    const result = await db.$transaction(async (tx) => {
      const subscription = await tx.platformSubscription.upsert({
        where: { organizationId },
        create: {
          organizationId,
          planTier: targetPlan,
          status: 'ACTIVE',
          currentPeriodStart: new Date(),
          currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
        },
        update: {
          planTier: targetPlan,
          status: 'ACTIVE',
        },
      })

      const event = await tx.platformSubscriptionLifecycleEvent.create({
        data: {
          subscriptionId: subscription.id,
          organizationId,
          fromStatus: subscription.status,
          toStatus: 'ACTIVE',
          source: 'CANCELLATION',
          reason,
          actorId: actorId ?? null,
          metadata: {
            action: 'PLAN_DOWNGRADE',
            previousPlan,
            targetPlan,
          },
        },
      })

      await tx.organization.update({
        where: { id: organizationId },
        data: { planTier: targetPlan },
      })

      return { subscription, event }
    })

    return {
      success: true,
      previousPlan,
      newPlan: targetPlan,
      status: 'ACTIVE',
      eventId: result.event.id,
    }
  }
}

