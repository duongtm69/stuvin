import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { platformPrisma } from '@stuvin/db'
import { ReferralService } from '../src/referral.service'

describe('Referral Attendance Settlement Real DB Integration', () => {
  const orgId = `org_ref_settle_${Date.now()}`
  const referrerCustomerId = `cust_referrer_${Date.now()}`
  const refereeCustomerId = `cust_referee_${Date.now()}`
  const otherCustomerId = `cust_other_${Date.now()}`
  const service = new ReferralService()

  beforeEach(async () => {
    // Setup organization with customerReferrals settings
    await platformPrisma.organization.create({
      data: {
        id: orgId,
        name: 'STUVIN Referral Studio',
        slug: orgId,
        settings: {
          customerReferrals: {
            enabled: true,
            referrerRewardType: 'CLASS_CREDIT',
            referrerRewardAmount: 2,
            refereeRewardType: 'CLASS_CREDIT',
            refereeRewardAmount: 1,
            qualifyCondition: 'FIRST_CLASS_ATTENDED',
          },
        },
      },
    })

    // Setup customer profiles
    await platformPrisma.customerProfile.createMany({
      data: [
        { id: referrerCustomerId, organizationId: orgId, fullName: 'Referrer Nguyen' },
        { id: refereeCustomerId, organizationId: orgId, fullName: 'Referee Tran' },
        { id: otherCustomerId, organizationId: orgId, fullName: 'Other Le' },
      ],
    })
  })

  afterEach(async () => {
    const where = { organizationId: orgId }
    await platformPrisma.notification.deleteMany({ where })
    await platformPrisma.creditLedgerEntry.deleteMany({ where })
    await platformPrisma.referralEvent.deleteMany({ where })
    await platformPrisma.referralCode.deleteMany({ where })
    await platformPrisma.entitlement.deleteMany({ where })
    await platformPrisma.offering.deleteMany({ where })
    await platformPrisma.customerProfile.deleteMany({ where })
    await platformPrisma.organization.deleteMany({ where: { id: orgId } })
  })

  it('registers a referral and grants referee welcome reward', async () => {
    const codeRecord = await service.getOrCreateReferralCode(orgId, referrerCustomerId, 'STUVIN-FRIEND')
    expect(codeRecord.code).toBe('STUVIN-FRIEND')

    const regResult = await service.registerReferral({
      organizationId: orgId,
      referralCode: 'STUVIN-FRIEND',
      refereeCustomerId,
    })

    expect(regResult.success).toBe(true)
    expect(regResult.referrerId).toBe(referrerCustomerId)
    expect(regResult.refereeId).toBe(refereeCustomerId)
    expect(regResult.refereeRewardGranted).toBe(true)
    expect(regResult.refereeEntitlementId).toBeDefined()

    // Verify referee received 1 welcome credit
    const refereeEntitlement = await platformPrisma.entitlement.findUnique({
      where: { id: regResult.refereeEntitlementId! },
    })
    expect(refereeEntitlement?.remainingCredits).toBe(1)
    expect(refereeEntitlement?.status).toBe('ACTIVE')

    // Verify notification was sent to referrer
    const notifs = await platformPrisma.notification.findMany({
      where: { organizationId: orgId, recipientCustomerProfileId: referrerCustomerId },
    })
    expect(notifs.length).toBe(1)
    expect(notifs[0]?.title).toBe('Bạn bè vừa tham gia STUVIN!')
  })

  it('settles referral reward automatically upon referee attendance check-in', async () => {
    await service.getOrCreateReferralCode(orgId, referrerCustomerId, 'STUVIN-PERK')

    await service.registerReferral({
      organizationId: orgId,
      referralCode: 'STUVIN-PERK',
      refereeCustomerId,
    })

    const enrollmentId = `enr_${Date.now()}`

    // Referee attends their first class
    const settleResult = await service.settleReferralOnAttendance({
      organizationId: orgId,
      refereeCustomerId,
      enrollmentId,
    })

    expect(settleResult.settled).toBe(true)
    expect(settleResult.referrerId).toBe(referrerCustomerId)
    expect(settleResult.rewardAmount).toBe(2) // configured 2 credits
    expect(settleResult.rewardType).toBe('CLASS_CREDIT')
    expect(settleResult.rewardEntitlementId).toBeDefined()

    // Verify referrer received 2 class credits in their entitlement
    const referrerEntitlement = await platformPrisma.entitlement.findUnique({
      where: { id: settleResult.rewardEntitlementId! },
    })
    expect(referrerEntitlement?.customerId).toBe(referrerCustomerId)
    expect(referrerEntitlement?.remainingCredits).toBe(2)
    expect(referrerEntitlement?.status).toBe('ACTIVE')

    // Verify CreditLedgerEntry was recorded
    const ledger = await platformPrisma.creditLedgerEntry.findFirst({
      where: { organizationId: orgId, customerId: referrerCustomerId, entitlementId: referrerEntitlement!.id },
    })
    expect(ledger?.amount).toBe(2)
    expect(ledger?.sourceType).toBe('REFERRAL_ATTENDANCE')

    // Verify ReferralEvent status is REWARD_GRANTED
    const event = await platformPrisma.referralEvent.findFirst({
      where: { organizationId: orgId, refereeId: refereeCustomerId },
    })
    expect(event?.status).toBe('REWARD_GRANTED')
    expect(event?.rewardGrantedAt).not.toBeNull()

    // Verify ReferralCode totalUses was incremented
    const code = await platformPrisma.referralCode.findFirst({
      where: { organizationId: orgId, customerId: referrerCustomerId },
    })
    expect(code?.totalUses).toBe(1)

    // Verify reward notification sent to referrer
    const rewardNotif = await platformPrisma.notification.findFirst({
      where: { organizationId: orgId, recipientCustomerProfileId: referrerCustomerId, type: 'REFERRAL_REWARD_GRANTED' },
    })
    expect(rewardNotif).toBeDefined()
    expect(rewardNotif?.title).toBe('Phần thưởng giới thiệu từ STUVIN!')
    expect(rewardNotif?.body).toContain('2 buổi tập miễn phí')

    // Subsequent call should be a no-op (idempotent)
    const secondSettle = await service.settleReferralOnAttendance({
      organizationId: orgId,
      refereeCustomerId,
      enrollmentId,
    })
    expect(secondSettle.settled).toBe(false)
  })

  it('rejects self-referral and duplicate referral code application', async () => {
    await service.getOrCreateReferralCode(orgId, referrerCustomerId, 'STUVIN-SELF')
    await service.getOrCreateReferralCode(orgId, otherCustomerId, 'STUVIN-ANOTHER')

    // Self-referral rejected
    await expect(
      service.registerReferral({
        organizationId: orgId,
        referralCode: 'STUVIN-SELF',
        refereeCustomerId: referrerCustomerId,
      }),
    ).rejects.toThrow()

    // First use by referee succeeds
    const firstResult = await service.registerReferral({
      organizationId: orgId,
      referralCode: 'STUVIN-SELF',
      refereeCustomerId,
    })
    expect(firstResult.success).toBe(true)

    // Idempotent retry returns matching event
    const idempotentRetry = await service.registerReferral({
      organizationId: orgId,
      referralCode: 'STUVIN-SELF',
      refereeCustomerId,
    })
    expect(idempotentRetry.referralEventId).toBe(firstResult.referralEventId)

    // Second distinct attempt by same referee to use another code is rejected
    await expect(
      service.registerReferral({
        organizationId: orgId,
        referralCode: 'STUVIN-ANOTHER',
        refereeCustomerId,
        idempotencyKey: `diff_key_${Date.now()}`,
      }),
    ).rejects.toThrow()
  })
})
