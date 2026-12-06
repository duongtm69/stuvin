/**
 * packages/auth — Auth, Permission, Quota, Invitation, Feature Flag
 */

// Better Auth instance
export { auth, verifyPassword, hashPassword, signSessionToken } from "./auth";
export type { Session, User } from "./auth";
export { resetPasswordWithToken, PasswordResetError } from "./password-reset";
export { passwordResetTokenDigest } from "./password-reset-token";
export type { ResetPasswordInput } from "./password-reset";
export {
  createAdminCredentialSession,
  CredentialLoginError,
} from "./admin-credential-session";

// Permission Engine & Founder Studio RBAC
export {
  checkPermission,
  checkScopedPermission,
  matchesScopedPermission,
  getUserPermissions,
  requirePermission,
  requireSubscriptionPermission,
  invalidatePermissionCache,
  invalidateSubscriptionStatusCache,
  registerPermissionCacheSubscriber,
  requestPermissionStore,
  requestSubscriptionStatusStore,
  runWithRequestPermissionScope,
  ForbiddenError,
  ALL_STUDIO_PERMISSIONS,
  SETTINGS_PERMISSIONS,
  isSettingsPermission,
  DEFAULT_STUDIO_ROLES,
  ADMIN_PERMISSIONS,
  OPERATOR_PERMISSIONS,
  FRONT_DESK_PERMISSIONS,
  INSTRUCTOR_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  normalizeStudioRole,
} from "./permission";
export type { PermissionEngine, FounderStudioRole } from "./permission";

// Quota Enforcement
export {
  checkQuota,
  requireQuota,
  incrementUsage,
  decrementUsage,
  getEffectiveQuotaLimit,
  QuotaExceededError,
} from "./quota";

// Invitation Flow
export {
  createInvitation,
  acceptInvitation,
  revokeInvitation,
  InvitationError,
} from "./invitation";

// Feature Flags
export { isFeatureEnabled, invalidateFlagCache } from "./feature-flag";

// System Context — BullMQ workers, service-to-service calls (ARCHITECTURE.md § 13)
export {
  createSystemContext,
  type SystemContext,
  type SystemProcessName,
} from "./system-context";

// Platform RBAC & Lifecycle
export { resolvePlatformPermissions, canPlatformAction } from "./platform-rbac";
export type { PlatformUserAuthContext } from "./platform-rbac";
export {
  evaluateStudioLifecycle,
  evaluatePlatformCapability,
  LIFECYCLE_ACCESS_MATRIX,
} from "./platform-lifecycle";
export type {
  StudioLifecycleState,
  LifecycleMatrix,
  CapabilityResolutionContext,
  CapabilityResolutionResult,
} from "./platform-lifecycle";

// P2.2 Commercial Lifecycle & Studio 360 Engines
export {
  CANONICAL_PLAN_CATALOG,
  CANONICAL_PLAN_CATALOG_V1,
  PLAN_CATALOG_VERSIONS,
  getPlanDefinition,
  CANONICAL_ADDON_CATALOG,
  PLAN_TIER_ENTITLEMENTS,
  BASE_PLAN_QUOTAS,
  PLAN_PRICING,
  UNLIMITED,
  normalizePlanTier,
  calculateSubscriptionCanonicalMrr,
  calculateSubscriptionCanonicalArr,
} from "./platform-commercial-catalog";
export type {
  PlanDefinition,
  PlanTierKey,
  QuotaMatrix,
  CommercialAddonDefinition,
  CatalogStatus,
  SubscriptionCommercialTerms,
} from "./platform-commercial-catalog";

export {
  CommercialLifecycleService,
  CANONICAL_LIFECYCLE_STATES,
  ALLOWED_LIFECYCLE_TRANSITIONS,
} from "./platform-commercial-lifecycle";
export type { TransitionLifecycleParams } from "./platform-commercial-lifecycle";

export { RenewalDunningService } from "./platform-renewal-dunning";
export {
  StudioOverridesService,
  CAPABILITY_CATALOG,
} from "./platform-studio-overrides";
export { StudioHealthService } from "./platform-studio-health";
export type { StudioHealthBreakdown } from "./platform-studio-health";

// P2.3 Zero-SSH Operations Console Engines
export {
  DataRedactionService,
  QueueOperationsService,
  ScheduledJobRegistryService,
  PaymentEventConsoleService,
  PlatformReconciliationError,
  DeveloperWebhookOperationsService,
  IncidentsService,
  OperationsHealthService,
  KNOWN_SYSTEM_QUEUES,
  CANONICAL_SCHEDULED_JOBS,
} from "./platform-operations";
export type {
  JobReplaySafety,
  JobDefinitionMetadata,
  PlatformJobDetail,
  ScheduledJobDef,
} from "./platform-operations";

// B1.1 Production Environment Hardening
export {
  validateEnvironment,
  EnvironmentValidationError,
} from "./env-validator";
export type { ValidatedEnvironment } from "./env-validator";

// P1.4 & P1.5 Unified Identity & Workspace Engine
export {
  resolveUserWorkspaces,
  getUserWorkspaceContext,
  getDestinationForRole,
  getRoleDisplayLabel,
  getRoleTier,
  groupStudioWorkspaces,
} from "./workspace-resolver";
export type {
  ResolvedWorkspaceRole,
  ResolvedWorkspace,
  UserWorkspaceResolution,
  StudioDashboardTier,
  StudioDashboardTitle,
  GroupedStudioWorkspace,
} from "./workspace-resolver";
// P2.4-R.1 Privileged Session & Impersonation Policy
export {
  createSignedImpersonationToken,
  verifySignedImpersonationToken,
  validateImpersonationSession,
  assertImpersonationAllows,
  ImpersonationPolicyViolationError,
  SENSITIVE_IMPERSONATION_ACTIONS,
  DEFAULT_IMPERSONATE_SECRET,
} from "./impersonation-policy";
export type {
  ImpersonationMode,
  ImpersonationSessionClaims,
  ImpersonationValidationParams,
  ImpersonationValidationResult,
  SensitiveImpersonationAction,
} from "./impersonation-policy";

// Gate R2: Canonical Platform Plan Entitlement Resolver
export {
  resolveEffectivePlanTier,
  resolvePlatformPlanTier,
  resolveBillingVsEntitlement,
} from "./platform-plan-resolver";
export type {
  PlanResolutionTarget,
  BillingVsEntitlementResult,
} from "./platform-plan-resolver";

// STUVIN Edition Resolver (Cloud vs Community Open Source Single-Studio)
export {
  getStuvinEdition,
  isCommunityEdition,
  isCloudEdition,
  COMMUNITY_TENANT_CACHE_KEY,
} from "./edition";
export type { StuvinEdition } from "./edition";
