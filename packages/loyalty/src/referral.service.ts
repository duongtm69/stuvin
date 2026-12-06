import { withTenantContext, type Prisma } from '@stuvin/db'
import { ReferralRepository } from './referral.repository'
import { LoyaltyService } from './loyalty.service'
import {
  ReferralCodeNotFoundError,
  ReferralAlreadyUsedError,
  SelfReferralError,
  ProgramNotActiveError,
} from './loyalty.types'
import { createHash } from 'node:crypto'

export interface QualifyReferralInput {
  organizationId: string
  referralCode: string
  newCustomerId: string
  idempotencyKey: string
}

export interface QualifyReferralResult {
  success: true
  referrerId: string
  refereeId: string
  rewardGranted: boolean
  rewardEntitlementId: string | null
  referrerPointsAwarded: number
}

export interface RegisterReferralInput {
  organizationId: string
  referralCode: string
  refereeCustomerId: string
  idempotencyKey?: string
}

export interface RegisterReferralResult {
  success: true
  referralEventId: string
  referrerId: string
  refereeId: string
  refereeRewardGranted: boolean
  refereeEntitlementId: string | null
}

export interface SettleReferralOnAttendanceInput {
  organizationId: string
  refereeCustomerId: string
  enrollmentId: string
  classSessionId?: string | null
}

export interface SettleReferralOnAttendanceResult {
  settled: boolean
  referralEventId?: string
  referrerId?: string
  rewardAmount?: number
  rewardType?: 'CLASS_CREDIT' | 'MONEY_CREDIT'
  rewardEntitlementId?: string | null
  reason?: string
}

export class ReferralService {
  private referralRepo = new ReferralRepository()
  private loyaltyService = new LoyaltyService()

  private async acquireRefereeLock(tx: Prisma.TransactionClient, orgId: string, refereeId: string): Promise<void> {
    const lockKey = `referral_ref:${orgId}:${refereeId}`
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`
  }

  /**
   * Generates a deterministic, clean referral code for a customer.
   */
  static generateCode(customerId: string): string {
    const suffix = createHash('sha256').update(customerId).digest('hex').slice(0, 6).toUpperCase()
    return `REF-${suffix}`
  }

  /**
   * Get existing active referral code or create one.
   */
  async getOrCreateReferralCode(
    organizationId: string,
    customerId: string,
    customCode?: string,
  ) {
    const existing = await this.referralRepo.findByCustomer(organizationId, customerId)
    if (existing) {
      return existing
    }

    const codeToUse = (customCode || ReferralService.generateCode(customerId)).trim().toUpperCase()
    return this.referralRepo.createReferralCode(organizationId, customerId, codeToUse)
  }

  /**
   * Validate a referral code for a prospective customer
   */
  async validateReferralCode(organizationId: string, code: string, prospectiveRefereeId: string) {
    const referralCode = await this.referralRepo.findByCode(organizationId, code)
    if (!referralCode || referralCode.status !== 'ACTIVE' || referralCode.deletedAt !== null) {
      throw new ReferralCodeNotFoundError(code)
    }

    if (referralCode.customerId === prospectiveRefereeId) {
      throw new SelfReferralError()
    }

    const previousUse = await this.referralRepo.findReferralEventByReferee(organizationId, prospectiveRefereeId)
    if (previousUse) {
      throw new ReferralAlreadyUsedError(prospectiveRefereeId)
    }

    return {
      valid: true,
      code: referralCode.code,
      referrerId: referralCode.customerId,
    }
  }

  /**
   * Qualify a referral upon first purchase or enrollment: grants reward to both referrer and referee.
   */
  async qualifyReferral(input: QualifyReferralInput): Promise<QualifyReferralResult> {
    const referralCode = await this.referralRepo.findByCode(input.organizationId, input.referralCode)
    if (!referralCode || referralCode.status !== 'ACTIVE' || referralCode.deletedAt !== null) {
      throw new ReferralCodeNotFoundError(input.referralCode)
    }

    if (referralCode.customerId === input.newCustomerId) {
      throw new SelfReferralError()
    }

    const program = await this.loyaltyService.getOrCreateProgram(input.organizationId)

    return withTenantContext(input.organizationId, async (tx) => {
      if (program.status !== 'ACTIVE') throw new ProgramNotActiveError(input.organizationId)
      await tx.customerProfile.findUniqueOrThrow({
        where: { id: input.newCustomerId, organizationId: input.organizationId, deletedAt: null },
      })
      await tx.customerProfile.findUniqueOrThrow({
        where: { id: referralCode.customerId, organizationId: input.organizationId, deletedAt: null },
      })
      await this.acquireRefereeLock(tx, input.organizationId, input.newCustomerId)

      // 1. Idempotency check on referral event
      const existingEvent = await tx.referralEvent.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
      })
      if (existingEvent) {
        if (existingEvent.refereeId !== input.newCustomerId || existingEvent.referralCodeId !== referralCode.id) {
          throw new Error('IDEMPOTENCY_CONFLICT')
        }
        const points = await tx.loyaltyTransaction.findUnique({
          where: { idempotencyKey: `${input.idempotencyKey}:referrer_points` },
        })
        return {
          success: true as const,
          referrerId: existingEvent.referrerId,
          refereeId: existingEvent.refereeId,
          rewardGranted: existingEvent.status === 'REWARD_GRANTED',
          rewardEntitlementId: existingEvent.rewardEntitlementId,
          referrerPointsAwarded: points?.points ?? 0,
        }
      }

      // 2. Check if referee already used a code
      const alreadyReferred = await tx.referralEvent.findUnique({
        where: {
          organizationId_refereeId: {
            organizationId: input.organizationId,
            refereeId: input.newCustomerId,
          },
        },
      })
      if (alreadyReferred) {
        throw new ReferralAlreadyUsedError(input.newCustomerId)
      }

      // 3. Grant referee welcome credit entitlement
      let offering = await tx.offering.findFirst({
        where: { organizationId: input.organizationId, name: 'Referral Welcome Reward', deletedAt: null },
      })
      if (!offering) {
        offering = await tx.offering.create({
          data: {
            organizationId: input.organizationId,
            name: 'Referral Welcome Reward',
            description: 'System offering for referee welcome credit',
            type: 'CREDIT_PACK',
            status: 'ACTIVE',
          },
        })
      }

      const refereeEntitlement = await tx.entitlement.create({
        data: {
          organizationId: input.organizationId,
          customerId: input.newCustomerId,
          offeringId: offering.id,
          status: 'ACTIVE',
          initialCredits: 1, // 1 welcome credit
          remainingCredits: 1,
          validFrom: new Date(),
          validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days validity
        },
      })

      // 4. Create ReferralEvent
      const referralEvent = await tx.referralEvent.create({
        data: {
          organizationId: input.organizationId,
          referralCodeId: referralCode.id,
          referrerId: referralCode.customerId,
          refereeId: input.newCustomerId,
          status: 'REWARD_GRANTED',
          qualifiedAt: new Date(),
          rewardGrantedAt: new Date(),
          rewardEntitlementId: refereeEntitlement.id,
          idempotencyKey: input.idempotencyKey,
        },
      })

      await tx.creditLedgerEntry.create({
        data: {
          organizationId: input.organizationId,
          customerId: input.newCustomerId,
          entitlementId: refereeEntitlement.id,
          type: 'CREDIT_GRANTED',
          amount: 1,
          balanceAfter: 1,
          sourceType: 'REFERRAL',
          sourceId: referralEvent.id,
          idempotencyKey: `referral-grant:${refereeEntitlement.id}`,
        },
      })

      // 5. Increment referral code use count
      await tx.referralCode.update({
        where: { id: referralCode.id },
        data: { totalUses: { increment: 1 } },
      })

      let referrerPointsAwarded = 0
      if (program.pointsForReferral > 0) {
        const pointsResult = await this.loyaltyService.earnPointsInTransaction(tx, {
          organizationId: input.organizationId,
          customerId: referralCode.customerId,
          type: 'EARN_REFERRAL',
          points: program.pointsForReferral,
          sourceType: 'REFERRAL',
          sourceId: input.newCustomerId,
          description: 'Referral reward for inviting new customer',
          idempotencyKey: `${input.idempotencyKey}:referrer_points`,
        }, program)
        referrerPointsAwarded = pointsResult.pointsEarned
      }

      return {
        success: true as const,
        referrerId: referralCode.customerId,
        refereeId: input.newCustomerId,
        rewardGranted: true,
        rewardEntitlementId: refereeEntitlement.id,
        referrerPointsAwarded,
      }
    })
  }

  /**
   * List referrals made by a customer
   */
  async listCustomerReferrals(organizationId: string, customerId: string) {
    return this.referralRepo.listCustomerReferrals(organizationId, customerId)
  }

  /**
   * Registers a customer's usage of a friend's referral code.
   * Creates a PENDING ReferralEvent and grants referee welcome reward if configured.
   */
  async registerReferral(input: RegisterReferralInput): Promise<RegisterReferralResult> {
    const code = input.referralCode.trim().toUpperCase()
    const referralCode = await this.referralRepo.findByCode(input.organizationId, code)
    if (!referralCode || referralCode.status !== 'ACTIVE' || referralCode.deletedAt !== null) {
      throw new ReferralCodeNotFoundError(code)
    }

    if (referralCode.customerId === input.refereeCustomerId) {
      throw new SelfReferralError()
    }

    return withTenantContext(input.organizationId, async (tx) => {
      await tx.customerProfile.findUniqueOrThrow({
        where: { id: input.refereeCustomerId, organizationId: input.organizationId, deletedAt: null },
      })
      await tx.customerProfile.findUniqueOrThrow({
        where: { id: referralCode.customerId, organizationId: input.organizationId, deletedAt: null },
      })
      await this.acquireRefereeLock(tx, input.organizationId, input.refereeCustomerId)

      const idempotencyKey = input.idempotencyKey || `ref_reg:${input.organizationId}:${input.refereeCustomerId}`

      const existingEvent = await tx.referralEvent.findUnique({
        where: {
          organizationId_refereeId: {
            organizationId: input.organizationId,
            refereeId: input.refereeCustomerId,
          },
        },
      })

      if (existingEvent) {
        if (existingEvent.idempotencyKey === idempotencyKey) {
          return {
            success: true as const,
            referralEventId: existingEvent.id,
            referrerId: existingEvent.referrerId,
            refereeId: existingEvent.refereeId,
            refereeRewardGranted: existingEvent.rewardEntitlementId !== null,
            refereeEntitlementId: existingEvent.rewardEntitlementId,
          }
        }
        throw new ReferralAlreadyUsedError(input.refereeCustomerId)
      }

      // Check organization referral settings
      const org = await tx.organization.findUnique({
        where: { id: input.organizationId },
        select: { id: true, name: true, settings: true },
      })
      const orgSettings = (org?.settings as Record<string, any>) || {}
      const rawPlan = orgSettings.customerReferrals || {}
      const isRefereeClassCredit = rawPlan.refereeRewardType === 'CLASS_CREDIT'
      const refereeRewardAmount = Number(rawPlan.refereeRewardAmount) > 0 ? Number(rawPlan.refereeRewardAmount) : (isRefereeClassCredit ? 1 : 100000)

      let refereeEntitlementId: string | null = null

      if (refereeRewardAmount > 0 && isRefereeClassCredit) {
        let offering = await tx.offering.findFirst({
          where: { organizationId: input.organizationId, name: 'Quà chào mừng thành viên mới STUVIN', deletedAt: null },
        })
        if (!offering) {
          offering = await tx.offering.create({
            data: {
              organizationId: input.organizationId,
              name: 'Quà chào mừng thành viên mới STUVIN',
              description: 'Buổi tập trải nghiệm miễn phí khi đăng ký qua mã giới thiệu STUVIN',
              type: 'CREDIT_PACK',
              status: 'ACTIVE',
            },
          })
        }

        const entitlement = await tx.entitlement.create({
          data: {
            organizationId: input.organizationId,
            customerId: input.refereeCustomerId,
            offeringId: offering.id,
            status: 'ACTIVE',
            initialCredits: refereeRewardAmount,
            remainingCredits: refereeRewardAmount,
            validFrom: new Date(),
            validUntil: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), // 30 days
          },
        })
        refereeEntitlementId = entitlement.id

        await tx.creditLedgerEntry.create({
          data: {
            organizationId: input.organizationId,
            customerId: input.refereeCustomerId,
            entitlementId: entitlement.id,
            type: 'CREDIT_GRANTED',
            amount: refereeRewardAmount,
            balanceAfter: refereeRewardAmount,
            sourceType: 'REFERRAL_WELCOME',
            sourceId: referralCode.id,
            idempotencyKey: `ref-welcome-grant:${entitlement.id}`,
          },
        })
      }

      const referralEvent = await tx.referralEvent.create({
        data: {
          organizationId: input.organizationId,
          referralCodeId: referralCode.id,
          referrerId: referralCode.customerId,
          refereeId: input.refereeCustomerId,
          status: 'PENDING',
          rewardEntitlementId: refereeEntitlementId,
          idempotencyKey,
        },
      })

      // Notify the referrer that a friend joined
      const refereeProfile = await tx.customerProfile.findUnique({
        where: { id: input.refereeCustomerId },
        select: { fullName: true },
      })
      const refereeName = refereeProfile?.fullName || 'Người bạn mới'

      await tx.notification.create({
        data: {
          organizationId: input.organizationId,
          recipientCustomerProfileId: referralCode.customerId,
          type: 'REFERRAL_FRIEND_JOINED',
          title: 'Bạn bè vừa tham gia STUVIN!',
          body: `${refereeName} vừa đăng ký với mã giới thiệu của bạn. Bạn sẽ nhận thưởng ngay khi ${refereeName} hoàn thành buổi tập đầu tiên!`,
          data: {
            referralEventId: referralEvent.id,
            refereeCustomerId: input.refereeCustomerId,
          },
          sourceEventId: referralEvent.id,
          sourceEventType: 'referral.friend_joined',
          idempotencyKey: `notif:ref_joined:${referralEvent.id}`,
        },
      })

      return {
        success: true as const,
        referralEventId: referralEvent.id,
        referrerId: referralCode.customerId,
        refereeId: input.refereeCustomerId,
        refereeRewardGranted: refereeEntitlementId !== null,
        refereeEntitlementId,
      }
    })
  }

  /**
   * Settles referral reward when a referred customer checks in / attends their first class.
   * STUVIN Parity: Automatically grants referrer reward upon attendance qualification.
   */
  async settleReferralOnAttendance(
    input: SettleReferralOnAttendanceInput,
  ): Promise<SettleReferralOnAttendanceResult> {
    return withTenantContext(input.organizationId, async (tx) => {
      // 1. Find pending referral event for this referee
      const referralEvent = await tx.referralEvent.findFirst({
        where: {
          organizationId: input.organizationId,
          refereeId: input.refereeCustomerId,
          status: 'PENDING',
        },
        include: {
          referralCode: true,
        },
      })

      if (!referralEvent) {
        return { settled: false, reason: 'NO_PENDING_REFERRAL' }
      }

      await this.acquireRefereeLock(tx, input.organizationId, input.refereeCustomerId)

      // Re-verify after lock
      const freshEvent = await tx.referralEvent.findUnique({
        where: { id: referralEvent.id },
      })
      if (!freshEvent || freshEvent.status !== 'PENDING' || freshEvent.rewardGrantedAt !== null) {
        return { settled: false, reason: 'ALREADY_SETTLED' }
      }

      // 2. Fetch organization referral settings
      const org = await tx.organization.findUnique({
        where: { id: input.organizationId },
        select: { id: true, name: true, settings: true },
      })
      const orgSettings = (org?.settings as Record<string, any>) || {}
      const rawPlan = orgSettings.customerReferrals || {}
      if (rawPlan.enabled === false) {
        return { settled: false, reason: 'REFERRAL_PROGRAM_DISABLED' }
      }

      const referrerRewardType: 'CLASS_CREDIT' | 'MONEY_CREDIT' =
        rawPlan.referrerRewardType === 'CLASS_CREDIT' ? 'CLASS_CREDIT' : 'MONEY_CREDIT'
      const referrerRewardAmount =
        Number(rawPlan.referrerRewardAmount) > 0
          ? Number(rawPlan.referrerRewardAmount)
          : (referrerRewardType === 'CLASS_CREDIT' ? 1 : 100000)

      let rewardEntitlementId: string | null = null

      if (referrerRewardType === 'CLASS_CREDIT') {
        let rewardOffering = await tx.offering.findFirst({
          where: {
            organizationId: input.organizationId,
            name: 'Phần thưởng giới thiệu STUVIN',
            deletedAt: null,
          },
        })
        if (!rewardOffering) {
          rewardOffering = await tx.offering.create({
            data: {
              organizationId: input.organizationId,
              name: 'Phần thưởng giới thiệu STUVIN',
              description: 'Buổi tập miễn phí từ chương trình giới thiệu bạn bè STUVIN',
              type: 'CREDIT_PACK',
              status: 'ACTIVE',
            },
          })
        }

        const entitlement = await tx.entitlement.create({
          data: {
            organizationId: input.organizationId,
            customerId: referralEvent.referrerId,
            offeringId: rewardOffering.id,
            status: 'ACTIVE',
            initialCredits: referrerRewardAmount,
            remainingCredits: referrerRewardAmount,
            validFrom: new Date(),
            validUntil: new Date(Date.now() + 60 * 24 * 60 * 60 * 1000), // 60 days
          },
        })
        rewardEntitlementId = entitlement.id

        await tx.creditLedgerEntry.create({
          data: {
            organizationId: input.organizationId,
            customerId: referralEvent.referrerId,
            entitlementId: entitlement.id,
            type: 'CREDIT_GRANTED',
            amount: referrerRewardAmount,
            balanceAfter: referrerRewardAmount,
            sourceType: 'REFERRAL_ATTENDANCE',
            sourceId: referralEvent.id,
            idempotencyKey: `referral-attendance-grant:${referralEvent.id}:${input.enrollmentId}`,
          },
        })
      }

      // 3. Update ReferralEvent to REWARD_GRANTED
      await tx.referralEvent.update({
        where: { id: referralEvent.id },
        data: {
          status: 'REWARD_GRANTED',
          qualifiedAt: new Date(),
          rewardGrantedAt: new Date(),
          rewardEntitlementId,
        },
      })

      // 4. Increment referral code totalUses
      await tx.referralCode.update({
        where: { id: referralEvent.referralCodeId },
        data: {
          totalUses: { increment: 1 },
        },
      })

      // 5. Notify the referrer of the reward earned
      const referee = await tx.customerProfile.findUnique({
        where: { id: input.refereeCustomerId },
        select: { fullName: true },
      })
      const refereeName = referee?.fullName || 'Người bạn của bạn'
      const rewardText =
        referrerRewardType === 'CLASS_CREDIT'
          ? `${referrerRewardAmount} buổi tập miễn phí`
          : `${referrerRewardAmount.toLocaleString('vi-VN')} ₫ credit`

      await tx.notification.create({
        data: {
          organizationId: input.organizationId,
          recipientCustomerProfileId: referralEvent.referrerId,
          type: 'REFERRAL_REWARD_GRANTED',
          title: 'Phần thưởng giới thiệu từ STUVIN!',
          body: `${refereeName} vừa hoàn thành buổi tập đầu tiên tại ${org?.name || 'Studio'}! Bạn đã nhận được ${rewardText}.`,
          data: {
            referralEventId: referralEvent.id,
            refereeCustomerId: input.refereeCustomerId,
            rewardAmount: referrerRewardAmount,
            rewardType: referrerRewardType,
            enrollmentId: input.enrollmentId,
          },
          sourceEventId: referralEvent.id,
          sourceEventType: 'referral.reward_granted',
          idempotencyKey: `notif:referral:${referralEvent.id}:settled:${input.enrollmentId}`,
        },
      })

      return {
        settled: true,
        referralEventId: referralEvent.id,
        referrerId: referralEvent.referrerId,
        rewardAmount: referrerRewardAmount,
        rewardType: referrerRewardType,
        rewardEntitlementId,
      }
    })
  }
}
