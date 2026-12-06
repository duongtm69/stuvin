/**
 * lib/feature-flags.ts
 *
 * Server-side feature flag helpers.
 * Enforces feature flags at the API layer — not just navigation.
 */

import { prisma, platformPrisma } from '@stuvin/db'

const DEFAULT_ENABLED_FLAGS = new Set([
  'feature_inbox_enabled',
  'feature_community_enabled',
  'feature_marketing_enabled',
  'feature_marketing_automation_enabled',
  'feature_appointments_enabled',
  'feature_pos_enabled',
  'feature_offerings_enabled',
])

/**
 * Check if a feature flag is enabled for an organization.
 * Defaults to true for core features if not explicitly overridden.
 */
export async function isFeatureEnabled(organizationId: string, flagKey: string): Promise<boolean> {
  const db = platformPrisma ?? prisma
  const flag = await db.featureFlag.findUnique({
    where: { organizationId_key: { organizationId, key: flagKey } },
    select: { enabled: true },
  })
  if (flag !== null) return flag.enabled
  return DEFAULT_ENABLED_FLAGS.has(flagKey)
}

/**
 * Load all feature flags for an organization as a Record.
 * Use for bulk access (e.g. layout rendering).
 */
export async function getFeatureFlags(organizationId: string): Promise<Record<string, boolean>> {
  const db = platformPrisma ?? prisma
  const flags = await db.featureFlag.findMany({
    where: { organizationId },
    select: { key: true, enabled: true },
  })
  const baseDefaults: Record<string, boolean> = {
    feature_inbox_enabled: true,
    feature_community_enabled: true,
    feature_marketing_enabled: true,
    feature_appointments_enabled: true,
    feature_pos_enabled: true,
  }
  return {
    ...baseDefaults,
    ...Object.fromEntries(flags.map((f) => [f.key, f.enabled])),
  }
}

/**
 * Throw 403 if a feature flag is not enabled for an organization.
 * Use at the start of API route handlers to gate entire feature areas.
 */
export async function requireFeatureFlag(organizationId: string, flagKey: string): Promise<void> {
  const enabled = await isFeatureEnabled(organizationId, flagKey)
  if (!enabled) {
    throw Object.assign(new Error(`Feature '${flagKey}' is not enabled for this organization`), {
      statusCode: 403,
      code: 'FEATURE_DISABLED',
    })
  }
}
