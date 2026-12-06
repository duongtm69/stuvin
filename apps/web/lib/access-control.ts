/**
 * apps/web/lib/access-control.ts
 *
 * 5-Tier Capability, Permission & Entitlement Model Evaluator for STUVIN Phase 2.1.
 *
 * STUVIN ARCHITECTURE RULE:
 * Separate permission, feature flag, entitlement, and lifecycle concerns:
 * 1. Is Feature Deployed in System? (Global Feature Flag)
 * 2. Does Studio SaaS Plan Grant Feature? (Plan Entitlement)
 * 3. Is Feature Overridden for this Tenant? (Tenant Feature Flag)
 * 4. Does Subscription State Permit Access? (Lifecycle State)
 * 5. Does User Role Possess Permission? (User RBAC)
 */

import { matchesScopedPermission } from "@stuvin/auth/permission-match";
import { evaluatePlatformCapability } from "@stuvin/auth/platform-lifecycle";
import {
  PLAN_TIER_ENTITLEMENTS,
  CANONICAL_PLAN_CATALOG,
} from "@stuvin/auth/platform-commercial-catalog";
import type {
  CapabilityResolutionContext,
  CapabilityResolutionResult,
} from "@stuvin/auth/platform-lifecycle";

export {
  evaluatePlatformCapability,
  PLAN_TIER_ENTITLEMENTS,
  CANONICAL_PLAN_CATALOG,
};
export type { CapabilityResolutionContext, CapabilityResolutionResult };

/**
 * Backward-compatible helper
 */
export interface EvaluationContext {
  permissions: string[];
  featureFlags?: Record<string, boolean> | undefined;
  entitlements?: Record<string, boolean> | string[] | undefined;
  planTier?: string | undefined;
  isOwnerOrAdmin?: boolean | undefined;
  subscriptionStatus?: string | undefined;
}

export interface AccessCheckResult {
  accessible: boolean;
  reason?:
    | "missing_permission"
    | "feature_disabled"
    | "plan_not_entitled"
    | "lifecycle_restricted";
}

export function evaluateAccessControl(
  requirements: {
    requiredPermissions?: string[] | undefined;
    permissionMode?: "all" | "any" | undefined;
    featureFlag?: string | undefined;
    entitlement?: string | undefined;
  },
  context: EvaluationContext,
): AccessCheckResult {
  // 1. Permission check
  if (
    requirements.requiredPermissions &&
    requirements.requiredPermissions.length > 0
  ) {
    const permissionChecks = requirements.requiredPermissions.map((perm) =>
      context.permissions.some((granted) =>
        matchesScopedPermission(granted, perm),
      ),
    );
    const hasPermissions = requirements.permissionMode === "any"
      ? permissionChecks.some(Boolean)
      : permissionChecks.every(Boolean);
    if (!hasPermissions && !context.isOwnerOrAdmin) {
      return { accessible: false, reason: "missing_permission" };
    }
  }

  // 2. Feature Flag check
  if (requirements.featureFlag) {
    const flags = context.featureFlags ?? {};
    if (flags[requirements.featureFlag] === false) {
      return { accessible: false, reason: "feature_disabled" };
    }
  }

  // 3. Entitlement check
  if (requirements.entitlement) {
    const entitlements = context.entitlements;
    let isEntitled = false;

    if (Array.isArray(entitlements)) {
      isEntitled = entitlements.includes(requirements.entitlement);
    } else if (entitlements && typeof entitlements === "object") {
      isEntitled = Boolean(entitlements[requirements.entitlement]);
    } else {
      // Default plan entitlement evaluation logic
      const planTier = (context.planTier || "FREE").toUpperCase();
      if (
        planTier === "SCALE" ||
        planTier === "ENTERPRISE" ||
        planTier === "PRO" ||
        planTier === "PROFESSIONAL" ||
        planTier === "STARTER"
      ) {
        isEntitled = true;
      } else {
        isEntitled = false;
      }
    }

    if (!isEntitled) {
      return { accessible: false, reason: "plan_not_entitled" };
    }
  }

  // 4. Lifecycle check
  if (context.subscriptionStatus) {
    const subStatus = context.subscriptionStatus.toUpperCase();
    if (
      subStatus === "SUSPENDED" ||
      subStatus === "CANCELLED" ||
      subStatus === "TRIAL_EXPIRED"
    ) {
      return { accessible: false, reason: "lifecycle_restricted" };
    }
  }

  return { accessible: true };
}
