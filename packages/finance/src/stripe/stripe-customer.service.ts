import { prisma, Prisma } from '@stuvin/db'
import { getStripeClient } from './stripe-client.ts'

export class CrossTenantStripeResourceError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'CrossTenantStripeResourceError'
  }
}

export interface GetOrCreateStripeCustomerOptions {
  organizationId: string
  orgName?: string | undefined
  ownerEmail?: string | undefined
  existingCustomerId?: string | null | undefined
  businessOperationId?: string | undefined
}

export class StripeCustomerService {
  constructor(private readonly db: typeof prisma = prisma) {}

  /**
   * Concurrency-safe Get or Create canonical Stripe Customer mapping for a Studio.
   * Serializes parallel requests using DB transaction lock and handles P2002 deduplication.
   */
  async getOrCreatePlatformCustomer(options: GetOrCreateStripeCustomerOptions) {
    const { organizationId } = options

    if (!organizationId || typeof organizationId !== 'string') {
      throw new Error('organizationId is required')
    }

    try {
      return await this.db.$transaction(async (tx) => {
        // 1. Fast check if canonical mapping already exists
        const existing = await tx.providerCustomerMapping.findUnique({
          where: {
            domain_entityId_provider: {
              domain: 'PLATFORM',
              entityId: organizationId,
              provider: 'STRIPE',
            },
          },
        })
        if (existing) {
          return existing
        }

        // 2. Lock parent Organization row to serialize concurrent creation attempts
        if (typeof tx.$executeRawUnsafe === 'function') {
          await tx.$executeRawUnsafe(
            'SELECT id FROM "organizations" WHERE id = $1 FOR UPDATE',
            organizationId,
          )
        }

        // Re-check after lock acquired
        const afterLock = await tx.providerCustomerMapping.findUnique({
          where: {
            domain_entityId_provider: {
              domain: 'PLATFORM',
              entityId: organizationId,
              provider: 'STRIPE',
            },
          },
        })
        if (afterLock) {
          return afterLock
        }

        // 3. Create Stripe Customer via Stripe API with deterministic business idempotency key
        let externalCustomerId = options.existingCustomerId
        if (!externalCustomerId) {
          const stripe = getStripeClient()
          const createParams: {
            name: string
            email?: string
            metadata: { organizationId: string; domain: string }
          } = {
            name: options.orgName || `Studio ${organizationId}`,
            metadata: {
              organizationId,
              domain: 'PLATFORM',
            },
          }
          if (options.ownerEmail) {
            createParams.email = options.ownerEmail
          }

          const opId = options.businessOperationId || organizationId
          const customer = await stripe.customers.create(
            createParams,
            {
              idempotencyKey: `platform-customer-create:${opId}`,
            },
          )
          externalCustomerId = customer.id
        }

        // 4. Create canonical ProviderCustomerMapping
        const created = await tx.providerCustomerMapping.create({
          data: {
            domain: 'PLATFORM',
            entityId: organizationId,
            provider: 'STRIPE',
            externalCustomerId,
            metadata: {
              orgName: options.orgName,
              ownerEmail: options.ownerEmail,
            },
          },
        })

        // Also update compatibility column on PlatformSubscription if exists
        await tx.platformSubscription.updateMany({
          where: { organizationId },
          data: { stripeCustomerId: externalCustomerId },
        })

        return created
      })
    } catch (err: unknown) {
      if (
        (typeof Prisma.PrismaClientKnownRequestError === 'function' &&
          err instanceof Prisma.PrismaClientKnownRequestError &&
          err.code === 'P2002') ||
        (typeof err === 'object' && err !== null && 'code' in err && (err as { code: string }).code === 'P2002')
      ) {
        // Concurrent race caught by DB unique constraint
        const mapping = await this.db.providerCustomerMapping.findUnique({
          where: {
            domain_entityId_provider: {
              domain: 'PLATFORM',
              entityId: organizationId,
              provider: 'STRIPE',
            },
          },
        })
        if (mapping) return mapping
      }
      throw err
    }
  }

  /**
   * Verifies that the given Stripe customer ID belongs to the specified organization.
   * Throws CrossTenantStripeResourceError on mismatch.
   */
  async verifyCustomerOwnership(organizationId: string, externalCustomerId: string): Promise<void> {
    const mapping = await this.db.providerCustomerMapping.findUnique({
      where: {
        provider_externalCustomerId: {
          provider: 'STRIPE',
          externalCustomerId,
        },
      },
    })

    if (!mapping || mapping.entityId !== organizationId || mapping.domain !== 'PLATFORM') {
      throw new CrossTenantStripeResourceError(
        `Stripe Customer ${externalCustomerId} does not belong to organization ${organizationId}`,
      )
    }
  }
}
