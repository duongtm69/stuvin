import { randomUUID } from 'node:crypto'
import { Prisma, withTenantContext, type PrismaClient } from '@stuvin/db'
import type { NetworkPurchaseScope } from './network-pass-purchase.contract'
import { networkPurchasePartyId } from './network-pass-purchase-parties.contract'
import {
  NetworkPassBuyerOnboardingError,
  assertNetworkBuyerOnboardingScope,
  networkPassBuyerOnboardingIntentHash,
  parseNetworkPassBuyerOnboardingCommand,
  parseNetworkPassBuyerOnboardingCommandKey,
  type NetworkPassBuyerOnboardingReceipt,
} from './network-pass-buyer-onboarding.contract'

function signedScope(raw: NetworkPurchaseScope): NetworkPurchaseScope {
  return {
    issuerOrganizationId: networkPurchasePartyId(raw.issuerOrganizationId),
    actorId: networkPurchasePartyId(raw.actorId),
    sessionId: networkPurchasePartyId(raw.sessionId),
  }
}

export class NetworkPassBuyerOnboardingService {
  constructor(private readonly db: PrismaClient) {}

  private async verifyActorAndPortal(tx: Prisma.TransactionClient, scope: NetworkPurchaseScope): Promise<void> {
    await tx.$executeRaw`SELECT set_config('app.current_user_id', ${scope.actorId}, true), set_config('app.current_session_id', ${scope.sessionId}, true)`
    const rows = await tx.$queryRaw<Array<{ value: unknown }>>`SELECT public.stuvin_network_purchase_actor() value`
    if (rows.length !== 1 || rows[0]?.value !== true) {
      throw new NetworkPassBuyerOnboardingError('NETWORK_BUYER_ONBOARDING_UNAVAILABLE', 403)
    }
    await tx.$queryRaw`SELECT id FROM public.feature_flags WHERE "organizationId" = ${scope.issuerOrganizationId} AND key = 'feature_customer_portal_enabled' FOR SHARE NOWAIT`
    const enabled = await tx.$queryRaw<Array<{ enabled: boolean }>>`SELECT enabled FROM public.feature_flags WHERE "organizationId" = ${scope.issuerOrganizationId} AND key = 'feature_customer_portal_enabled'`
    if (enabled.length !== 1 || enabled[0]?.enabled !== true) {
      throw new NetworkPassBuyerOnboardingError('NETWORK_BUYER_ONBOARDING_PORTAL_DISABLED', 403)
    }
  }

  async onboard(
    authority: NetworkPurchaseScope,
    rawCommand: unknown,
  ): Promise<{ state: 'READY'; receipt: NetworkPassBuyerOnboardingReceipt; replayed: boolean }> {
    const scope = signedScope(authority)
    const command = parseNetworkPassBuyerOnboardingCommand(rawCommand)
    assertNetworkBuyerOnboardingScope(scope, command.expectedScope)

    const orgId = scope.issuerOrganizationId
    const intentHash = networkPassBuyerOnboardingIntentHash(scope, command)
    const outboxKey = `network-buyer-onboarding:${orgId}:${scope.actorId}:${command.commandKey}`
    const actorFenceKey = `network-buyer-onboarding-actor:${orgId}:${scope.actorId}`

    return withTenantContext(
      orgId,
      async tx => {
        await this.verifyActorAndPortal(tx, scope)
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${outboxKey}, 0))`

        const existingOutbox = await tx.outboxEvent.findUnique({
          where: { idempotencyKey: outboxKey },
        })
        if (existingOutbox) {
          const payload = existingOutbox.payload as {
            actorId?: string
            intentHash?: string
            receipt?: NetworkPassBuyerOnboardingReceipt
          } | null
          if (
            existingOutbox.organizationId !== orgId ||
            !payload ||
            payload.actorId !== scope.actorId ||
            payload.intentHash !== intentHash ||
            !payload.receipt
          ) {
            throw new NetworkPassBuyerOnboardingError('NETWORK_BUYER_ONBOARDING_COMMAND_CONFLICT', 409)
          }
          await this.verifyActorAndPortal(tx, scope)
          return { state: 'READY' as const, receipt: payload.receipt, replayed: true }
        }

        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${actorFenceKey}, 0))`
        const [user] = await tx.$queryRaw<Array<{ id: string; name: string | null; email: string | null; disabledAt: Date | null }>>`
          SELECT id, name, email, "disabledAt" FROM public.users WHERE id = ${scope.actorId} FOR SHARE NOWAIT
        `
        if (!user || user.disabledAt !== null) {
          throw new NetworkPassBuyerOnboardingError('NETWORK_BUYER_ONBOARDING_ACTOR_UNAVAILABLE', 403)
        }

        const displayName = (user.name ?? '').trim() || 'Khách hàng STUVIN'

        // Find existing active profile for this user at issuerOrganizationId or create one
        let profile = await tx.customerProfile.findFirst({
          where: {
            organizationId: orgId,
            userId: scope.actorId,
            status: 'ACTIVE',
            archivedAt: null,
            deletedAt: null,
          },
          orderBy: { id: 'asc' },
        })

        if (!profile) {
          profile = await tx.customerProfile.create({
            data: {
              organizationId: orgId,
              userId: scope.actorId,
              fullName: displayName.slice(0, 200),
              email: user.email,
              status: 'ACTIVE',
            },
          })
        }

        const access = await tx.customerPortalAccess.upsert({
          where: {
            organizationId_userId_customerProfileId: {
              organizationId: orgId,
              userId: scope.actorId,
              customerProfileId: profile.id,
            },
          },
          update: {
            accessRole: 'SELF',
            status: 'ACTIVE',
            deletedAt: null,
          },
          create: {
            organizationId: orgId,
            userId: scope.actorId,
            customerProfileId: profile.id,
            accessRole: 'SELF',
            status: 'ACTIVE',
          },
        })

        // Verify the newly provisioned buyer profile satisfies the official C3 SQL party check
        const partyVerified = await tx.$queryRaw<Array<{ value: unknown }>>`
          SELECT public.stuvin_network_purchase_parties(${profile.id}, ${profile.id}, true) value
        `
        if (partyVerified.length !== 1 || partyVerified[0]?.value !== true) {
          throw new NetworkPassBuyerOnboardingError('NETWORK_BUYER_ONBOARDING_VERIFICATION_FAILED', 503)
        }

        const now = (await tx.$queryRaw<Array<{ now: Date }>>`SELECT clock_timestamp()::timestamptz(3) AS now`)[0]!.now
        const commandId = randomUUID()
        const receipt: NetworkPassBuyerOnboardingReceipt = {
          schemaVersion: 1,
          commandId,
          commandKey: command.commandKey,
          issuerOrganizationId: orgId,
          actorId: scope.actorId,
          sessionId: scope.sessionId,
          buyer: {
            id: profile.id,
            name: profile.fullName,
          },
          portalAccessId: access.id,
          recordedAt: now.toISOString(),
        }

        await tx.auditLogBusiness.create({
          data: {
            organizationId: orgId,
            actorId: scope.actorId,
            entity: 'NetworkBuyerOnboarding',
            entityId: commandId,
            action: 'NETWORK_PASS_BUYER_ONBOARDING_COMMITTED',
            metadata: JSON.parse(JSON.stringify({ intentHash, receipt })) as Prisma.InputJsonValue,
          },
        })

        await tx.outboxEvent.create({
          data: {
            organizationId: orgId,
            eventType: 'network.buyer_onboarding_completed',
            aggregateType: 'CUSTOMER_PORTAL_ACCESS',
            aggregateId: access.id,
            idempotencyKey: outboxKey,
            status: 'PENDING',
            payload: JSON.parse(
              JSON.stringify({
                actorId: scope.actorId,
                intentHash,
                receipt,
              }),
            ) as Prisma.InputJsonValue,
          },
        })

        await this.verifyActorAndPortal(tx, scope)
        return { state: 'READY' as const, receipt, replayed: false }
      },
      this.db,
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    )
  }

  async recover(
    authority: NetworkPurchaseScope,
    rawCommandKey: unknown,
  ): Promise<{ state: 'READY'; receipt: NetworkPassBuyerOnboardingReceipt; replayed: true } | { state: 'NOT_FOUND' }> {
    const scope = signedScope(authority)
    const commandKey = parseNetworkPassBuyerOnboardingCommandKey(rawCommandKey)
    const orgId = scope.issuerOrganizationId
    const outboxKey = `network-buyer-onboarding:${orgId}:${scope.actorId}:${commandKey}`

    return withTenantContext(
      orgId,
      async tx => {
        await this.verifyActorAndPortal(tx, scope)
        const existingOutbox = await tx.outboxEvent.findUnique({
          where: { idempotencyKey: outboxKey },
        })
        if (!existingOutbox) return { state: 'NOT_FOUND' as const }
        const payload = existingOutbox.payload as {
          actorId?: string
          receipt?: NetworkPassBuyerOnboardingReceipt
        } | null
        if (
          existingOutbox.organizationId !== orgId ||
          !payload ||
          payload.actorId !== scope.actorId ||
          !payload.receipt
        ) {
          throw new NetworkPassBuyerOnboardingError('NETWORK_BUYER_ONBOARDING_COMMAND_CONFLICT', 409)
        }
        await this.verifyActorAndPortal(tx, scope)
        return { state: 'READY' as const, receipt: payload.receipt, replayed: true as const }
      },
      this.db,
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    )
  }
}
