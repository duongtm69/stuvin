/**
 * packages/auth/src/platform-lifecycle.ts
 *
 * Central Studio Subscription Lifecycle Guard & Matrix Evaluator
 */
import type { PlanTier } from '@stuvin/db'

export type StudioLifecycleState =
  | 'PENDING_ACTIVATION'
  | 'TRIAL'
  | 'TRIALING'
  | 'ACTIVE'
  | 'PAST_DUE'
  | 'GRACE_PERIOD'
  | 'RESTRICTED'
  | 'SUSPENDED'
  | 'CANCELLED'
  | 'CANCELED'
  | 'TRIAL_EXPIRED'
  | 'ARCHIVED'
  | 'PAUSED'

export interface LifecycleMatrix {
  staffLogin: boolean
  dataRead: boolean
  studentCheckin: boolean
  classCreation: boolean
  customerPortalBooking: boolean
  billingCenterAccess: boolean
  dataExport: boolean
}

/**
 * Authoritative Studio Lifecycle Matrix
 */
export const LIFECYCLE_ACCESS_MATRIX: Record<string, LifecycleMatrix> = {
  ACTIVE: {
    staffLogin: true,
    dataRead: true,
    studentCheckin: true,
    classCreation: true,
    customerPortalBooking: true,
    billingCenterAccess: true,
    dataExport: true,
  },
  TRIAL: {
    staffLogin: true,
    dataRead: true,
    studentCheckin: true,
    classCreation: true,
    customerPortalBooking: true,
    billingCenterAccess: true,
    dataExport: true,
  },
  TRIALING: {
    staffLogin: true,
    dataRead: true,
    studentCheckin: true,
    classCreation: true,
    customerPortalBooking: true,
    billingCenterAccess: true,
    dataExport: true,
  },
  PAST_DUE: {
    staffLogin: true,
    dataRead: true,
    studentCheckin: true,
    classCreation: true,
    customerPortalBooking: true,
    billingCenterAccess: true,
    dataExport: true,
  },
  GRACE_PERIOD: {
    staffLogin: true,
    dataRead: true,
    studentCheckin: true,
    classCreation: true,
    customerPortalBooking: false,
    billingCenterAccess: true,
    dataExport: true,
  },
  RESTRICTED: {
    staffLogin: true,
    dataRead: true,
    studentCheckin: false,
    classCreation: false,
    customerPortalBooking: false,
    billingCenterAccess: true,
    dataExport: true,
  },
  SUSPENDED: {
    staffLogin: true, // Login redirects to paywall
    dataRead: false,  // Operational data blocked
    studentCheckin: false,
    classCreation: false,
    customerPortalBooking: false,
    billingCenterAccess: true, // Crucial for recovery
    dataExport: true,          // Permitted under policy
  },
  CANCELLED: {
    staffLogin: true,
    dataRead: false,
    studentCheckin: false,
    classCreation: false,
    customerPortalBooking: false,
    billingCenterAccess: true,
    dataExport: true,
  },
  CANCELED: {
    staffLogin: true,
    dataRead: false,
    studentCheckin: false,
    classCreation: false,
    customerPortalBooking: false,
    billingCenterAccess: true,
    dataExport: true,
  },
  TRIAL_EXPIRED: {
    staffLogin: true,
    dataRead: false,
    studentCheckin: false,
    classCreation: false,
    customerPortalBooking: false,
    billingCenterAccess: true,
    dataExport: true,
  },
  ARCHIVED: {
    staffLogin: false,
    dataRead: false,
    studentCheckin: false,
    classCreation: false,
    customerPortalBooking: false,
    billingCenterAccess: false,
    dataExport: false,
  },
}

export function evaluateStudioLifecycle(
  status: StudioLifecycleState | string,
  action: keyof LifecycleMatrix,
): boolean {
  const normalized = status.toUpperCase()
  const matrix = LIFECYCLE_ACCESS_MATRIX[normalized] ?? LIFECYCLE_ACCESS_MATRIX.ACTIVE!
  return matrix[action]
}

import { PLAN_TIER_ENTITLEMENTS } from './platform-commercial-catalog'
export { PLAN_TIER_ENTITLEMENTS }

export interface CapabilityResolutionContext {
  capability: string
  isDeployed?: boolean | undefined
  planTier?: string | undefined
  tenantOverrides?: Record<string, boolean | 'ALLOW' | 'DENY' | 'INHERIT'> | undefined
  subscriptionStatus?: string | undefined
  userPermissions?: string[] | undefined
  isOwnerOrAdmin?: boolean | undefined
}

export interface CapabilityResolutionResult {
  granted: boolean
  failureReason?:
    | 'FEATURE_NOT_DEPLOYED'
    | 'PLAN_NOT_ENTITLED'
    | 'TENANT_OVERRIDE_DISABLED'
    | 'SUBSCRIPTION_LIFECYCLE_RESTRICTED'
    | 'USER_PERMISSION_DENIED'
    | undefined
}

/**
 * 5-Tier Formal Capability Resolution Engine
 */
export function evaluatePlatformCapability(
  context: CapabilityResolutionContext,
): CapabilityResolutionResult {
  // 1. Is Feature Deployed?
  if (context.isDeployed === false) {
    return { granted: false, failureReason: 'FEATURE_NOT_DEPLOYED' }
  }

  // 2. Does Plan Grant Feature?
  const planTier = (context.planTier || 'FREE').toUpperCase() as PlanTier
  const entitledFeatures = PLAN_TIER_ENTITLEMENTS[planTier] ?? PLAN_TIER_ENTITLEMENTS.FREE!
  const isPlanEntitled =
    entitledFeatures.includes('*') ||
    entitledFeatures.includes(context.capability) ||
    planTier === 'SCALE' ||
    planTier === 'ENTERPRISE'

  if (!isPlanEntitled) {
    return { granted: false, failureReason: 'PLAN_NOT_ENTITLED' }
  }

  // 3. Is Tenant Override Allowed?
  if (context.tenantOverrides) {
    const override = context.tenantOverrides[context.capability]
    if (override === false || override === 'DENY') {
      return { granted: false, failureReason: 'TENANT_OVERRIDE_DISABLED' }
    }
  }

  // 4. Does Subscription Lifecycle Permit Access?
  const subStatus = (context.subscriptionStatus || 'ACTIVE').toUpperCase()
  if (subStatus === 'SUSPENDED' || subStatus === 'CANCELLED' || subStatus === 'TRIAL_EXPIRED') {
    // Only billing and export allowed when suspended
    if (!['billing.paywall', 'settings.export', 'finance.read'].includes(context.capability)) {
      return { granted: false, failureReason: 'SUBSCRIPTION_LIFECYCLE_RESTRICTED' }
    }
  }

  if (subStatus === 'RESTRICTED') {
    // Restricted status blocks operational expansion, new scheduling, outbound marketing, and advanced pro analytics
    if (
      [
        'schedule.create',
        'marketing.campaign_send',
        'marketing.automation',
        'customers.create',
        'insights.kpis',
        'pos.discounts',
      ].includes(context.capability)
    ) {
      return { granted: false, failureReason: 'SUBSCRIPTION_LIFECYCLE_RESTRICTED' }
    }
  }

  // 5. Does User Possess Required Permission?
  if (context.userPermissions && context.userPermissions.length > 0) {
    const hasPermission =
      context.isOwnerOrAdmin ||
      context.userPermissions.includes('*') ||
      context.userPermissions.includes(context.capability)

    if (!hasPermission) {
      return { granted: false, failureReason: 'USER_PERMISSION_DENIED' }
    }
  }

  return { granted: true }
}

