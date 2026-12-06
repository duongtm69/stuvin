import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { PrismaClient } from '@stuvin/db'
import { MobilePushService } from '../src/mobile-push.service.ts'

const describeIfDb = process.env.DATABASE_URL ? describe : describe.skip

describeIfDb('P0-1: Mobile Push Endpoint Ownership & Multi-Tenant Subscriptions (Real PostgreSQL)', () => {
  let prisma: PrismaClient
  let pushService: MobilePushService

  const testSuffix = Date.now()
  const orgAId = `org_push_a_${testSuffix}`
  const orgBId = `org_push_b_${testSuffix}`
  const user1Id = `usr_push_1_${testSuffix}`
  const user2Id = `usr_push_2_${testSuffix}`

  let inst1User1: string
  let inst2User2: string

  const multiTenantDeviceToken = `ExponentPushToken[device_token_multi_tenant_${testSuffix}]`

  beforeAll(async () => {
    prisma = new PrismaClient()
    pushService = new MobilePushService(prisma)

    // Setup real organizations and users
    await prisma.$transaction(async (tx) => {
      await tx.user.createMany({
        data: [
          { id: user1Id, name: 'Push User 1', email: `${user1Id}@example.com` },
          { id: user2Id, name: 'Push User 2', email: `${user2Id}@example.com` },
        ],
      })

      await tx.organization.createMany({
        data: [
          { id: orgAId, name: 'Studio Push A', slug: `push-a-${testSuffix}` },
          { id: orgBId, name: 'Studio Push B', slug: `push-b-${testSuffix}` },
        ],
      })

      // User 1 belongs to BOTH Studio A and Studio B
      // User 2 belongs to Studio B
      await tx.membership.createMany({
        data: [
          { organizationId: orgAId, userId: user1Id, role: 'INSTRUCTOR' },
          { organizationId: orgBId, userId: user1Id, role: 'INSTRUCTOR' },
          { organizationId: orgBId, userId: user2Id, role: 'INSTRUCTOR' },
        ],
      })

      const inst1 = await tx.mobileInstallation.create({
        data: {
          userId: user1Id,
          platform: 'IOS',
          appVersion: '1.0.0',
          deviceModel: 'iPhone 15 Pro',
          status: 'ACTIVE',
        },
      })
      inst1User1 = inst1.id

      const inst2 = await tx.mobileInstallation.create({
        data: {
          userId: user2Id,
          platform: 'ANDROID',
          appVersion: '1.0.0',
          deviceModel: 'Pixel 8',
          status: 'ACTIVE',
        },
      })
      inst2User2 = inst2.id
    })
  })

  it('1. same user/device/token + two organizations -> one endpoint, two subscriptions', async () => {
    // User 1 registers device token in Studio A
    const subA = await pushService.registerPushSubscription({
      userId: user1Id,
      installationId: inst1User1,
      organizationId: orgAId,
      providerToken: multiTenantDeviceToken,
    })

    // User 1 registers same device token in Studio B
    const subB = await pushService.registerPushSubscription({
      userId: user1Id,
      installationId: inst1User1,
      organizationId: orgBId,
      providerToken: multiTenantDeviceToken,
    })

    expect(subA.endpointId).toBe(subB.endpointId)
    expect(subA.id).not.toBe(subB.id)
    expect(subA.organizationId).toBe(orgAId)
    expect(subB.organizationId).toBe(orgBId)
    expect(subA.status).toBe('ACTIVE')
    expect(subB.status).toBe('ACTIVE')

    // Verify DB state: exactly 1 ACTIVE endpoint exists for this token fingerprint
    const fingerprint = MobilePushService.computeTokenFingerprint(multiTenantDeviceToken)
    const endpoints = await prisma.mobilePushEndpoint.findMany({
      where: { tokenFingerprint: fingerprint, status: 'ACTIVE' },
    })
    expect(endpoints).toHaveLength(1)

    // Exactly 2 active subscriptions linked to this 1 endpoint
    const subscriptions = await prisma.mobilePushSubscription.findMany({
      where: { endpointId: endpoints[0]!.id, status: 'ACTIVE' },
    })
    expect(subscriptions).toHaveLength(2)
  })

  it('2. Studio A notification cannot use Studio B-only subscription', async () => {
    // Single-studio token registered only in Studio B
    const tokenStudioBOnly = `ExponentPushToken[token_studio_b_only_${testSuffix}]`
    await pushService.registerPushSubscription({
      userId: user1Id,
      installationId: inst1User1,
      organizationId: orgBId,
      providerToken: tokenStudioBOnly,
    })

    // Dispatching notification for Studio A for User 1 must NOT resolve Studio B-only token
    const tokensForStudioA = await pushService.getActivePushTokensForUser(orgAId, user1Id)
    expect(tokensForStudioA).not.toContain(tokenStudioBOnly)

    // Dispatching for Studio B resolves it
    const tokensForStudioB = await pushService.getActivePushTokensForUser(orgBId, user1Id)
    expect(tokensForStudioB).toContain(tokenStudioBOnly)
  })

  it('3. revoking Studio A membership leaves Studio B active', async () => {
    const multiToken = `ExponentPushToken[token_revoke_test_${testSuffix}]`

    // Register in both Studio A and Studio B
    await pushService.registerPushSubscription({
      userId: user1Id,
      installationId: inst1User1,
      organizationId: orgAId,
      providerToken: multiToken,
    })
    await pushService.registerPushSubscription({
      userId: user1Id,
      installationId: inst1User1,
      organizationId: orgBId,
      providerToken: multiToken,
    })

    // Revoke only Studio A subscription
    await pushService.deactivatePushToken(orgAId, multiToken)

    const fingerprint = MobilePushService.computeTokenFingerprint(multiToken)
    const endpoint = await prisma.mobilePushEndpoint.findFirst({
      where: { tokenFingerprint: fingerprint },
    })
    expect(endpoint).toBeDefined()
    expect(endpoint?.status).toBe('ACTIVE')

    const subA = await prisma.mobilePushSubscription.findFirst({
      where: { endpointId: endpoint!.id, organizationId: orgAId },
    })
    const subB = await prisma.mobilePushSubscription.findFirst({
      where: { endpointId: endpoint!.id, organizationId: orgBId },
    })

    expect(subA?.status).toBe('REVOKED')
    expect(subB?.status).toBe('ACTIVE')
  })

  it('4. another user cannot claim the active endpoint', async () => {
    const user1Token = `ExponentPushToken[token_user1_exclusive_${testSuffix}]`

    // User 1 registers active token
    await pushService.registerPushSubscription({
      userId: user1Id,
      installationId: inst1User1,
      organizationId: orgAId,
      providerToken: user1Token,
    })

    // User 2 attempts to claim active token in Studio B
    await expect(
      pushService.registerPushSubscription({
        userId: user2Id,
        installationId: inst2User2,
        organizationId: orgBId,
        providerToken: user1Token,
      }),
    ).rejects.toThrow('Push token is currently claimed by another active installation')
  })

  it('5. concurrent cross-user claims produce one endpoint owner', async () => {
    const raceToken = `ExponentPushToken[token_race_${testSuffix}]`

    const claim1 = pushService.registerPushSubscription({
      userId: user1Id,
      installationId: inst1User1,
      organizationId: orgAId,
      providerToken: raceToken,
    })

    const claim2 = pushService.registerPushSubscription({
      userId: user2Id,
      installationId: inst2User2,
      organizationId: orgBId,
      providerToken: raceToken,
    })

    const results = await Promise.allSettled([claim1, claim2])
    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(1)

    const fingerprint = MobilePushService.computeTokenFingerprint(raceToken)
    const activeEndpoints = await prisma.mobilePushEndpoint.findMany({
      where: { tokenFingerprint: fingerprint, status: 'ACTIVE' },
    })
    expect(activeEndpoints).toHaveLength(1)
  })

  it('6. logout revokes endpoint and all tenant subscriptions', async () => {
    const logoutToken = `ExponentPushToken[token_logout_${testSuffix}]`

    await pushService.registerPushSubscription({
      userId: user1Id,
      installationId: inst1User1,
      organizationId: orgAId,
      providerToken: logoutToken,
    })
    await pushService.registerPushSubscription({
      userId: user1Id,
      installationId: inst1User1,
      organizationId: orgBId,
      providerToken: logoutToken,
    })

    // User 1 logs out / revokes installation
    await pushService.revokeInstallation(user1Id, inst1User1)

    const fingerprint = MobilePushService.computeTokenFingerprint(logoutToken)
    const endpoint = await prisma.mobilePushEndpoint.findFirst({
      where: { tokenFingerprint: fingerprint },
    })
    expect(endpoint?.status).toBe('REVOKED')

    const subs = await prisma.mobilePushSubscription.findMany({
      where: { endpointId: endpoint!.id },
    })
    expect(subs.every((s) => s.status === 'REVOKED')).toBe(true)

    // Re-activate installation for subsequent tests
    await prisma.mobileInstallation.update({
      where: { id: inst1User1 },
      data: { status: 'ACTIVE', revokedAt: null },
    })
  })

  it('7. DeviceNotRegistered revokes endpoint and all subscriptions', async () => {
    const deadToken = `ExponentPushToken[token_dead_${testSuffix}]`

    await pushService.registerPushSubscription({
      userId: user1Id,
      installationId: inst1User1,
      organizationId: orgAId,
      providerToken: deadToken,
    })
    await pushService.registerPushSubscription({
      userId: user1Id,
      installationId: inst1User1,
      organizationId: orgBId,
      providerToken: deadToken,
    })

    // Provider returns DeviceNotRegistered
    await pushService.deactivateDeviceToken(deadToken)

    const fingerprint = MobilePushService.computeTokenFingerprint(deadToken)
    const endpoint = await prisma.mobilePushEndpoint.findFirst({
      where: { tokenFingerprint: fingerprint },
    })
    expect(endpoint?.status).toBe('REVOKED')

    const subs = await prisma.mobilePushSubscription.findMany({
      where: { endpointId: endpoint!.id },
    })
    expect(subs.every((s) => s.status === 'REVOKED')).toBe(true)
  })

  it('8. token rotation leaves zero duplicate active endpoints', async () => {
    const oldToken = `ExponentPushToken[token_rotation_old_${testSuffix}]`
    const newToken = `ExponentPushToken[token_rotation_new_${testSuffix}]`

    await pushService.registerPushSubscription({
      userId: user1Id,
      installationId: inst1User1,
      organizationId: orgAId,
      providerToken: oldToken,
    })

    // Rotate token
    await pushService.rotatePushToken({
      userId: user1Id,
      installationId: inst1User1,
      oldToken,
      newToken,
    })

    const oldFingerprint = MobilePushService.computeTokenFingerprint(oldToken)
    const newFingerprint = MobilePushService.computeTokenFingerprint(newToken)

    const activeOldEndpoints = await prisma.mobilePushEndpoint.findMany({
      where: { tokenFingerprint: oldFingerprint, status: 'ACTIVE' },
    })
    const activeNewEndpoints = await prisma.mobilePushEndpoint.findMany({
      where: { tokenFingerprint: newFingerprint, status: 'ACTIVE' },
    })

    expect(activeOldEndpoints).toHaveLength(0)
    expect(activeNewEndpoints).toHaveLength(1)
  })

  afterAll(async () => {
    await prisma.mobilePushSubscription.deleteMany({
      where: { organizationId: { in: [orgAId, orgBId] } },
    })
    await prisma.mobilePushEndpoint.deleteMany({
      where: { userId: { in: [user1Id, user2Id] } },
    })
    await prisma.mobileInstallation.deleteMany({
      where: { userId: { in: [user1Id, user2Id] } },
    })
    await prisma.membership.deleteMany({
      where: { organizationId: { in: [orgAId, orgBId] } },
    })
    await prisma.organization.deleteMany({
      where: { id: { in: [orgAId, orgBId] } },
    })
    await prisma.user.deleteMany({
      where: { id: { in: [user1Id, user2Id] } },
    })
  })
})
