import { describe, it, expect, beforeEach, vi } from 'vitest'
import {
  MobilePushService,
  FakeMobilePushProviderAdapter,
  ExpoPushProviderAdapter,
  assertSafePushPayload,
  ProductionProviderError,
} from '../src/index.ts'

describe('Mobile Push Notification & Token Registry Tests', () => {
  const mockPrisma = {
    $executeRawUnsafe: vi.fn().mockResolvedValue(1),
    mobileInstallation: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    membership: {
      findFirst: vi.fn(),
    },
    customerProfile: { findFirst: vi.fn().mockResolvedValue(null) },
    user: { findFirst: vi.fn().mockResolvedValue({ id: 'isolated-user' }) },
    mobilePushEndpoint: {
      findFirst: vi.fn(),
      findMany: vi.fn().mockResolvedValue([{ id: 'end_1' }]),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    mobilePushSubscription: {
      findFirst: vi.fn(),
      findMany: vi.fn().mockResolvedValue([{ organizationId: 'org_studio1' }]),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      upsert: vi.fn(),
    },
    $transaction: vi.fn(async (callback) => {
      if (Array.isArray(callback)) {
        return Promise.all(callback)
      }
      return callback(mockPrisma)
    }),
  } as any

  let pushService: MobilePushService

  beforeEach(() => {
    vi.clearAllMocks()
    pushService = new MobilePushService(mockPrisma, mockPrisma)
  })

  it('computes deterministic SHA-256 fingerprint from push token', () => {
    const token = 'ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]'
    const fp1 = MobilePushService.computeTokenFingerprint(token)
    const fp2 = MobilePushService.computeTokenFingerprint(token)
    expect(fp1).toHaveLength(64)
    expect(fp1).toBe(fp2)
  })

  it('P0-1: rejects cross-tenant token registration if user has no membership', async () => {
    mockPrisma.mobileInstallation.findUnique.mockResolvedValue({
      id: 'inst_1',
      userId: 'usr_1',
      status: 'ACTIVE',
    })
    mockPrisma.membership.findFirst.mockResolvedValue(null) // No membership in target org

    await expect(
      pushService.registerPushSubscription({
        userId: 'usr_1',
        installationId: 'inst_1',
        organizationId: 'org_unauthorized_studio',
        providerToken: 'ExponentPushToken[abc]',
      }),
    ).rejects.toThrow(/membership/i)
  })

  it('P0-2: device cannot register push token for another user', async () => {
    mockPrisma.mobileInstallation.findUnique.mockResolvedValue({
      id: 'inst_1',
      userId: 'usr_other_user', // belongs to different user
      status: 'ACTIVE',
    })

    await expect(
      pushService.registerPushSubscription({
        userId: 'usr_1',
        installationId: 'inst_1',
        organizationId: 'org_studio1',
        providerToken: 'ExponentPushToken[abc]',
      }),
    ).rejects.toThrow(/invalid or revoked/i)
  })

  it('P0-3: token already claimed by another active installation is rejected without revealing owner', async () => {
    mockPrisma.mobileInstallation.findUnique.mockResolvedValue({
      id: 'inst_2',
      userId: 'usr_2',
      status: 'ACTIVE',
    })
    mockPrisma.membership.findFirst.mockResolvedValue({ id: 'mem_2' })

    // Existing active endpoint belonging to user 1 on this device
    mockPrisma.mobilePushEndpoint.findFirst.mockResolvedValue({
      id: 'end_prior_user',
      userId: 'usr_1',
      installationId: 'inst_1',
      status: 'ACTIVE',
    })

    await expect(
      pushService.registerPushSubscription({
        userId: 'usr_2',
        installationId: 'inst_2',
        organizationId: 'org_studio1',
        providerToken: 'ExponentPushToken[shared_device]',
      }),
    ).rejects.toThrow(/claimed by another active installation/i)
  })

  it('P0-4: logout / revocation disables subsequent delivery', async () => {
    mockPrisma.mobileInstallation.findUnique.mockResolvedValue({
      id: 'inst_1',
      userId: 'usr_1',
      status: 'ACTIVE',
    })
    mockPrisma.mobilePushEndpoint.findMany.mockResolvedValue([{ id: 'end_1' }])

    await pushService.revokeInstallation('usr_1', 'inst_1')

    expect(mockPrisma.mobileInstallation.update).toHaveBeenCalledWith({
      where: { id: 'inst_1' },
      data: expect.objectContaining({ status: 'REVOKED' }),
    })
    expect(mockPrisma.mobilePushEndpoint.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['end_1'] } },
      data: expect.objectContaining({ status: 'REVOKED' }),
    })
    expect(mockPrisma.mobilePushSubscription.updateMany).toHaveBeenCalledWith({
      where: { organizationId: 'org_studio1', endpointId: { in: ['end_1'] } },
      data: expect.objectContaining({ status: 'REVOKED' }),
    })
  })

  it('P0-6: provider invalid-token response triggers exact token deactivation', async () => {
    const mockDeactivator = {
      deactivatePushToken: vi.fn(),
    }
    const transport: typeof fetch = async () => {
      return new Response(
        JSON.stringify({
          data: {
            status: 'error',
            message: 'The recipient is no longer registered',
            details: { error: 'DeviceNotRegistered' },
          },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }
    const adapter = new ExpoPushProviderAdapter(mockDeactivator, undefined, 10_000, transport)

    await expect(
      adapter.send({
        destination: 'ExponentPushToken[unregistered_token]',
        body: 'Test Notification',
        data: { organizationId: 'org_studio1' },
      }),
    ).rejects.toThrow(/DeviceNotRegistered/)

    expect(mockDeactivator.deactivatePushToken).toHaveBeenCalledWith(
      'org_studio1',
      'ExponentPushToken[unregistered_token]',
    )
  })

  it('P0-8: push payload asserts zero prohibited sensitive fields on lock-screen', () => {
    // Valid payload
    expect(() =>
      assertSafePushPayload({
        destination: 'ExponentPushToken[123]',
        subject: 'Lớp học sắp bắt đầu',
        body: 'Buổi học Vinyasa Yoga sẽ bắt đầu lúc 18:00 tại Phòng 1.',
        data: { screen: 'CustomerSchedule', classSessionId: 'sess_101' },
      }),
    ).not.toThrow()

    // Prohibited payload with sensitive password or token
    expect(() =>
      assertSafePushPayload({
        destination: 'ExponentPushToken[123]',
        subject: 'Bảo mật',
        body: 'Mật khẩu mới của bạn là: secret123',
      }),
    ).toThrow(/Prohibited sensitive/i)

    // Prohibited medical note
    expect(() =>
      assertSafePushPayload({
        destination: 'ExponentPushToken[123]',
        body: 'Ghi chú y tế: medical_note',
      }),
    ).toThrow(/Prohibited sensitive/i)
  })

  it('P0-10: Fake provider cannot run in production environment', () => {
    expect(() => new FakeMobilePushProviderAdapter(true)).toThrow(ProductionProviderError)
  })
})
