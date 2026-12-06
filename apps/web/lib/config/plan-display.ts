/**
 * apps/web/lib/config/plan-display.ts
 *
 * Canonical plan tier display names — used across the entire system.
 * Maps internal DB enum values (FREE | STARTER | PROFESSIONAL | ENTERPRISE)
 * to user-facing product names (Free | Starter | Pro | Scale).
 *
 * DO NOT hardcode "ENTERPRISE" or "PROFESSIONAL" in the UI.
 * Always use these helpers for consistent display.
 */

export type DbPlanTier = 'FREE' | 'STARTER' | 'PRO' | 'SCALE' | 'PROFESSIONAL' | 'ENTERPRISE'
export type DisplayPlanTier = 'FREE' | 'STARTER' | 'PRO' | 'SCALE'

/** Maps DB enum → internal normalized key */
export const DB_TO_PLAN_KEY: Record<string, DisplayPlanTier> = {
  FREE: 'FREE',
  STARTER: 'STARTER',
  PRO: 'PRO',
  SCALE: 'SCALE',
  PROFESSIONAL: 'PRO',
  ENTERPRISE: 'SCALE',
}

/** Maps internal key → user-facing product name */
export const PLAN_NAMES: Record<DisplayPlanTier, string> = {
  FREE: 'Free',
  STARTER: 'Starter',
  PRO: 'Pro',
  SCALE: 'Scale',
}

/** Maps DB enum → user-facing product name (one-step shortcut) */
export const DB_PLAN_DISPLAY_NAMES: Record<string, string> = {
  FREE: 'Free',
  STARTER: 'Starter',
  PRO: 'Pro',
  SCALE: 'Scale',
  PROFESSIONAL: 'Pro',
  ENTERPRISE: 'Scale',
}

/** Maps internal key → rank number for gating comparisons */
export const PLAN_RANK: Record<DisplayPlanTier, number> = {
  FREE: 0,
  STARTER: 1,
  PRO: 2,
  SCALE: 3,
}

/**
 * Returns the user-facing plan name from any DB tier string.
 * Safe fallback to 'Free' if unknown.
 *
 * @example
 * getPlanDisplayName('ENTERPRISE') → 'Scale'
 * getPlanDisplayName('PROFESSIONAL') → 'Pro'
 * getPlanDisplayName('FREE') → 'Free'
 */
export function getPlanDisplayName(dbTier?: string | null): string {
  if (!dbTier) return 'Free'
  return DB_PLAN_DISPLAY_NAMES[dbTier] ?? 'Free'
}

/**
 * Returns the normalized internal plan key from a DB tier string.
 * Used for gating comparisons.
 */
export function getPlanKey(dbTier?: string | null): DisplayPlanTier {
  if (!dbTier) return 'FREE'
  return DB_TO_PLAN_KEY[dbTier] ?? 'FREE'
}

/**
 * Checks if a given org plan meets the required plan tier.
 */
export function isPlanEligible(orgDbTier: string | null | undefined, requiredKey: DisplayPlanTier): boolean {
  const orgKey = getPlanKey(orgDbTier)
  return PLAN_RANK[orgKey] >= PLAN_RANK[requiredKey]
}
