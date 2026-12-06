import { withTenantContext, type Prisma } from '@stuvin/db'
import {
  LoyaltyProgramRepository,
  LoyaltyAccountRepository,
} from './loyalty.repository'
import {
  type EarnPointsInput,
  type RedeemPointsInput,
  type RedeemPointsResult,
  type LoyaltyTransactionResult,
  type LoyaltyProgramWithTiers,
  type LoyaltyAccountWithTier,
  ProgramNotActiveError,
  InsufficientPointsError,
  ConcurrencyConflictError,
} from './loyalty.types'
import type { UpdateProgramInput, UpsertTierInput } from './loyalty.validator'

export class LoyaltyService {
  private programRepo = new LoyaltyProgramRepository()
  private accountRepo = new LoyaltyAccountRepository()

  private async acquireAccountLock(tx: Prisma.TransactionClient, orgId: string, customerId: string): Promise<void> {
    const lockKey = `loyalty_acc:${orgId}:${customerId}`
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
  }

  /**
   * Get the active loyalty program with tiers for an organization, or create a default one.
   */
  async getOrCreateProgram(organizationId: string): Promise<LoyaltyProgramWithTiers> {
    return withTenantContext(organizationId, async (tx) => {
      await tx.organization.findUniqueOrThrow({ where: { id: organizationId, deletedAt: null } })
      const lockKey = `loyalty_program:${organizationId}`
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
      const existing = await tx.loyaltyProgram.findUnique({
        where: { organizationId },
        include: { tiers: { orderBy: { position: 'asc' } } },
      })
      if (existing) {
        if (existing.deletedAt) throw new ProgramNotActiveError(organizationId)
        return existing
      }
      return tx.loyaltyProgram.create({
        data: {
          organizationId,
          name: 'Studio Rewards',
          status: 'ACTIVE',
          pointsPer1000Vnd: 1,
          pointsForCheckIn: 5,
          pointsForReferral: 100,
          pointsPerCredit: 100,
          tiers: {
            create: [
              { organizationId, name: 'Bronze', minPoints: 0, bonusMultiplier: 1, position: 1 },
              { organizationId, name: 'Silver', minPoints: 500, bonusMultiplier: 1.25, position: 2 },
              { organizationId, name: 'Gold', minPoints: 1500, bonusMultiplier: 1.5, position: 3 },
            ],
          },
        },
        include: { tiers: { orderBy: { position: 'asc' } } },
      })
    })
  }

  /**
   * Update program settings
   */
  async updateProgram(organizationId: string, input: UpdateProgramInput): Promise<LoyaltyProgramWithTiers> {
    await this.getOrCreateProgram(organizationId)
    await this.programRepo.upsertProgram(organizationId, input)
    return (await this.programRepo.findByOrg(organizationId))!
  }

  /**
   * Upsert a loyalty tier
   */
  async upsertTier(organizationId: string, programId: string, input: UpsertTierInput) {
    return this.programRepo.upsertTier(organizationId, programId, {
      name: input.name,
      minPoints: input.minPoints,
      bonusMultiplier: input.bonusMultiplier,
      position: input.position,
      ...(input.perks !== undefined ? { perks: input.perks as Prisma.InputJsonValue } : {}),
    })
  }

  /**
   * Get customer's loyalty account and tier status
   */
  async getAccount(organizationId: string, customerId: string): Promise<LoyaltyAccountWithTier> {
    const program = await this.getOrCreateProgram(organizationId)
    const existing = await this.accountRepo.findByCustomer(organizationId, customerId, program.id)
    if (existing) {
      return { ...existing, program }
    }

    const created = await this.accountRepo.upsertAccount(organizationId, customerId, program.id)
    return {
      ...created,
      tier: null,
      program,
    }
  }

  /**
   * Award loyalty points to a customer with idempotency, concurrency safety, and tier promotion.
   */
  async earnPoints(input: EarnPointsInput): Promise<LoyaltyTransactionResult> {
    const program = await this.getOrCreateProgram(input.organizationId)
    if (program.status !== 'ACTIVE') {
      throw new ProgramNotActiveError(input.organizationId)
    }

    return withTenantContext(input.organizationId, (tx) => this.earnPointsInTransaction(tx, input, program))
  }

  async earnPointsInTransaction(
    tx: Prisma.TransactionClient,
    input: EarnPointsInput,
    program: LoyaltyProgramWithTiers,
  ): Promise<LoyaltyTransactionResult> {
      const currentProgram = await tx.loyaltyProgram.findUniqueOrThrow({ where: { id: program.id, organizationId: input.organizationId } })
      if (program.organizationId !== input.organizationId || currentProgram.status !== 'ACTIVE' || currentProgram.deletedAt) {
        throw new ProgramNotActiveError(input.organizationId)
      }
      if (!Number.isSafeInteger(input.points) || input.points <= 0 || input.type === 'REDEEM') {
        throw new Error('Points earned must be a positive integer with an earning transaction type')
      }
      await tx.customerProfile.findUniqueOrThrow({
        where: { id: input.customerId, organizationId: input.organizationId, deletedAt: null },
      })
      await this.acquireAccountLock(tx, input.organizationId, input.customerId)

      // 1. Idempotency check
      const existingTx = await tx.loyaltyTransaction.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
      })
      if (existingTx) {
        if (existingTx.customerId !== input.customerId || existingTx.type !== input.type ||
            existingTx.sourceType !== input.sourceType || existingTx.sourceId !== input.sourceId) {
          throw new Error('IDEMPOTENCY_CONFLICT')
        }
        const account = await tx.loyaltyAccount.findUniqueOrThrow({
          where: { id: existingTx.accountId },
          include: { tier: true },
        })
        return {
          success: true,
          pointsEarned: existingTx.points,
          newBalance: account.currentPoints,
          newLifetimePoints: account.lifetimePoints,
          tierChanged: false,
          newTier: account.tier,
        }
      }

      // 2. Load or create account inside tx
      let account = await tx.loyaltyAccount.findUnique({
        where: {
          organizationId_customerId_programId: {
            organizationId: input.organizationId,
            customerId: input.customerId,
            programId: program.id,
          },
        },
        include: { tier: true },
      })

      if (!account) {
        account = await tx.loyaltyAccount.create({
          data: {
            organizationId: input.organizationId,
            customerId: input.customerId,
            programId: program.id,
          },
          include: { tier: true },
        })
      }

      // 3. Calculate points with tier multiplier
      const multiplier = account.tier?.bonusMultiplier ?? 1.0
      const calculatedPoints = Math.max(1, Math.round(input.points * multiplier))

      const newBalance = account.currentPoints + calculatedPoints
      const newLifetime = account.lifetimePoints + calculatedPoints

      // 4. Check for tier upgrade
      const eligibleTier = await tx.loyaltyTier.findFirst({
        where: {
          programId: program.id,
          minPoints: { lte: newLifetime },
        },
        orderBy: { minPoints: 'desc' },
      })

      const tierChanged = eligibleTier?.id !== account.currentTierId

      // 5. Update account with OCC
      const updateResult = await tx.loyaltyAccount.updateMany({
        where: {
          id: account.id,
          version: account.version,
        },
        data: {
          currentPoints: newBalance,
          lifetimePoints: newLifetime,
          currentTierId: eligibleTier?.id ?? null,
          version: { increment: 1 },
        },
      })

      if (updateResult.count === 0) {
        throw new ConcurrencyConflictError()
      }

      // 6. Record transaction
      await tx.loyaltyTransaction.create({
        data: {
          organizationId: input.organizationId,
          customerId: input.customerId,
          accountId: account.id,
          type: input.type,
          points: calculatedPoints,
          balanceAfter: newBalance,
          lifetimeAfter: newLifetime,
          sourceType: input.sourceType,
          sourceId: input.sourceId,
          description: input.description ?? `Points earned via ${input.sourceType}`,
          idempotencyKey: input.idempotencyKey,
        },
      })

      return {
        success: true,
        pointsEarned: calculatedPoints,
        newBalance,
        newLifetimePoints: newLifetime,
        tierChanged,
        newTier: eligibleTier ?? null,
      }
  }

  /**
   * Redeem loyalty points for class credits.
   */
  async redeemPoints(input: RedeemPointsInput): Promise<RedeemPointsResult> {
    const program = await this.getOrCreateProgram(input.organizationId)
    if (program.status !== 'ACTIVE') {
      throw new ProgramNotActiveError(input.organizationId)
    }

    const pointsNeeded = input.credits * program.pointsPerCredit
    if (!Number.isSafeInteger(input.credits) || input.credits <= 0 || !Number.isSafeInteger(pointsNeeded) || pointsNeeded <= 0) {
      throw new Error('Credits and points required must be positive integers')
    }

    return withTenantContext(input.organizationId, async (tx) => {
      const currentProgram = await tx.loyaltyProgram.findUniqueOrThrow({ where: { id: program.id, organizationId: input.organizationId } })
      if (currentProgram.status !== 'ACTIVE' || currentProgram.deletedAt) throw new ProgramNotActiveError(input.organizationId)
      await tx.customerProfile.findUniqueOrThrow({
        where: { id: input.customerId, organizationId: input.organizationId, deletedAt: null },
      })
      await this.acquireAccountLock(tx, input.organizationId, input.customerId)

      // 1. Idempotency check
      const existingTx = await tx.loyaltyTransaction.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
      })
      if (existingTx) {
        if (existingTx.customerId !== input.customerId || existingTx.type !== 'REDEEM') {
          throw new Error('IDEMPOTENCY_CONFLICT')
        }
        const entitlement = await tx.entitlement.findUniqueOrThrow({
          where: { id: existingTx.sourceId, organizationId: input.organizationId, customerId: input.customerId },
        })
        if (entitlement.initialCredits !== input.credits) throw new Error('IDEMPOTENCY_CONFLICT')
        const account = await tx.loyaltyAccount.findUniqueOrThrow({
          where: { id: existingTx.accountId },
        })
        return {
          success: true,
          pointsRedeemed: Math.abs(existingTx.points),
          creditsGranted: entitlement.initialCredits,
          newBalance: account.currentPoints,
          entitlementId: existingTx.sourceId,
        }
      }

      // 2. Load account
      const account = await tx.loyaltyAccount.findUnique({
        where: {
          organizationId_customerId_programId: {
            organizationId: input.organizationId,
            customerId: input.customerId,
            programId: program.id,
          },
        },
      })

      if (!account || account.currentPoints < pointsNeeded) {
        throw new InsufficientPointsError(pointsNeeded, account?.currentPoints ?? 0)
      }

      const newBalance = account.currentPoints - pointsNeeded

      // 3. Update account with OCC
      const updateResult = await tx.loyaltyAccount.updateMany({
        where: {
          id: account.id,
          version: account.version,
          currentPoints: { gte: pointsNeeded },
        },
        data: {
          currentPoints: newBalance,
          version: { increment: 1 },
        },
      })

      if (updateResult.count === 0) {
        throw new ConcurrencyConflictError()
      }

      // 4. Ensure a system loyalty reward offering exists and create an entitlement record
      let offering = await tx.offering.findFirst({
        where: { organizationId: input.organizationId, name: 'Loyalty Reward Credit Pack', deletedAt: null },
      })
      if (!offering) {
        offering = await tx.offering.create({
          data: {
            organizationId: input.organizationId,
            name: 'Loyalty Reward Credit Pack',
            description: 'System offering for loyalty points redemption',
            type: 'CREDIT_PACK',
            status: 'ACTIVE',
          },
        })
      }

      const entitlement = await tx.entitlement.create({
        data: {
          organizationId: input.organizationId,
          customerId: input.customerId,
          offeringId: offering.id,
          status: 'ACTIVE',
          initialCredits: input.credits,
          remainingCredits: input.credits,
          validFrom: new Date(),
          validUntil: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000), // 90 days validity
        },
      })

      await tx.creditLedgerEntry.create({
        data: {
          organizationId: input.organizationId,
          customerId: input.customerId,
          entitlementId: entitlement.id,
          type: 'CREDIT_GRANTED',
          amount: input.credits,
          balanceAfter: input.credits,
          sourceType: 'LOYALTY_REDEMPTION',
          sourceId: entitlement.id,
          idempotencyKey: `loyalty-grant:${entitlement.id}`,
        },
      })

      // 5. Record transaction in ledger
      await tx.loyaltyTransaction.create({
        data: {
          organizationId: input.organizationId,
          customerId: input.customerId,
          accountId: account.id,
          type: 'REDEEM',
          points: -pointsNeeded,
          balanceAfter: newBalance,
          lifetimeAfter: account.lifetimePoints,
          sourceType: 'REDEMPTION',
          sourceId: entitlement.id,
          description: `Redeemed ${pointsNeeded} points for ${input.credits} credits`,
          idempotencyKey: input.idempotencyKey,
        },
      })

      return {
        success: true,
        pointsRedeemed: pointsNeeded,
        creditsGranted: input.credits,
        newBalance,
        entitlementId: entitlement.id,
      }
    })
  }

  /**
   * List customer points transactions
   */
  async listTransactions(
    organizationId: string,
    customerId: string,
    options: { limit?: number; cursor?: string } = {},
  ) {
    return this.accountRepo.listTransactions(organizationId, customerId, options)
  }
}
