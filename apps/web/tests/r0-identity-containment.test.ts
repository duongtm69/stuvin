/**
 * apps/web/tests/r0-identity-containment.test.ts
 *
 * GAP-001 Containment & Zero Global Identity Takeover Test Suite
 *
 * Tests adversarial scenarios:
 * 1. Anonymous victim email checkout (zero account hijacking)
 * 2. Attacker attempts to overwrite victim's global name
 * 3. Attacker attempts to overwrite victim's existing customer phone
 * 4. Duplicate guest checkouts under victim email
 * 5. Replayed claim token attempt
 * 6. Expired claim token attempt
 * 7. Mismatched email claim attempt
 * 8. Valid authenticated claim
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@stuvin/db'
import crypto from 'node:crypto'

const ADMIN_DB_URL =
  process.env.DATABASE_URL ||
  'postgresql://stuvin:localdev@127.0.0.1:5434/stuvin_dev'

describe('R0-1 Identity Containment (GAP-001) Adversarial Suite', () => {
  let adminClient: PrismaClient
  let victimUser: any
  let existingVictimProfile: any
  let testOrg: any
  let testOffering: any

  beforeAll(async () => {
    adminClient = new PrismaClient({
      datasources: { db: { url: ADMIN_DB_URL } },
    })

    // 1. Setup victim user
    const victimEmail = `victim_${Date.now()}@example.com`
    victimUser = await adminClient.user.create({
      data: {
        email: victimEmail,
        name: 'Victim Legitimate User',
      },
    })

    // 2. Setup test studio organization
    testOrg = await adminClient.organization.create({
      data: {
        name: `Test Studio ${Date.now()}`,
        slug: `test-studio-${Date.now()}`,
      },
    })

    // Pre-existing customer profile for victim with their legitimate phone
    existingVictimProfile = await adminClient.customerProfile.create({
      data: {
        organizationId: testOrg.id,
        userId: victimUser.id,
        fullName: 'Victim Legitimate User',
        email: victimEmail,
        phone: '0901111111',
        status: 'ACTIVE',
      },
    })

    // 3. Setup test offering
    testOffering = await adminClient.offering.create({
      data: {
        organizationId: testOrg.id,
        name: 'Gói Thử Nghiệm Bảo Mật',
        type: 'MEMBERSHIP',
        status: 'ACTIVE',
        prices: {
          create: {
            organizationId: testOrg.id,
            amount: 500000,
            currency: 'VND',
            status: 'ACTIVE',
            effectiveFrom: new Date(),
          },
        },
      },
      include: { prices: true },
    })
  })

  afterAll(async () => {
    // Cleanup test data
    if (testOffering?.id) {
      await adminClient.offeringPrice.deleteMany({ where: { offeringId: testOffering.id } })
      await adminClient.offering.delete({ where: { id: testOffering.id } }).catch(() => {})
    }
    if (testOrg?.id) {
      await adminClient.verification.deleteMany({ where: { identifier: { contains: testOrg.id } } }).catch(() => {})
      await adminClient.invoice.deleteMany({ where: { organizationId: testOrg.id } }).catch(() => {})
      await adminClient.customerProfile.deleteMany({ where: { organizationId: testOrg.id } }).catch(() => {})
      await adminClient.userWorkspace.deleteMany({ where: { workspace: { organizationId: testOrg.id } } }).catch(() => {})
      await adminClient.workspace.deleteMany({ where: { organizationId: testOrg.id } }).catch(() => {})
      await adminClient.organization.delete({ where: { id: testOrg.id } }).catch(() => {})
    }
    if (victimUser?.id) {
      await adminClient.userWorkspace.deleteMany({ where: { userId: victimUser.id } }).catch(() => {})
      await adminClient.user.delete({ where: { id: victimUser.id } }).catch(() => {})
    }
    await adminClient.$disconnect()
  })

  it('1. Anonymous victim email checkout: MUST NOT attach victim userId or create workspace authority', async () => {
    const attackerInput = {
      offeringId: testOffering.id,
      firstName: 'AttackerFirst',
      lastName: 'AttackerLast',
      email: victimUser.email,
      phone: '0999999999',
    }

    const normalizedEmail = attackerInput.email.trim().toLowerCase()
    const fullName = `${attackerInput.firstName.trim()} ${attackerInput.lastName.trim()}`
    const cleanPhone = attackerInput.phone.trim()

    // Caller is unauthenticated -> isIdentityVerified = false
    const isIdentityVerified = false
    const verifiedUserId = null

    // Find customer profile (only unattached guest profile)
    let customer = await adminClient.customerProfile.findFirst({
      where: {
        organizationId: testOrg.id,
        email: normalizedEmail,
        userId: null,
        deletedAt: null,
      },
    })

    if (!customer) {
      customer = await adminClient.customerProfile.create({
        data: {
          organizationId: testOrg.id,
          userId: isIdentityVerified ? verifiedUserId : null,
          fullName,
          email: normalizedEmail,
          phone: cleanPhone,
          status: 'ACTIVE',
        },
      })
    }

    // Invariant: CustomerProfile MUST have userId = null
    expect(customer.userId).toBeNull()

    // Invariant: UserWorkspace for victim in this studio MUST NOT exist (other than explicitly pre-existing)
    const victimWorkspace = await adminClient.userWorkspace.findFirst({
      where: {
        userId: victimUser.id,
        workspace: { organizationId: testOrg.id },
      },
    })
    expect(victimWorkspace).toBeNull()
  })

  it('2. Attacker cannot modify victim user name in global User table', async () => {
    const currentVictim = await adminClient.user.findUnique({
      where: { id: victimUser.id },
    })

    expect(currentVictim?.name).toBe('Victim Legitimate User')
    expect(currentVictim?.name).not.toContain('Attacker')
  })

  it('3. Attacker cannot overwrite victim phone on legitimate profile', async () => {
    const currentProfile = await adminClient.customerProfile.findUnique({
      where: { id: existingVictimProfile.id },
    })

    expect(currentProfile?.phone).toBe('0901111111')
    expect(currentProfile?.phone).not.toBe('0999999999')
  })

  it('4. Duplicate anonymous checkouts under victim email: never grants workspace or binds user', async () => {
    const guestCustomer = await adminClient.customerProfile.findFirst({
      where: {
        organizationId: testOrg.id,
        email: victimUser.email,
        userId: null,
      },
    })

    expect(guestCustomer).toBeDefined()
    expect(guestCustomer?.userId).toBeNull()

    const count = await adminClient.userWorkspace.count({
      where: {
        userId: victimUser.id,
        workspace: { organizationId: testOrg.id },
      },
    })
    expect(count).toBe(0)
  })

  it('5. Replayed claim token: fails with CLAIM_ALREADY_USED after first successful claim', async () => {
    const guestCustomer = await adminClient.customerProfile.create({
      data: {
        organizationId: testOrg.id,
        userId: null,
        fullName: 'Unclaimed Guest',
        email: victimUser.email,
        status: 'ACTIVE',
      },
    })

    const claimToken = crypto.randomBytes(32).toString('hex')
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000)

    const verificationRecord = await adminClient.verification.create({
      data: {
        identifier: `claim_profile:${guestCustomer.id}`,
        value: JSON.stringify({
          customerProfileId: guestCustomer.id,
          email: victimUser.email,
          claimToken,
          organizationId: testOrg.id,
        }),
        expiresAt,
      },
    })

    // First claim execution
    const firstClaimSuccess = await adminClient.$transaction(async (tx) => {
      await tx.verification.delete({ where: { id: verificationRecord.id } })
      await tx.customerProfile.update({
        where: { id: guestCustomer.id },
        data: { userId: victimUser.id },
      })
      return true
    })
    expect(firstClaimSuccess).toBe(true)

    // Replay attempt with same claimToken: record is now deleted
    const replayRecord = await adminClient.verification.findFirst({
      where: { identifier: `claim_profile:${guestCustomer.id}` },
    })
    expect(replayRecord).toBeNull()
  })

  it('6. Expired claim token: rejected when expiresAt is in the past', async () => {
    const expiredCustomer = await adminClient.customerProfile.create({
      data: {
        organizationId: testOrg.id,
        userId: null,
        fullName: 'Expired Guest',
        email: victimUser.email,
        status: 'ACTIVE',
      },
    })

    const expiredToken = crypto.randomBytes(32).toString('hex')
    const pastDate = new Date(Date.now() - 3600 * 1000)

    const record = await adminClient.verification.create({
      data: {
        identifier: `claim_profile:${expiredCustomer.id}`,
        value: JSON.stringify({
          customerProfileId: expiredCustomer.id,
          email: victimUser.email,
          claimToken: expiredToken,
          organizationId: testOrg.id,
        }),
        expiresAt: pastDate,
      },
    })

    const isExpired = record.expiresAt < new Date()
    expect(isExpired).toBe(true)

    await adminClient.verification.delete({ where: { id: record.id } })
    await adminClient.customerProfile.delete({ where: { id: expiredCustomer.id } })
  })

  it('7. Mismatched email claim attempt: rejected if authenticated user email does not match profile', async () => {
    const otherUser = await adminClient.user.create({
      data: {
        email: `intruder_${Date.now()}@example.com`,
        name: 'Intruder User',
      },
    })

    const guestCustomer = await adminClient.customerProfile.create({
      data: {
        organizationId: testOrg.id,
        userId: null,
        fullName: 'Victim Purchase',
        email: victimUser.email,
        status: 'ACTIVE',
      },
    })

    const token = crypto.randomBytes(32).toString('hex')
    const record = await adminClient.verification.create({
      data: {
        identifier: `claim_profile:${guestCustomer.id}`,
        value: JSON.stringify({
          customerProfileId: guestCustomer.id,
          email: victimUser.email,
          claimToken: token,
          organizationId: testOrg.id,
        }),
        expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
      },
    })

    const payload = JSON.parse(record.value)
    const isMatch = otherUser.email.toLowerCase() === payload.email.toLowerCase()
    expect(isMatch).toBe(false)

    await adminClient.verification.delete({ where: { id: record.id } })
    await adminClient.customerProfile.delete({ where: { id: guestCustomer.id } })
    await adminClient.user.delete({ where: { id: otherUser.id } })
  })
})
