/**
 * packages/entitlement/src/eligibility.ts
 *
 * CANONICAL BOOKING ELIGIBILITY AUTHORITY (Domain 06)
 *
 * Enforces the frozen product rules:
 * 1. status === 'ACTIVE' (fails closed for PAUSED, EXPIRED, CANCELLED, REVOKED, PENDING)
 * 2. validFrom <= relevant service/session time (if defined)
 * 3. validUntil >= relevant service/session end time (if defined)
 * 4. remainingCredits === null (unlimited) OR remainingCredits > 0
 * 5. Scope validation: matches requested offering / service / location if applicable
 *
 * Clock expiry, not background worker, is the true access authority.
 */

export interface EntitlementEligibilityInput {
  entitlement: {
    id: string
    organizationId: string
    customerId: string
    status: string
    validFrom?: Date | string | null | undefined
    validUntil?: Date | string | null | undefined
    remainingCredits?: number | null | undefined
    initialCredits?: number | null | undefined
    offeringId?: string | null | undefined
  }
  sessionTime: Date | string
  sessionEndTime?: Date | string | null | undefined
  scope?: {
    offeringId?: string | null | undefined
    locationId?: string | null | undefined
    serviceType?: string | null | undefined
  } | undefined
}

export type IneligibilityReason =
  | 'INACTIVE_STATUS'
  | 'PAUSED'
  | 'EXPIRED_STATUS'
  | 'CANCELLED'
  | 'REVOKED'
  | 'PENDING'
  | 'NOT_YET_VALID'
  | 'CLOCK_EXPIRED'
  | 'ZERO_CREDIT'
  | 'NEGATIVE_CREDIT'
  | 'SCOPE_MISMATCH'

export interface EntitlementEligibilityResult {
  eligible: boolean
  reason?: IneligibilityReason
  details?: string
  isUnlimited: boolean
  remainingCredits: number | null
}

/**
 * Authoritative function to evaluate whether an entitlement is operational
 * for a specific booking / session time.
 */
export function evaluateEntitlementEligibility(
  input: EntitlementEligibilityInput,
): EntitlementEligibilityResult {
  const { entitlement, sessionTime, sessionEndTime, scope } = input
  const sessionStart = sessionTime instanceof Date ? sessionTime : new Date(sessionTime)
  const sessionEnd = sessionEndTime
    ? sessionEndTime instanceof Date
      ? sessionEndTime
      : new Date(sessionEndTime)
    : sessionStart

  const remaining = entitlement.remainingCredits
  const isUnlimited = remaining === null

  // 1. Status Check (Must be ACTIVE)
  if (entitlement.status !== 'ACTIVE') {
    let reason: IneligibilityReason = 'INACTIVE_STATUS'
    if (entitlement.status === 'PAUSED') reason = 'PAUSED'
    else if (entitlement.status === 'EXPIRED') reason = 'EXPIRED_STATUS'
    else if (entitlement.status === 'CANCELLED') reason = 'CANCELLED'
    else if (entitlement.status === 'REVOKED') reason = 'REVOKED'
    else if (entitlement.status === 'PENDING') reason = 'PENDING'

    return {
      eligible: false,
      reason,
      details: `Entitlement status is '${entitlement.status}', required 'ACTIVE'`,
      isUnlimited,
      remainingCredits: remaining ?? null,
    }
  }

  // 2. Future Validity Check (validFrom <= sessionStart)
  if (entitlement.validFrom) {
    const validFromDate =
      entitlement.validFrom instanceof Date ? entitlement.validFrom : new Date(entitlement.validFrom)
    if (validFromDate.getTime() > sessionStart.getTime()) {
      return {
        eligible: false,
        reason: 'NOT_YET_VALID',
        details: `Entitlement validFrom (${validFromDate.toISOString()}) is after session start (${sessionStart.toISOString()})`,
        isUnlimited,
        remainingCredits: remaining ?? null,
      }
    }
  }

  // 3. Clock Expiry Check (validUntil >= sessionEnd)
  if (entitlement.validUntil) {
    const validUntilDate =
      entitlement.validUntil instanceof Date ? entitlement.validUntil : new Date(entitlement.validUntil)
    if (validUntilDate.getTime() < sessionEnd.getTime()) {
      return {
        eligible: false,
        reason: 'CLOCK_EXPIRED',
        details: `Entitlement validUntil (${validUntilDate.toISOString()}) has expired for session end (${sessionEnd.toISOString()})`,
        isUnlimited,
        remainingCredits: remaining ?? null,
      }
    }
  }

  // 4. Credit Balance Check
  if (!isUnlimited) {
    if (remaining === undefined || remaining === null || remaining <= 0) {
      return {
        eligible: false,
        reason: remaining !== undefined && remaining !== null && remaining < 0 ? 'NEGATIVE_CREDIT' : 'ZERO_CREDIT',
        details: `Insufficient credits: remainingCredits is ${remaining}`,
        isUnlimited: false,
        remainingCredits: remaining ?? 0,
      }
    }
  }

  // 5. Scope Check (if scope restriction provided)
  if (scope?.offeringId && entitlement.offeringId && entitlement.offeringId !== scope.offeringId) {
    return {
      eligible: false,
      reason: 'SCOPE_MISMATCH',
      details: `Entitlement offeringId '${entitlement.offeringId}' does not match requested offering '${scope.offeringId}'`,
      isUnlimited,
      remainingCredits: remaining ?? null,
    }
  }

  // 6. Cross-branch / Location availability check
  const entAny = entitlement as unknown as { offering?: { isAllLocations?: boolean; locationAvailabilities?: Array<{ locationId: string }> } }
  if (scope?.locationId && entAny.offering) {
    const off = entAny.offering
    if (off.isAllLocations === false && Array.isArray(off.locationAvailabilities) && off.locationAvailabilities.length > 0) {
      const isAllowed = off.locationAvailabilities.some((la) => la.locationId === scope.locationId)
      if (!isAllowed) {
        return {
          eligible: false,
          reason: 'SCOPE_MISMATCH',
          details: `Thẻ tập không áp dụng cho cơ sở '${scope.locationId}'. Chỉ áp dụng cho các cơ sở được chỉ định.`,
          isUnlimited,
          remainingCredits: remaining ?? null,
        }
      }
    }
  }

  return {
    eligible: true,
    isUnlimited,
    remainingCredits: remaining ?? null,
  }
}

export interface MinimalEntitlementForFEFO {
  id: string
  organizationId: string
  customerId: string
  status: string
  validFrom?: Date | string | null | undefined
  validUntil?: Date | string | null | undefined
  remainingCredits?: number | null | undefined
  initialCredits?: number | null | undefined
  offeringId?: string | null | undefined
  createdAt: Date | string
}

/**
 * FEFO (First Expire, First Out) selection among strictly eligible candidates.
 *
 * Deterministic Tie-Breaker:
 * 1. validUntil ASC (nulls last for unlimited / no-expiry passes)
 * 2. createdAt ASC (earliest granted pass first)
 * 3. id ASC (lexicographical tie-breaker)
 */
export function selectBestEntitlementFEFO<T extends MinimalEntitlementForFEFO>(
  candidates: T[],
  sessionTime: Date | string,
  sessionEndTime?: Date | string | null | undefined,
  scope?: {
    offeringId?: string | null | undefined
    locationId?: string | null | undefined
    serviceType?: string | null | undefined
  } | undefined,
): T | null {
  // 1. Filter strictly by canonical eligibility
  const eligibleCandidates = candidates.filter((ent) => {
    const check = evaluateEntitlementEligibility({
      entitlement: ent,
      sessionTime,
      sessionEndTime,
      scope,
    })
    return check.eligible
  })

  if (eligibleCandidates.length === 0) {
    return null
  }

  // 2. Sort FEFO with deterministic tie-breaker
  eligibleCandidates.sort((a, b) => {
    // validUntil ASC, nulls last
    const aUntil = a.validUntil ? new Date(a.validUntil).getTime() : Infinity
    const bUntil = b.validUntil ? new Date(b.validUntil).getTime() : Infinity
    if (aUntil !== bUntil) {
      return aUntil - bUntil
    }

    // createdAt ASC
    const aCreated = new Date(a.createdAt).getTime()
    const bCreated = new Date(b.createdAt).getTime()
    if (aCreated !== bCreated) {
      return aCreated - bCreated
    }

    // id ASC
    return a.id.localeCompare(b.id)
  })

  return eligibleCandidates[0] ?? null
}
