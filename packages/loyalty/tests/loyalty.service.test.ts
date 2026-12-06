import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { platformPrisma, withTenantContext } from '@stuvin/db'
import { cleanupLoyaltyFixture, createLoyaltyFixture } from './fixtures'
import {
  LoyaltyService,
  ReferralService,
  InsufficientPointsError,
  ReferralAlreadyUsedError,
  SelfReferralError,
} from '../src/index'

describe('Loyalty & Referral Domain Service Tests', () => {
  const suffix = randomUUID()
  const orgId = `loyalty_service_${suffix}`
  let loyaltyService: LoyaltyService
  let referralService: ReferralService

  const customer1 = `cust_loyalty_1_${suffix}`
  const customer2 = `cust_loyalty_2_${suffix}`

  afterAll(() => cleanupLoyaltyFixture([orgId]))

  beforeEach(async () => {
    loyaltyService = new LoyaltyService()
    referralService = new ReferralService()

    await cleanupLoyaltyFixture([orgId])
    await createLoyaltyFixture(orgId, [customer1, customer2])
  })

  it('1. Initializes default loyalty program with Bronze, Silver, Gold tiers', async () => {
    const program = await loyaltyService.getOrCreateProgram(orgId)
    expect(program).toBeDefined()
    expect(program.status).toBe('ACTIVE')
    expect(program.tiers.length).toBe(3)
    expect(program.tiers.map((t) => t.name)).toEqual(['Bronze', 'Silver', 'Gold'])
  })

  it('2. Awards points to a customer and calculates balance accurately', async () => {
    const result = await loyaltyService.earnPoints({
      organizationId: orgId,
      customerId: customer1,
      type: 'EARN_PAYMENT',
      points: 100,
      sourceType: 'PAYMENT',
      sourceId: 'inv_1001',
      idempotencyKey: `earn_tx_1_${suffix}`,
    })

    expect(result.success).toBe(true)
    expect(result.pointsEarned).toBe(100)
    expect(result.newBalance).toBe(100)
    expect(result.newLifetimePoints).toBe(100)

    const account = await loyaltyService.getAccount(orgId, customer1)
    expect(account.currentPoints).toBe(100)
    expect(account.lifetimePoints).toBe(100)
  })

  it('3. Replay with same idempotencyKey returns cached result without duplicate points', async () => {
    const res1 = await loyaltyService.earnPoints({
      organizationId: orgId,
      customerId: customer1,
      type: 'EARN_ATTENDANCE',
      points: 50,
      sourceType: 'ATTENDANCE',
      sourceId: 'att_1',
      idempotencyKey: `idem_earn_repeat_${suffix}`,
    })
    expect(res1.newBalance).toBe(50)

    const res2 = await loyaltyService.earnPoints({
      organizationId: orgId,
      customerId: customer1,
      type: 'EARN_ATTENDANCE',
      points: 50,
      sourceType: 'ATTENDANCE',
      sourceId: 'att_1',
      idempotencyKey: `idem_earn_repeat_${suffix}`,
    })
    expect(res2.newBalance).toBe(50)

    const txs = await loyaltyService.listTransactions(orgId, customer1)
    expect(txs.length).toBe(1)
  })

  it('4. Automatically upgrades tier when lifetime points reach threshold', async () => {
    // Silver tier is >= 500 points
    const res = await loyaltyService.earnPoints({
      organizationId: orgId,
      customerId: customer1,
      type: 'EARN_PAYMENT',
      points: 600,
      sourceType: 'PAYMENT',
      sourceId: 'inv_vip',
      idempotencyKey: `earn_silver_upgrade_${suffix}`,
    })

    expect(res.tierChanged).toBe(true)
    expect(res.newTier?.name).toBe('Silver')

    const account = await loyaltyService.getAccount(orgId, customer1)
    expect(account.tier?.name).toBe('Silver')
  })

  it('5. Redeems points for credits, deducts balance, and maintains lifetime points', async () => {
    await loyaltyService.earnPoints({
      organizationId: orgId,
      customerId: customer1,
      type: 'EARN_PAYMENT',
      points: 300,
      sourceType: 'PAYMENT',
      sourceId: 'inv_seed',
      idempotencyKey: `earn_for_redeem_${suffix}`,
    })

    // Program default is 100 points = 1 credit. Redeem 2 credits = 200 points.
    const redeemRes = await loyaltyService.redeemPoints({
      organizationId: orgId,
      customerId: customer1,
      credits: 2,
      idempotencyKey: `redeem_tx_1_${suffix}`,
    })

    expect(redeemRes.success).toBe(true)
    expect(redeemRes.pointsRedeemed).toBe(200)
    expect(redeemRes.creditsGranted).toBe(2)
    expect(redeemRes.newBalance).toBe(100)

    const account = await loyaltyService.getAccount(orgId, customer1)
    expect(account.currentPoints).toBe(100)
    expect(account.lifetimePoints).toBe(300) // Lifetime unchanged on redemption!
  })

  it('6. Rejects redemption when customer has insufficient points', async () => {
    await expect(
      loyaltyService.redeemPoints({
        organizationId: orgId,
        customerId: customer2,
        credits: 5, // Requires 500 points
        idempotencyKey: `redeem_insufficient_${suffix}`,
      }),
    ).rejects.toThrow(InsufficientPointsError)
  })

  it('7. Generates and validates referral code, rejecting self-referral and duplicate use', async () => {
    const codeObj = await referralService.getOrCreateReferralCode(orgId, customer1)
    expect(codeObj.code).toBeDefined()
    expect(codeObj.status).toBe('ACTIVE')

    // Valid check for customer2
    const validation = await referralService.validateReferralCode(orgId, codeObj.code, customer2)
    expect(validation.valid).toBe(true)
    expect(validation.referrerId).toBe(customer1)

    // Rejects self-referral
    await expect(
      referralService.validateReferralCode(orgId, codeObj.code, customer1),
    ).rejects.toThrow(SelfReferralError)

    // Qualify referral for customer2
    const qualifyRes = await referralService.qualifyReferral({
      organizationId: orgId,
      referralCode: codeObj.code,
      newCustomerId: customer2,
      idempotencyKey: `referral_qualify_c2_${suffix}`,
    })

    expect(qualifyRes.success).toBe(true)
    expect(qualifyRes.rewardGranted).toBe(true)

    // Cannot use referral code twice for the same customer
    await expect(
      referralService.validateReferralCode(orgId, codeObj.code, customer2),
    ).rejects.toThrow(ReferralAlreadyUsedError)
  })

  it('initializes one program and its complete tier set under concurrent requests', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => loyaltyService.getOrCreateProgram(orgId)))
    expect(new Set(results.map((result) => result.id)).size).toBe(1)
    expect(results.every((result) => result.tiers.length === 3)).toBe(true)
  })

  it('qualifies concurrent referral retries exactly once with actual points and entitlement', async () => {
    const code = await referralService.getOrCreateReferralCode(orgId, customer1)
    const input = { organizationId: orgId, referralCode: code.code, newCustomerId: customer2, idempotencyKey: `referral_concurrent_${suffix}` }
    const results = await Promise.all(Array.from({ length: 10 }, () => referralService.qualifyReferral(input)))
    expect(new Set(results.map((result) => result.rewardEntitlementId)).size).toBe(1)
    const account = await loyaltyService.getAccount(orgId, customer1)
    expect(account.currentPoints).toBe(100)
    expect(await platformPrisma.referralEvent.count({ where: { organizationId: orgId } })).toBe(1)
    expect(await platformPrisma.entitlement.count({ where: { organizationId: orgId } })).toBe(1)
    expect(await platformPrisma.creditLedgerEntry.findMany({ where: { organizationId: orgId } })).toEqual([
      expect.objectContaining({ type: 'CREDIT_GRANTED', amount: 1, balanceAfter: 1, sourceType: 'REFERRAL' }),
    ])
    expect(await platformPrisma.referralCode.findUniqueOrThrow({ where: { id: code.id } })).toMatchObject({ totalUses: 1 })
    await loyaltyService.updateProgram(orgId, { pointsForReferral: 200 })
    expect((await referralService.qualifyReferral(input)).referrerPointsAwarded).toBe(100)
  })

  it('rolls back referral qualification and entitlement if referrer points cannot be committed', async () => {
    const code = await referralService.getOrCreateReferralCode(orgId, customer1)
    const key = `referral_rollback_${suffix}`
    await loyaltyService.earnPoints({
      organizationId: orgId, customerId: customer2, type: 'EARN_PAYMENT', points: 50,
      sourceType: 'PAYMENT', sourceId: 'payment_other', idempotencyKey: `${key}:referrer_points`,
    })
    await expect(referralService.qualifyReferral({
      organizationId: orgId, referralCode: code.code, newCustomerId: customer2, idempotencyKey: key,
    })).rejects.toThrow('IDEMPOTENCY_CONFLICT')
    expect(await platformPrisma.referralEvent.count({ where: { organizationId: orgId } })).toBe(0)
    expect(await platformPrisma.entitlement.count({ where: { organizationId: orgId } })).toBe(0)
    expect(await platformPrisma.creditLedgerEntry.count({ where: { organizationId: orgId } })).toBe(0)
    expect(await platformPrisma.referralCode.findUniqueOrThrow({ where: { id: code.id } })).toMatchObject({ totalUses: 0 })
  })

  it('rejects negative redemption and reusing a redemption key for a different quantity', async () => {
    await loyaltyService.earnPoints({
      organizationId: orgId, customerId: customer1, type: 'EARN_PAYMENT', points: 300,
      sourceType: 'PAYMENT', sourceId: 'payment_redemption', idempotencyKey: `redeem_seed_${suffix}`,
    })
    const input = { organizationId: orgId, customerId: customer1, credits: 1, idempotencyKey: `redeem_binding_${suffix}` }
    await expect(loyaltyService.redeemPoints({ ...input, credits: -1 })).rejects.toThrow()
    const first = await loyaltyService.redeemPoints(input)
    expect((await loyaltyService.redeemPoints(input)).entitlementId).toBe(first.entitlementId)
    await expect(loyaltyService.redeemPoints({ ...input, credits: 2 })).rejects.toThrow('IDEMPOTENCY_CONFLICT')
    expect((await loyaltyService.getAccount(orgId, customer1)).currentPoints).toBe(200)
    expect(await platformPrisma.creditLedgerEntry.findMany({ where: { organizationId: orgId } })).toEqual([
      expect.objectContaining({ entitlementId: first.entitlementId, type: 'CREDIT_GRANTED', amount: 1, sourceType: 'LOYALTY_REDEMPTION' }),
    ])
  })

  it('serializes concurrent redemptions so a balance cannot be spent twice', async () => {
    await loyaltyService.earnPoints({
      organizationId: orgId, customerId: customer1, type: 'EARN_PAYMENT', points: 100,
      sourceType: 'PAYMENT', sourceId: 'payment_concurrent', idempotencyKey: `redeem_concurrent_seed_${suffix}`,
    })
    const results = await Promise.allSettled([1, 2].map((index) => loyaltyService.redeemPoints({
      organizationId: orgId, customerId: customer1, credits: 1, idempotencyKey: `redeem_concurrent_${suffix}_${index}`,
    })))
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1)
    expect((await loyaltyService.getAccount(orgId, customer1)).currentPoints).toBe(0)
    expect(await withTenantContext(orgId, (tx) => tx.entitlement.count({ where: { customerId: customer1 } }))).toBe(1)
  })
})
