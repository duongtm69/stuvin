import type {
  LoyaltyProgram,
  LoyaltyTier,
  LoyaltyAccount,
  LoyaltyTransaction,
  ReferralCode,
  ReferralEvent,
  LoyaltyProgramStatus,
  LoyaltyTransactionType,
  ReferralCodeStatus,
  ReferralEventStatus,
} from '@stuvin/db'

export type {
  LoyaltyProgram,
  LoyaltyTier,
  LoyaltyAccount,
  LoyaltyTransaction,
  ReferralCode,
  ReferralEvent,
  LoyaltyProgramStatus,
  LoyaltyTransactionType,
  ReferralCodeStatus,
  ReferralEventStatus,
}

export interface LoyaltyAccountWithTier extends LoyaltyAccount {
  tier: LoyaltyTier | null
  program: LoyaltyProgram
}

export interface LoyaltyProgramWithTiers extends LoyaltyProgram {
  tiers: LoyaltyTier[]
}

export interface EarnPointsInput {
  organizationId: string
  customerId: string
  type: LoyaltyTransactionType
  points: number
  sourceType: string
  sourceId: string
  description?: string
  idempotencyKey: string
}

export interface RedeemPointsInput {
  organizationId: string
  customerId: string
  credits: number
  idempotencyKey: string
}

export interface RedeemPointsResult {
  success: true
  pointsRedeemed: number
  creditsGranted: number
  newBalance: number
  entitlementId: string
}

export interface LoyaltyTransactionResult {
  success: true
  pointsEarned: number
  newBalance: number
  newLifetimePoints: number
  tierChanged?: boolean
  newTier?: LoyaltyTier | null
}

export class LoyaltyError extends Error {
  constructor(
    public readonly code: string,
    message: string,
  ) {
    super(message)
    this.name = 'LoyaltyError'
  }
}
export class InsufficientPointsError extends LoyaltyError {
  constructor(required: number, available: number) {
    super('INSUFFICIENT_POINTS', `Insufficient points: required ${required}, available ${available}`)
  }
}
export class ProgramNotActiveError extends LoyaltyError {
  constructor(orgId: string) {
    super('PROGRAM_NOT_ACTIVE', `Loyalty program for organization ${orgId} is not active`)
  }
}
export class ReferralCodeNotFoundError extends LoyaltyError {
  constructor(code: string) {
    super('REFERRAL_CODE_NOT_FOUND', `Referral code not found: ${code}`)
  }
}
export class ReferralAlreadyUsedError extends LoyaltyError {
  constructor(refereeId: string) {
    super('REFERRAL_ALREADY_USED', `Customer ${refereeId} has already used a referral code`)
  }
}
export class SelfReferralError extends LoyaltyError {
  constructor() {
    super('SELF_REFERRAL', 'A customer cannot refer themselves')
  }
}
export class ConcurrencyConflictError extends LoyaltyError {
  constructor() {
    super('CONCURRENCY_CONFLICT', 'Account was modified concurrently. Please retry.')
  }
}
