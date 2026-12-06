/**
 * loyalty.events.ts — Domain events published by the Loyalty domain.
 *
 * Subscribers (notification, marketing automation) listen for these events
 * via the Event Bus (packages/events).
 */

export interface LoyaltyPointsEarnedPayload {
  organizationId: string
  customerId: string
  accountId: string
  type: string
  pointsEarned: number
  newBalance: number
  newLifetimePoints: number
  sourceType: string
  sourceId: string
  tierChanged: boolean
  newTierName?: string
  idempotencyKey: string
  occurredAt: string
}

export interface LoyaltyPointsRedeemedPayload {
  organizationId: string
  customerId: string
  accountId: string
  pointsRedeemed: number
  creditsGranted: number
  newBalance: number
  entitlementId: string
  idempotencyKey: string
  occurredAt: string
}

export interface ReferralQualifiedPayload {
  organizationId: string
  referrerId: string
  refereeId: string
  referralCodeId: string
  rewardEntitlementId: string | null
  idempotencyKey: string
  occurredAt: string
}

export const LOYALTY_EVENTS = {
  POINTS_EARNED: 'loyalty.points_earned',
  POINTS_REDEEMED: 'loyalty.points_redeemed',
  REFERRAL_QUALIFIED: 'loyalty.referral_qualified',
} as const
