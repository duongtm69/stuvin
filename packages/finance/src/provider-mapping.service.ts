import { prisma, setPlatformProviderDefault, type PaymentProvider, type PlatformPaymentProvider, type Prisma } from '@stuvin/db'

const PLATFORM_PAYMENT_PROVIDERS = ['STRIPE', 'SEPAY', 'VNPAY', 'VIETQR', 'MANUAL', 'POLAR', 'PAYPAL'] as const satisfies readonly PlatformPaymentProvider[]
const MEMBER_PAYMENT_PROVIDERS = ['SEPAY', 'MANUAL', 'CASH', 'CARD', 'GIFT_CARD', 'VNPAY', 'VIETQR', 'STRIPE', 'POLAR', 'PAYPAL'] as const satisfies readonly PaymentProvider[]

type MemberMappingDelegate = {
  findFirst: typeof prisma.memberProviderSubscriptionMapping.findFirst
}

function getMemberMappingDelegate(client: unknown): MemberMappingDelegate | null {
  const delegate = (client as { memberProviderSubscriptionMapping?: unknown }).memberProviderSubscriptionMapping
  if (!delegate || typeof (delegate as { findFirst?: unknown }).findFirst !== 'function') return null
  return delegate as MemberMappingDelegate
}

export class MultipleAuthoritativeProvidersError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'MultipleAuthoritativeProvidersError'
  }
}

export class ProviderSubscriptionOwnershipError extends Error {
  constructor() {
    super('Provider subscription is already assigned to another subscription')
    this.name = 'ProviderSubscriptionOwnershipError'
  }
}

export interface RegisterSubscriptionMappingInput {
  subscriptionId: string
  provider: PlatformPaymentProvider
  externalSubscriptionId: string
  status?: string
  isAuthoritative?: boolean
}

export class ProviderMappingService {
  constructor(private readonly db: typeof prisma = prisma) {}

  /**
   * Registers or updates a provider subscription mapping.
   * Enforces invariant (R1-7 & R1-8):
   * When isAuthoritative is set to true, all other provider mappings for this subscription
   * must have isAuthoritative = false, guaranteeing exactly ONE active authority.
   */
  async registerSubscriptionMapping(
    input: RegisterSubscriptionMappingInput,
    dbTx?: Prisma.TransactionClient,
  ) {
    const { subscriptionId, provider, externalSubscriptionId, status = 'ACTIVE', isAuthoritative = false } = input

    const run = async (tx: Prisma.TransactionClient) => {
      // Concurrency Guard (R1-13): Pessimistic row-level lock on the parent PlatformSubscription
      // Serializes concurrent mapping attempts, guaranteeing strictly one authoritative mapping
      await tx.$executeRaw`SELECT id FROM public.platform_subscriptions WHERE id = ${subscriptionId} FOR UPDATE`

      // The parent lock cannot serialize the same external ID claimed by different parents.
      // Check ownership before any mutation so an outer caller may catch this conflict safely.
      const externalKey = JSON.stringify(['platform-provider-mapping', provider, externalSubscriptionId])
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${externalKey}, 0))`
      const existing = await tx.providerSubscriptionMapping.findUnique({
        where: { provider_externalSubscriptionId: { provider, externalSubscriptionId } },
        select: { subscriptionId: true },
      })
      if (existing && existing.subscriptionId !== subscriptionId) {
        throw new ProviderSubscriptionOwnershipError()
      }

      if (isAuthoritative) {
        // Demote any previously authoritative mapping for this subscription
        await tx.providerSubscriptionMapping.updateMany({
          where: { subscriptionId, isAuthoritative: true },
          data: { isAuthoritative: false },
        })
      }

      const mapping = await tx.providerSubscriptionMapping.upsert({
        where: {
          subscriptionId,
          provider_externalSubscriptionId: {
            provider,
            externalSubscriptionId,
          },
        },
        create: {
          subscriptionId,
          provider,
          externalSubscriptionId,
          status,
          isAuthoritative,
        },
        update: {
          status,
          isAuthoritative,
        },
      })

      // If this mapping is authoritative, also update PlatformSubscription.preferredProvider
      if (isAuthoritative) {
        await tx.platformSubscription.update({
          where: { id: subscriptionId },
          data: { preferredProvider: provider },
        })
      }

      return mapping
    }

    if (dbTx) {
      return await run(dbTx)
    }

    return await this.db.$transaction(run)
  }

  /**
   * Resolves the authoritative provider mapping for a subscription.
   */
  async getAuthoritativeMapping(subscriptionId: string) {
    const authoritative = await this.db.providerSubscriptionMapping.findFirst({
      where: { subscriptionId, isAuthoritative: true },
    })
    return authoritative
  }

  /**
   * Retrieves full provider history for a subscription.
   * Shows historical coexistence of Stripe and Polar mappings.
   */
  async getSubscriptionProviderHistory(subscriptionId: string) {
    return await this.db.providerSubscriptionMapping.findMany({
      where: { subscriptionId },
      orderBy: { createdAt: 'desc' },
    })
  }

  /**
   * Persists the default for new subscriptions with an atomic platform audit.
   * Existing authoritative mappings and explicit provider selections are preserved.
   */
  async updatePlatformDefaultProvider(
    newDefault: PlatformPaymentProvider,
    scope: string,
    actor: { actorId: string; ipAddress?: string; userAgent?: string },
  ) {
    return setPlatformProviderDefault(this.db, { provider: newDefault, scope, ...actor })
  }

  /**
   * Unified Provider Mapping Lookup (R4A-4):
   * Single lookup path for future Stripe/PayPal/provider adapters.
   * Resolves whether an externalSubscriptionId belongs to Domain B (PlatformBilling)
   * or Domain A (MemberCommerce).
   * Enforces mutual exclusivity: throws if the provider ID is claimed in both domains.
   */
  async resolveSubscriptionByExternalId(
    provider: string,
    externalSubscriptionId: string,
  ): Promise<{
    domain: 'PLATFORM_BILLING' | 'MEMBER_COMMERCE'
    subscriptionId: string
    organizationId?: string
    isAuthoritative: boolean
    status: string
  } | null> {
    const normalizedProvider = provider.toUpperCase()
    const platformProvider = PLATFORM_PAYMENT_PROVIDERS.find(
      (candidate) => candidate === normalizedProvider,
    )
    const memberProvider = MEMBER_PAYMENT_PROVIDERS.find(
      (candidate) => candidate === normalizedProvider,
    )

    // 1. Check Platform Subscription Mappings (Domain B)
    let platformMapping = null
    if (platformProvider) {
      platformMapping = await this.db.providerSubscriptionMapping.findFirst({
        where: {
          provider: platformProvider,
          externalSubscriptionId,
        },
      })
    }

    // 2. Check Member Provider Subscription Mappings (Domain A)
    let memberMapping = null
    const memberMappingDelegate = getMemberMappingDelegate(this.db)
    if (memberProvider && memberMappingDelegate) {
      memberMapping = await memberMappingDelegate.findFirst({
        where: {
          provider: memberProvider,
          externalSubscriptionId,
        },
      })
    }

    // 3. Mutual Exclusivity Guard: No external subscription ID can be authoritative in both systems
    if (platformMapping && memberMapping) {
      throw new MultipleAuthoritativeProvidersError(
        `Fatal Provider Mapping Collision: externalSubscriptionId ${externalSubscriptionId} exists in both PLATFORM_BILLING and MEMBER_COMMERCE mapping systems`,
      )
    }

    if (platformMapping) {
      return {
        domain: 'PLATFORM_BILLING',
        subscriptionId: platformMapping.subscriptionId,
        isAuthoritative: platformMapping.isAuthoritative,
        status: platformMapping.status,
      }
    }

    if (memberMapping) {
      return {
        domain: 'MEMBER_COMMERCE',
        subscriptionId: memberMapping.memberSubscriptionId,
        organizationId: memberMapping.organizationId,
        isAuthoritative: memberMapping.isAuthoritative,
        status: memberMapping.status,
      }
    }

    return null
  }
}
