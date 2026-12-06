/**
 * loyalty.policies.ts — Permission keys for the Loyalty domain.
 *
 * These keys must match the RolePermission.permissionKey values in the database.
 * Callers (API routes) are responsible for checking permissions before invoking services.
 */

export const LOYALTY_PERMISSIONS = {
  read: 'loyalty.read',
  write: 'loyalty.write',
  settings_write: 'loyalty.settings.write',
  referral_qualify: 'loyalty.referral.qualify',
} as const

export type LoyaltyPermissionKey = (typeof LOYALTY_PERMISSIONS)[keyof typeof LOYALTY_PERMISSIONS]
