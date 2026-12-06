import crypto from 'crypto'
import type { PrismaClient, Prisma, MobilePushEndpoint, MobilePushSubscription } from '@stuvin/db'
import { platformPrisma, withTenantContext } from '@stuvin/db'
import { encrypt, decrypt, parseEncryptionKey, type CryptoContext } from '@stuvin/crypto'
import type { PushTokenDeactivator } from './adapters/push.adapter.ts'

export interface RegisterInstallationInput {
  userId: string
  platform: 'IOS' | 'ANDROID' | 'WEB'
  installationId?: string | undefined
  appVersion: string
  deviceModel?: string | undefined
  osVersion?: string | undefined
}

export interface RegisterPushSubscriptionInput {
  userId: string
  installationId: string
  organizationId: string
  providerToken: string
  provider?: 'EXPO_PUSH' | 'FAKE_PUSH' | undefined
}

export interface RegisteredPushSubscriptionResult {
  id: string
  endpointId: string
  installationId: string
  organizationId: string
  provider: string
  tokenFingerprint: string
  status: string
  lastValidatedAt: Date
  createdAt: Date
  updatedAt: Date
}

export interface RotatePushTokenInput {
  userId: string
  installationId: string
  oldToken: string
  newToken: string
  provider?: 'EXPO_PUSH' | 'FAKE_PUSH' | undefined
}

function getPushEncryptionKey(): Buffer {
  const envKey = process.env.PUSH_ENCRYPTION_KEY || process.env.PAYMENT_ENCRYPTION_KEY
  if (envKey) {
    return parseEncryptionKey(envKey)
  }
  if (process.env.NODE_ENV !== 'test') throw new Error('[Security] PUSH_ENCRYPTION_KEY is required')
  // Explicit test environment only; runtime requires a configured encryption key.
  return Buffer.from('c3R1dmluX3B1c2hfZGV2X3NlY3JldF9rZXlfMzJfYiE=', 'base64')
}

export class MobilePushService implements PushTokenDeactivator {
  constructor(private readonly prisma: PrismaClient, private readonly discovery: Pick<PrismaClient, 'mobilePushSubscription'> = platformPrisma) {}

  private async canReceive(tx: Prisma.TransactionClient, organizationId: string, userId: string): Promise<boolean> {
    const user = await tx.user.findFirst({ where: { id: userId, disabledAt: null }, select: { id: true } })
    if (!user) return false
    const member = await tx.membership.findFirst({ where: { organizationId, userId, deletedAt: null, organization: { deletedAt: null } }, select: { id: true } })
    if (member) return true
    return Boolean(await tx.customerProfile.findFirst({ where: { organizationId, userId, deletedAt: null, status: { not: 'ARCHIVED' }, organization: { deletedAt: null } }, select: { id: true } }))
  }

  private async revokeSubscriptions(tx: Prisma.TransactionClient, endpointIds: string[]) {
    // Global discovery returns only tenant IDs. Writes remain on the app-role
    // transaction, and each statement has its own explicit tenant boundary.
    const tenants = await this.discovery.mobilePushSubscription.findMany({ where: { endpointId: { in: endpointIds } }, select: { organizationId: true }, distinct: ['organizationId'] })
    for (const tenant of tenants) {
      await tx.$executeRawUnsafe("SELECT set_config('app.current_organization_id', $1, true)", tenant.organizationId)
      await tx.mobilePushSubscription.updateMany({ where: { organizationId: tenant.organizationId, endpointId: { in: endpointIds } }, data: { status: 'REVOKED', revokedAt: new Date() } })
    }
  }

  static computeTokenFingerprint(token: string): string {
    return crypto.createHash('sha256').update(token.trim()).digest('hex')
  }

  private encryptToken(token: string, ctx: CryptoContext): string {
    const key = getPushEncryptionKey()
    return encrypt(token.trim(), key, 'v1', ctx)
  }

  private decryptToken(serializedEnvelope: string, ctx: CryptoContext): string {
    const key = getPushEncryptionKey()
    return decrypt(serializedEnvelope, key, ctx)
  }

  async registerInstallation(input: RegisterInstallationInput) {
    const existing = input.installationId ? await this.prisma.mobileInstallation.findUnique({ where: { id: input.installationId } }) : null
    if (input.installationId && (!existing || existing.userId !== input.userId || existing.platform !== input.platform)) throw Object.assign(new Error('Invalid mobile installation'), { statusCode: 403, code: 'PERMISSION_DENIED' })

    if (existing) {
      return this.prisma.mobileInstallation.update({
        where: { id: existing.id },
        data: {
          appVersion: input.appVersion,
          osVersion: input.osVersion ?? existing.osVersion,
          status: 'ACTIVE',
          lastSeenAt: new Date(),
          revokedAt: null,
        },
      })
    }

    return this.prisma.mobileInstallation.create({
      data: {
        userId: input.userId,
        platform: input.platform,
        appVersion: input.appVersion,
        deviceModel: input.deviceModel ?? null,
        osVersion: input.osVersion ?? null,
        status: 'ACTIVE',
        lastSeenAt: new Date(),
      },
    })
  }

  async registerPushSubscription(
    input: RegisterPushSubscriptionInput,
  ): Promise<RegisteredPushSubscriptionResult> {
    const provider = input.provider ?? 'EXPO_PUSH'
    this.validateProviderToken(provider, input.providerToken)
    const fingerprint = MobilePushService.computeTokenFingerprint(input.providerToken)

    return withTenantContext(input.organizationId, async (tx: Prisma.TransactionClient) => {
      // 1. Acquire transaction advisory lock derived from provider + tokenFingerprint
      await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', `push_installation:${input.installationId}`)
      await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', `push_reg:${provider}:${fingerprint}`)

      // 2. Reload installation inside transaction
      const installation = await tx.mobileInstallation.findUnique({
        where: { id: input.installationId },
      })

      if (!installation || installation.userId !== input.userId || installation.status === 'REVOKED') {
        throw Object.assign(new Error('Invalid or revoked mobile installation'), { code: 'PERMISSION_DENIED', statusCode: 403 })
      }

      // 3. A current staff membership or linked customer profile is required.
      if (!await this.canReceive(tx, input.organizationId, input.userId)) {
        throw Object.assign(new Error('User does not have active membership in the target organization'), { code: 'PERMISSION_DENIED', statusCode: 403 })
      }

      // 4. Check active ownership on MobilePushEndpoint: at most ONE active owner across entire DB
      const activeEndpoint = await tx.mobilePushEndpoint.findFirst({
        where: {
          provider,
          tokenFingerprint: fingerprint,
          status: 'ACTIVE',
        },
      })

      let endpoint: MobilePushEndpoint

      if (activeEndpoint) {
        const isSameOwner =
          activeEndpoint.userId === input.userId &&
          activeEndpoint.installationId === input.installationId

        if (!isSameOwner) {
          // Different user/installation attempting to claim active token:
          // Reject without revealing current owner
          throw Object.assign(new Error('Push token is currently claimed by another active installation'), { code: 'PERMISSION_DENIED', statusCode: 403 })
        }

        endpoint = activeEndpoint
      } else {
        // Encrypt token once with stable AAD bound to installationId:userId:provider
        const cryptoCtx: CryptoContext = {
          organizationId: input.userId,
          providerAccountId: input.installationId,
          provider,
        }
        const encryptedProviderToken = this.encryptToken(input.providerToken, cryptoCtx)

        // Check if an inactive or revoked endpoint exists for this installation
        const existingEndpoint = await tx.mobilePushEndpoint.findFirst({
          where: {
            installationId: input.installationId,
            userId: input.userId,
            provider,
            tokenFingerprint: fingerprint,
          },
        })

        if (existingEndpoint) {
          endpoint = await tx.mobilePushEndpoint.update({
            where: { id: existingEndpoint.id },
            data: {
              encryptedProviderToken,
              status: 'ACTIVE',
              revokedAt: null,
              lastValidatedAt: new Date(),
            },
          })
        } else {
          endpoint = await tx.mobilePushEndpoint.create({
            data: {
              installationId: input.installationId,
              userId: input.userId,
              provider,
              encryptedProviderToken,
              tokenFingerprint: fingerprint,
              status: 'ACTIVE',
              lastValidatedAt: new Date(),
            },
          })
        }
      }

      // 5. Manage organization subscription for this endpoint
      const existingSub = await tx.mobilePushSubscription.findFirst({
        where: {
          endpointId: endpoint.id,
          organizationId: input.organizationId,
        },
      })

      let subscription: MobilePushSubscription
      if (existingSub) {
        if (existingSub.status === 'ACTIVE') {
          // Replay: return existing active subscription
          subscription = existingSub
        } else {
          subscription = await tx.mobilePushSubscription.update({
            where: { id: existingSub.id },
            data: {
              status: 'ACTIVE',
              failureCount: 0,
              revokedAt: null,
            },
          })
        }
      } else {
        subscription = await tx.mobilePushSubscription.create({
          data: {
            endpointId: endpoint.id,
            organizationId: input.organizationId,
            status: 'ACTIVE',
          },
        })
      }

      return {
        id: subscription.id,
        endpointId: endpoint.id,
        installationId: endpoint.installationId,
        organizationId: subscription.organizationId,
        provider: endpoint.provider,
        tokenFingerprint: endpoint.tokenFingerprint,
        status: subscription.status,
        lastValidatedAt: endpoint.lastValidatedAt,
        createdAt: subscription.createdAt,
        updatedAt: subscription.updatedAt,
      }
    }, this.prisma)
  }

  private validateProviderToken(provider: string, token: string) {
    if (provider !== 'EXPO_PUSH') throw Object.assign(new Error('Unsupported push provider'), { code: 'INVALID_PUSH_PROVIDER', statusCode: 400 })
    if (!/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(token) || token.length > 4096) throw Object.assign(new Error('Invalid push token'), { code: 'INVALID_PUSH_TOKEN', statusCode: 400 })
  }

  async rotatePushToken(input: RotatePushTokenInput): Promise<MobilePushEndpoint> {
    const provider = input.provider ?? 'EXPO_PUSH'
    this.validateProviderToken(provider, input.oldToken)
    this.validateProviderToken(provider, input.newToken)
    const oldFingerprint = MobilePushService.computeTokenFingerprint(input.oldToken)
    const newFingerprint = MobilePushService.computeTokenFingerprint(input.newToken)

    return this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      // 1. Acquire advisory locks in deterministic sorted order to prevent deadlocks
      await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', `push_installation:${input.installationId}`)
      {
        const lockKeys = [
          `push_reg:${provider}:${oldFingerprint}`,
          `push_reg:${provider}:${newFingerprint}`,
        ].sort()

        for (const l of lockKeys) {
          await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', l)
        }
      }

      // 2. Validate installation
      const installation = await tx.mobileInstallation.findUnique({
        where: { id: input.installationId },
      })
      if (!installation || installation.userId !== input.userId || installation.status === 'REVOKED') {
        throw new Error('Invalid or revoked mobile installation')
      }

      // 3. Find existing old endpoint
      const oldEndpoint = await tx.mobilePushEndpoint.findFirst({
        where: {
          installationId: input.installationId,
          userId: input.userId,
          provider,
          tokenFingerprint: oldFingerprint,
          status: 'ACTIVE',
        },
      })

      if (!oldEndpoint) {
        throw new Error('Existing active push endpoint not found for rotation')
      }

      // 4. Check that new token is not claimed by another active user
      const existingNewEndpoint = await tx.mobilePushEndpoint.findFirst({
        where: {
          provider,
          tokenFingerprint: newFingerprint,
          status: 'ACTIVE',
        },
      })

      if (existingNewEndpoint && existingNewEndpoint.id !== oldEndpoint.id) {
        throw new Error('New push token is currently claimed by another active installation')
      }

      // 5. Encrypt new token with stable AAD
      const cryptoCtx: CryptoContext = {
        organizationId: input.userId,
        providerAccountId: input.installationId,
        provider,
      }
      const encryptedProviderToken = this.encryptToken(input.newToken, cryptoCtx)

      // 6. Atomically update old endpoint to new token and fingerprint
      const updatedEndpoint = await tx.mobilePushEndpoint.update({
        where: { id: oldEndpoint.id },
        data: {
          encryptedProviderToken,
          tokenFingerprint: newFingerprint,
          lastValidatedAt: new Date(),
        },
      })

      return updatedEndpoint
    })
  }

  async revokeInstallation(userId: string, installationId: string): Promise<void> {
    const installation = await this.prisma.mobileInstallation.findUnique({
      where: { id: installationId },
    })

    if (!installation || installation.userId !== userId) {
      return
    }

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', `push_installation:${installationId}`)
      const current = await tx.mobileInstallation.findUnique({ where: { id: installationId } })
      if (!current || current.userId !== userId) return
      await tx.mobileInstallation.update({
        where: { id: installationId },
        data: { status: 'REVOKED', revokedAt: new Date() },
      })

      const endpoints = await tx.mobilePushEndpoint.findMany({
        where: { installationId },
        select: { id: true },
      })
      const endpointIds = endpoints.map((e) => e.id)

      if (endpointIds.length > 0) {
        await tx.mobilePushEndpoint.updateMany({
          where: { id: { in: endpointIds } },
          data: { status: 'REVOKED', revokedAt: new Date() },
        })
        await this.revokeSubscriptions(tx, endpointIds)
      }
    })
  }

  async revokeUserInstallations(userId: string): Promise<void> {
    const installations = await this.prisma.mobileInstallation.findMany({
      where: { userId, status: 'ACTIVE' },
      select: { id: true },
    })

    const ids = installations.map((i) => i.id)
    if (ids.length === 0) return

    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      for (const id of [...ids].sort()) await tx.$executeRawUnsafe('SELECT pg_advisory_xact_lock(hashtext($1))', `push_installation:${id}`)
      await tx.mobileInstallation.updateMany({
        where: { id: { in: ids } },
        data: { status: 'REVOKED', revokedAt: new Date() },
      })

      const endpoints = await tx.mobilePushEndpoint.findMany({
        where: { installationId: { in: ids } },
        select: { id: true },
      })
      const endpointIds = endpoints.map((e) => e.id)

      if (endpointIds.length > 0) {
        await tx.mobilePushEndpoint.updateMany({
          where: { id: { in: endpointIds } },
          data: { status: 'REVOKED', revokedAt: new Date() },
        })
        await this.revokeSubscriptions(tx, endpointIds)
      }
    })
  }

  /**
   * Deactivate push token for a specific organization subscription (e.g. member leaves Studio A).
   * Leaves other organization subscriptions and the endpoint itself ACTIVE.
   */
  async deactivatePushToken(organizationId: string, providerToken: string): Promise<void> {
    const fingerprint = MobilePushService.computeTokenFingerprint(providerToken)
    const endpoint = await this.prisma.mobilePushEndpoint.findFirst({
      where: { tokenFingerprint: fingerprint },
      select: { id: true },
    })

    if (endpoint) {
      await withTenantContext(organizationId, tx => tx.mobilePushSubscription.updateMany({
        where: {
          endpointId: endpoint.id,
          organizationId,
        },
        data: {
          status: 'REVOKED',
          revokedAt: new Date(),
        },
      }), this.prisma)
    }
  }

  /**
   * Deactivate device token across the platform when provider indicates token is dead (e.g. DeviceNotRegistered).
   * Revokes the endpoint and all linked subscriptions across all organizations.
   */
  async deactivateDeviceToken(providerToken: string): Promise<void> {
    const fingerprint = MobilePushService.computeTokenFingerprint(providerToken)
    await this.prisma.$transaction(async (tx: Prisma.TransactionClient) => {
      const endpoint = await tx.mobilePushEndpoint.findFirst({
        where: { tokenFingerprint: fingerprint, status: 'ACTIVE' },
        select: { id: true },
      })

      if (endpoint) {
        await tx.mobilePushEndpoint.update({
          where: { id: endpoint.id },
          data: { status: 'REVOKED', revokedAt: new Date() },
        })
        await this.revokeSubscriptions(tx, [endpoint.id])
      }
    })
  }

  async getActivePushTokensForUser(organizationId: string, userId: string): Promise<string[]> {
    const subscriptions = await withTenantContext(organizationId, async tx => {
      if (!await this.canReceive(tx, organizationId, userId)) return []
      return tx.mobilePushSubscription.findMany({
      where: {
        organizationId,
        status: 'ACTIVE',
        endpoint: {
          userId,
          provider: 'EXPO_PUSH',
          status: 'ACTIVE',
          installation: {
            userId,
            status: 'ACTIVE',
          },
        },
      },
      select: {
        endpoint: {
          select: {
            userId: true,
            installationId: true,
            provider: true,
            encryptedProviderToken: true,
          },
        },
      },
      })
    }, this.prisma)

    const decryptedTokens: string[] = []
    for (const sub of subscriptions) {
      try {
        const cryptoCtx: CryptoContext = {
          organizationId: sub.endpoint.userId,
          providerAccountId: sub.endpoint.installationId,
          provider: sub.endpoint.provider,
        }
        const plainToken = this.decryptToken(sub.endpoint.encryptedProviderToken, cryptoCtx)
        decryptedTokens.push(plainToken)
      } catch {
        // Silently skip corrupted or key-mismatched envelopes without crashing dispatch
      }
    }

    return decryptedTokens
  }
}
