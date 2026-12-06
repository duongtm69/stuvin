/**
 * packages/finance/src/subscription/member-subscription-state-machine.ts
 *
 * Centralized State Machine for MemberSubscription (R4A-2).
 * Strictly defines allowed state transitions and fails closed on illegal transitions.
 */

import {
  type MemberSubscriptionStatus,
  InvalidSubscriptionTransitionError,
} from './member-subscription.types.ts'

const ALLOWED_TRANSITIONS: Record<MemberSubscriptionStatus, readonly MemberSubscriptionStatus[]> = {
  PENDING: ['ACTIVE', 'CANCELED', 'EXPIRED'],
  ACTIVE: ['PAST_DUE', 'PAUSED', 'CANCELING', 'CANCELED', 'EXPIRED'],
  PAST_DUE: ['ACTIVE', 'SUSPENDED', 'CANCELED', 'EXPIRED'],
  PAUSED: ['ACTIVE', 'CANCELED', 'EXPIRED'],
  SUSPENDED: ['ACTIVE', 'CANCELED', 'EXPIRED'],
  CANCELING: ['ACTIVE', 'CANCELED', 'EXPIRED'],
  CANCELED: ['EXPIRED'],
  EXPIRED: [],  // Strictly Terminal
}

/**
 * Validates whether a state transition from `currentStatus` to `nextStatus` is legal.
 * Throws InvalidSubscriptionTransitionError if the transition is disallowed.
 */
export function validateSubscriptionTransition(
  currentStatus: MemberSubscriptionStatus,
  nextStatus: MemberSubscriptionStatus,
  reason?: string,
): void {
  if (currentStatus === nextStatus) {
    return // No-op idempotent transition
  }

  const allowed = ALLOWED_TRANSITIONS[currentStatus]
  if (!allowed || !allowed.includes(nextStatus)) {
    throw new InvalidSubscriptionTransitionError(currentStatus, nextStatus, reason)
  }
}

/**
 * Pure predicate to check if a transition is legal without throwing.
 */
export function canTransitionSubscription(
  currentStatus: MemberSubscriptionStatus,
  nextStatus: MemberSubscriptionStatus,
): boolean {
  if (currentStatus === nextStatus) return true
  const allowed = ALLOWED_TRANSITIONS[currentStatus]
  return !!allowed && allowed.includes(nextStatus)
}
