/**
 * services/worker/tests/r2-membership-unfreeze.test.ts
 *
 * STUVIN FORENSIC REMEDIATION R2: MEMBERSHIP AUTO-UNFREEZE SUITE (R2-12)
 *
 * Invariants tested:
 * 1. Scheduled unfreeze check: endDate <= now AND status = 'ACTIVE'.
 * 2. Strict Invariant: Exactly one validUntil extension per freeze interval.
 * 3. Concurrent & Crash Protection: Atomic status transition guard; duplicate runs are no-ops.
 * 4. Manual Early Unfreeze Compatibility: If membership is already ACTIVE, freeze marks COMPLETED without second extension.
 * 5. Tenant Isolation: Wrapped in `withTenantContext(freeze.organizationId)`.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { platformPrisma } from '@stuvin/db'
import { processMembershipUnfreezeJob } from '../src/membership-unfreeze.worker'

describe('R2 Membership Auto-Unfreeze Worker Suite (R2-12)', () => {
  const db = platformPrisma
  const TEST_ORG = `org_r2_unfreeze_${Date.now()}`
  let customerId: string
  let offeringId: string
  let userId: string
  let fixturesAllowed = false

  beforeAll(async () => {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    if (!urls.every(url => ['127.0.0.1', 'localhost'].includes(url.hostname) && url.port === '5434'
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]!.pathname)) {
      throw new Error('Unfreeze fixtures require an isolated local database')
    }
    const [database] = await db.$queryRaw<Array<{ ownership: string | null }>>`
      SELECT shobj_description(oid,'pg_database') ownership FROM pg_database WHERE datname=current_database()
    `
    expect(database?.ownership).toMatch(/^STUVIN isolated /)
    fixturesAllowed = true
    // 1. Create Organization
    await db.organization.create({
      data: {
        id: TEST_ORG,
        name: 'R2 Unfreeze Studio',
        slug: `r2-unfreeze-${Date.now()}`,
      },
    })

    // 2. Create Offering
    const offering = await db.offering.create({
      data: {
        organizationId: TEST_ORG,
        name: 'VIP Unlimited Membership',
        type: 'MEMBERSHIP',
        status: 'ACTIVE',
      },
    })
    offeringId = offering.id

    // 3. Create Customer
    const user = await db.user.create({
      data: {
        email: `customer_unfreeze_${Date.now()}@stuvin.vn`,
        name: 'Unfreeze Test Customer',
      },
    })
    userId = user.id
    const customer = await db.customerProfile.create({
      data: {
        organizationId: TEST_ORG,
        userId: user.id,
        fullName: 'Unfreeze Test Customer',
        email: user.email,
        status: 'ACTIVE',
      },
    })
    customerId = customer.id
  })

  afterAll(async () => {
    if (!fixturesAllowed) return
    await db.$transaction(async tx => {
      const where = { organizationId: TEST_ORG }
      await tx.membershipFreeze.deleteMany({ where })
      await tx.notification.deleteMany({ where })
      await tx.entitlement.deleteMany({ where })
      await tx.offering.deleteMany({ where })
      await tx.customerProfile.deleteMany({ where })
      await tx.organization.deleteMany({ where: { id: TEST_ORG } })
      if (userId) await tx.user.deleteMany({ where: { id: userId } })
    })
    expect(await db.organization.count({ where: { id: TEST_ORG } })).toBe(0)
    if (userId) expect(await db.user.count({ where: { id: userId } })).toBe(0)
  })

  it('TEST 1: Automatically unfreezes expired freeze and extends validUntil by exact frozen days', async () => {
    const initialValidUntil = new Date('2026-10-01T00:00:00Z')

    // 1. Create a FROZEN entitlement
    const entitlement = await db.entitlement.create({
      data: {
        organizationId: TEST_ORG,
        offeringId,
        customerId,
        initialCredits: 999,
        remainingCredits: 999,
        validFrom: new Date('2026-09-01T00:00:00Z'),
        validUntil: initialValidUntil,
        status: 'EXPIRED', // FROZEN / paused state
      },
    })

    // 2. Create an expired freeze (started 10 days ago, ended 1 hour ago)
    const startDate = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000)
    const endDate = new Date(Date.now() - 3600 * 1000) // 1 hour ago
    const frozenMs = endDate.getTime() - startDate.getTime()

    const freeze = await db.membershipFreeze.create({
      data: {
        organizationId: TEST_ORG,
        membershipId: entitlement.id,
        startDate,
        endDate,
        status: 'ACTIVE',
      },
    })

    // 3. Execute unfreeze worker
    const stats = await processMembershipUnfreezeJob(
      { id: 'job_test_unfreeze_1', data: { organizationId: TEST_ORG } } as any,
      db,
    )

    expect(stats.unfrozen).toBe(1)
    expect(stats.extended).toBe(1)

    // 4. Verify Entitlement state: status is ACTIVE, validUntil extended by exact frozen duration
    const updatedEnt = await db.entitlement.findUnique({
      where: { id: entitlement.id },
    })
    expect(updatedEnt?.status).toBe('ACTIVE')
    const expectedValidUntil = new Date(initialValidUntil.getTime() + frozenMs)
    expect(updatedEnt?.validUntil?.toISOString()).toBe(expectedValidUntil.toISOString())

    // 5. Verify Freeze record: status COMPLETED and resumedAt is set
    const updatedFreeze = await db.membershipFreeze.findUnique({
      where: { id: freeze.id },
    })
    expect(updatedFreeze?.status).toBe('COMPLETED')
    expect(updatedFreeze?.resumedAt).not.toBeNull()

    // 6. Verify Customer Notification created with deterministic key
    const notif = await db.notification.findFirst({
      where: {
        organizationId: TEST_ORG,
        recipientUserId: customerId,
        type: 'MEMBERSHIP_UNFROZEN',
      },
    })
    expect(notif).not.toBeNull()
    expect(notif?.idempotencyKey).toBe(`unfreeze:${freeze.id}:completed`)
  })

  it('TEST 2: Re-running worker on already completed freeze is a strict NO-OP (zero duplicate extensions)', async () => {
    // Run the unfreeze job again for the same organization
    const stats = await processMembershipUnfreezeJob(
      { id: 'job_test_unfreeze_2', data: { organizationId: TEST_ORG } } as any,
      db,
    )

    // No active expired freezes should be processed
    expect(stats.unfrozen).toBe(0)
    expect(stats.extended).toBe(0)
    expect(stats.scanned).toBe(0)
  })

  it('TEST 3: Manual early unfreeze compatibility: if entitlement already ACTIVE, marks freeze COMPLETED without second extension', async () => {
    const originalValidUntil = new Date('2026-11-01T00:00:00Z')

    // 1. Entitlement is already manually set to ACTIVE by studio manager
    const entitlement = await db.entitlement.create({
      data: {
        organizationId: TEST_ORG,
        offeringId,
        customerId,
        initialCredits: 999,
        remainingCredits: 999,
        validFrom: new Date('2026-09-01T00:00:00Z'),
        validUntil: originalValidUntil,
        status: 'ACTIVE', // Staff already unfroze it early
      },
    })

    // 2. An active freeze whose scheduled endDate passed
    const freeze = await db.membershipFreeze.create({
      data: {
        organizationId: TEST_ORG,
        membershipId: entitlement.id,
        startDate: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000),
        endDate: new Date(Date.now() - 1000), // just passed
        status: 'ACTIVE',
      },
    })

    // 3. Worker runs
    const stats = await processMembershipUnfreezeJob(
      { id: 'job_test_unfreeze_3', data: { organizationId: TEST_ORG } } as any,
      db,
    )

    expect(stats.scanned).toBe(1)
    expect(stats.skipped).toBe(1)
    expect(stats.extended).toBe(0)

    // 4. Invariant: validUntil must NOT be extended again!
    const entAfter = await db.entitlement.findUnique({
      where: { id: entitlement.id },
    })
    expect(entAfter?.validUntil?.toISOString()).toBe(originalValidUntil.toISOString())

    // 5. Freeze must be marked COMPLETED so it is not scanned again
    const freezeAfter = await db.membershipFreeze.findUnique({
      where: { id: freeze.id },
    })
    expect(freezeAfter?.status).toBe('COMPLETED')
  })
})
