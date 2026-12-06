import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PrismaClient, prisma } from '@stuvin/db'
import { NetworkPassBuyerOnboardingService } from '../src/index'
import type { NetworkPurchaseScope } from '../src/network-pass-purchase.contract'
import { NetworkPassPurchasePartyService } from '../src/network-pass-purchase-parties.service'

describe('Network Pass C3 buyer self-onboarding on owned PostgreSQL (stuvin_app NOBYPASSRLS)', () => {
  const prefix = `c3_onboard_${randomUUID().replaceAll('-', '').slice(0, 16)}`
  const organizations: string[] = []
  const userIds: string[] = []
  const sessionIds: string[] = []
  let owner: PrismaClient
  let allowed = false
  let sequence = 0

  beforeAll(async () => {
    const ownerUrl = new URL(process.env.DATABASE_URL ?? '')
    const appUrl = new URL(process.env.APP_DATABASE_URL ?? '')
    expect(process.env.TEST_USE_APP_ROLE).toBe('true')
    expect(ownerUrl.username).toBe('stuvin')
    expect(appUrl.username).toBe('stuvin_app')
    expect(ownerUrl.port).toBe('5434')
    expect(ownerUrl.pathname).toBe('/stuvin_web_gate_network_c3_20261117_32')
    expect(appUrl.pathname).toBe(ownerUrl.pathname)

    ownerUrl.searchParams.set('connection_limit', '2')
    owner = new PrismaClient({ datasources: { db: { url: ownerUrl.toString() } } })
    expect(
      await prisma.$queryRaw`SELECT current_user AS role, rolsuper, rolbypassrls FROM pg_roles WHERE rolname = current_user`,
    ).toEqual([{ role: 'stuvin_app', rolsuper: false, rolbypassrls: false }])
    allowed = true
  }, 60000)

  afterAll(async () => {
    try {
      if (allowed && organizations.length > 0) {
        const whereOrg = { organizationId: { in: organizations } }
        await owner.$transaction(
          async tx => {
            await tx.$executeRaw`SET LOCAL session_replication_role = replica`
            await tx.outboxEvent.deleteMany({ where: whereOrg })
            await tx.auditLogBusiness.deleteMany({ where: whereOrg })
            await tx.customerPortalAccess.deleteMany({ where: whereOrg })
            await tx.customerProfile.deleteMany({ where: whereOrg })
            await tx.featureFlag.deleteMany({ where: whereOrg })
            await tx.session.deleteMany({ where: { id: { in: sessionIds } } })
            await tx.user.deleteMany({ where: { id: { in: userIds } } })
            await tx.organization.deleteMany({ where: { id: { in: organizations } } })
          },
          { maxWait: 20000, timeout: 60000 },
        )
      }
    } finally {
      await Promise.all([owner?.$disconnect(), prisma.$disconnect()])
    }
  }, 60000)

  async function createOnboardingFixture(portalEnabled = true): Promise<NetworkPurchaseScope> {
    if (!allowed) throw new Error('Owned clone preflight required')
    const key = `${prefix}_${++sequence}`
    const orgId = `${key}_org`
    const userId = `${key}_usr`
    const sessionId = `${key}_ses`
    organizations.push(orgId)
    userIds.push(userId)
    sessionIds.push(sessionId)

    await owner.$transaction(
      async tx => {
        await tx.organization.create({
          data: {
            id: orgId,
            slug: orgId,
            name: 'STUVIN C3 Onboarding Issuer',
            currency: 'USD',
          },
        })
        await tx.featureFlag.create({
          data: {
            organizationId: orgId,
            key: 'feature_customer_portal_enabled',
            enabled: portalEnabled,
          },
        })
        await tx.user.create({
          data: {
            id: userId,
            email: `${key}@stuvin.test`,
            name: 'STUVIN New Buyer',
            emailVerified: true,
          },
        })
        await tx.session.create({
          data: {
            id: sessionId,
            userId,
            token: `tok_${key}_${randomUUID()}`,
            expiresAt: new Date(Date.now() + 3_600_000),
          },
        })
      },
      { maxWait: 20000, timeout: 60000 },
    )

    return {
      issuerOrganizationId: orgId,
      actorId: userId,
      sessionId,
    }
  }

  const onboardingService = new NetworkPassBuyerOnboardingService(prisma)
  const partyService = new NetworkPassPurchasePartyService(prisma)

  it('transitions buyer party state from ONBOARDING_REQUIRED to READY and supports idempotent replay & recovery', async () => {
    const scope = await createOnboardingFixture(true)

    const beforeParties = await partyService.buyers(scope)
    expect(beforeParties.state).toBe('ONBOARDING_REQUIRED')
    expect(beforeParties.items).toEqual([])

    const commandKey = randomUUID()
    const command = {
      schemaVersion: 1 as const,
      operation: 'ACTIVATE_BUYER_PROFILE' as const,
      commandKey,
      confirmed: true as const,
      expectedScope: scope,
    }

    const onboarded = await onboardingService.onboard(scope, command)
    expect(onboarded.state).toBe('READY')
    expect(onboarded.replayed).toBe(false)
    expect(onboarded.receipt.buyer.name).toBe('STUVIN New Buyer')

    // Replay returns identical receipt with replayed: true
    const replayed = await onboardingService.onboard(scope, command)
    expect(replayed.replayed).toBe(true)
    expect(replayed.receipt).toEqual(onboarded.receipt)

    // Durable command recovery returns READY
    const recovered = await onboardingService.recover(scope, commandKey)
    expect(recovered).toEqual({
      state: 'READY',
      receipt: onboarded.receipt,
      replayed: true,
    })
    expect(await onboardingService.recover(scope, randomUUID())).toEqual({
      state: 'NOT_FOUND',
    })

    // Official C3 party selector now returns READY with the newly created buyer & self-beneficiary
    const afterParties = await partyService.buyers(scope)
    expect(afterParties.state).toBe('READY')
    expect(afterParties.items).toEqual([onboarded.receipt.buyer])

    const afterBeneficiaries = await partyService.beneficiaries(scope, onboarded.receipt.buyer.id)
    expect(afterBeneficiaries.state).toBe('READY')
    expect(afterBeneficiaries.items).toEqual([onboarded.receipt.buyer])
  }, 60000)

  it('rejects onboarding when customer portal feature flag is disabled or scope mismatches', async () => {
    const disabledScope = await createOnboardingFixture(false)

    await expect(
      onboardingService.onboard(disabledScope, {
        schemaVersion: 1,
        operation: 'ACTIVATE_BUYER_PROFILE',
        commandKey: randomUUID(),
        confirmed: true,
        expectedScope: disabledScope,
      }),
    ).rejects.toMatchObject({
      code: 'NETWORK_BUYER_ONBOARDING_PORTAL_DISABLED',
      status: 403,
    })

    await expect(
      onboardingService.onboard(disabledScope, {
        schemaVersion: 1,
        operation: 'ACTIVATE_BUYER_PROFILE',
        commandKey: randomUUID(),
        confirmed: true,
        expectedScope: { ...disabledScope, sessionId: 'ses_stale' },
      }),
    ).rejects.toMatchObject({
      code: 'NETWORK_BUYER_ONBOARDING_CONTEXT_CHANGED',
      status: 409,
    })
  }, 60000)
})
