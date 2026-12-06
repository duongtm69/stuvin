import { describe, it, expect, beforeEach, afterAll } from 'vitest'
import { randomUUID } from 'node:crypto'
import { cleanupLoyaltyFixture, createLoyaltyFixture } from './fixtures'
import {
  LoyaltyService,
  ReferralService,
  ReferralCodeNotFoundError,
} from '../src/index'

describe('Loyalty & Referral Tenant Isolation Tests', () => {
  const suffix = randomUUID()
  const tenantA = `loyalty_iso_a_${suffix}`
  const tenantB = `loyalty_iso_b_${suffix}`
  let loyaltyService: LoyaltyService
  let referralService: ReferralService

  const customerA = `cust_iso_a_${suffix}`
  const customerB = `cust_iso_b_${suffix}`

  afterAll(() => cleanupLoyaltyFixture([tenantA, tenantB]))

  beforeEach(async () => {
    loyaltyService = new LoyaltyService()
    referralService = new ReferralService()

    await cleanupLoyaltyFixture([tenantA, tenantB])
    await createLoyaltyFixture(tenantA, [customerA])
    await createLoyaltyFixture(tenantB, [customerB])
  })

  it('1. Programs and tiers are strictly isolated between tenants', async () => {
    const progA = await loyaltyService.getOrCreateProgram(tenantA)
    const progB = await loyaltyService.getOrCreateProgram(tenantB)

    expect(progA.id).not.toEqual(progB.id)
    expect(progA.organizationId).toBe(tenantA)
    expect(progB.organizationId).toBe(tenantB)

    // Updating program in Tenant A does not affect Tenant B
    await loyaltyService.updateProgram(tenantA, {
      name: 'Tenant A VIP Club',
      pointsPer1000Vnd: 5,
    })

    const progBReloaded = await loyaltyService.getOrCreateProgram(tenantB)
    expect(progBReloaded.name).toBe('Studio Rewards')
    expect(progBReloaded.pointsPer1000Vnd).toBe(1)
  })

  it('2. Customer accounts and point transactions cannot cross tenant boundaries', async () => {
    await loyaltyService.earnPoints({
      organizationId: tenantA,
      customerId: customerA,
      type: 'EARN_PAYMENT',
      points: 250,
      sourceType: 'PAYMENT',
      sourceId: 'inv_a_1',
      idempotencyKey: `tx_iso_a_1_${suffix}`,
    })

    // Account in Tenant A has 250 points
    const accA = await loyaltyService.getAccount(tenantA, customerA)
    expect(accA.currentPoints).toBe(250)

    await expect(loyaltyService.getAccount(tenantB, customerA)).rejects.toThrow()

    // Transactions for Tenant A are not returned in Tenant B
    const txsInB = await loyaltyService.listTransactions(tenantB, customerA)
    expect(txsInB.length).toBe(0)
  })

  it('3. Referral codes from Tenant A cannot be validated or qualified in Tenant B', async () => {
    const codeA = await referralService.getOrCreateReferralCode(tenantA, customerA)

    // Attempting to validate Tenant A code in Tenant B throws NotFound
    await expect(
      referralService.validateReferralCode(tenantB, codeA.code, customerB),
    ).rejects.toThrow(ReferralCodeNotFoundError)

    // Attempting to qualify Tenant A code in Tenant B fails
    await expect(
      referralService.qualifyReferral({
        organizationId: tenantB,
        referralCode: codeA.code,
        newCustomerId: customerB,
        idempotencyKey: `iso_qualify_cross_${suffix}`,
      }),
    ).rejects.toThrow(ReferralCodeNotFoundError)
  })
})
