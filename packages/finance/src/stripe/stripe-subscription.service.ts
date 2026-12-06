import { prisma, PlanTier, BillingCycle, PlatformSubscriptionStatus, Prisma } from '@stuvin/db'
import type Stripe from 'stripe'
import { getStripeClient } from './stripe-client.ts'
import { StripeCustomerService, CrossTenantStripeResourceError } from './stripe-customer.service.ts'
import { StripePriceService } from './stripe-price.service.ts'
import { ProviderMappingService } from '../provider-mapping.service.ts'

export function mapStripeSubscriptionStatus(
  stripeStatus: Stripe.Subscription.Status,
): PlatformSubscriptionStatus {
  switch (stripeStatus) {
    case 'active':
      return 'ACTIVE'
    case 'trialing':
      return 'TRIALING'
    case 'past_due':
      return 'PAST_DUE'
    case 'canceled':
      return 'CANCELED'
    case 'unpaid':
      return 'PAST_DUE'
    case 'incomplete':
      return 'PENDING_ACTIVATION'
    case 'incomplete_expired':
      return 'CANCELED'
    case 'paused':
      return 'PAUSED'
    default:
      return 'ACTIVE'
  }
}

export interface CreateNativeStripeSubscriptionInput {
  organizationId: string
  planTier: string
  billingCycle?: string
  currency?: string
  ownerEmail?: string
  ownerName?: string
  orgName?: string
  paymentMethodId?: string
  businessOperationId?: string
}

export class StripeSubscriptionService {
  private readonly customerService: StripeCustomerService
  private readonly priceService: StripePriceService
  private readonly providerMappingService: ProviderMappingService

  constructor(private readonly db: typeof prisma = prisma) {
    this.customerService = new StripeCustomerService(db)
    this.priceService = new StripePriceService(db)
    this.providerMappingService = new ProviderMappingService(db)
  }

  /**
   * Creates a native Stripe Subscription for Domain B Platform SaaS Billing.
   * STRICT INVARIANT: Does NOT activate paid plan until authoritative settlement.
   */
  async createNativeStripeSubscription(input: CreateNativeStripeSubscriptionInput) {
    const { organizationId, planTier, billingCycle = 'MONTHLY', currency = 'AUD' } = input

    // 1. Resolve canonical Customer
    const customerMapping = await this.customerService.getOrCreatePlatformCustomer({
      organizationId,
      ...(input.orgName ? { orgName: input.orgName } : {}),
      ...(input.ownerEmail ? { ownerEmail: input.ownerEmail } : {}),
    })

    // 2. Resolve canonical Price
    const resolvedPrice = await this.priceService.resolveStripePrice(
      planTier,
      billingCycle,
      currency,
    )

    const stripe = getStripeClient()

    // 3. Attach and verify paymentMethod if provided
    if (input.paymentMethodId) {
      try {
        const pm = await stripe.paymentMethods.retrieve(input.paymentMethodId)
        if (pm.customer && pm.customer !== customerMapping.externalCustomerId) {
          throw new CrossTenantStripeResourceError(
            `PaymentMethod ${input.paymentMethodId} belongs to another customer`,
          )
        }
        if (!pm.customer) {
          await stripe.paymentMethods.attach(input.paymentMethodId, {
            customer: customerMapping.externalCustomerId,
          })
        }
      } catch (err) {
        if (err instanceof CrossTenantStripeResourceError) throw err
        // Re-throw if verification fails
        throw new Error(`Failed to verify payment method: ${(err as Error).message}`)
      }
    }

    // 3.5. Policy A: Provider-Side Supersession of existing pending upgrade invoice
    const existingSubBeforeCreate = await this.db.platformSubscription.findUnique({
      where: { organizationId },
    })
    if (existingSubBeforeCreate?.pendingPlanInvoiceId) {
      const priorInvoice = await this.db.platformInvoice.findUnique({
        where: { id: existingSubBeforeCreate.pendingPlanInvoiceId },
      })
      if (priorInvoice && priorInvoice.status === 'PENDING') {
        if (priorInvoice.stripeInvoiceId) {
          const provInv = await stripe.invoices.retrieve(priorInvoice.stripeInvoiceId)
          if (provInv.status === 'paid') {
            throw new Error(
              'PLAN_CHANGE_ALREADY_PENDING_PAID: Previous pending Stripe invoice is already paid in Stripe. Reconciliation required.',
            )
          }
          if (provInv.status !== 'void') {
            const voided = await stripe.invoices.voidInvoice(priorInvoice.stripeInvoiceId)
            if (voided.status !== 'void') {
              throw new Error(`Failed to void provider-side invoice: status is ${voided.status}`)
            }
          }
        }
        await this.db.platformInvoice.update({
          where: { id: priorInvoice.id },
          data: { status: 'VOID' },
        })
      }
    }

    // 4. Create Stripe Subscription with durable business operation idempotency key
    const businessOperationId = input.businessOperationId || `sub_op_${organizationId}_${Date.now()}`
    const idempotencyKey = `platform-subscription-create:${businessOperationId}`
    const createSubParams: {
      customer: string
      items: Array<{ price: string }>
      payment_behavior: 'default_incomplete'
      expand: string[]
      default_payment_method?: string
      metadata: {
        organizationId: string
        planTier: string
        canonicalPriceId: string
        businessOperationId: string
      }
    } = {
      customer: customerMapping.externalCustomerId,
      items: [{ price: resolvedPrice.externalPriceId }],
      payment_behavior: 'default_incomplete',
      expand: ['latest_invoice.payment_intent'],
      metadata: {
        organizationId,
        planTier: resolvedPrice.canonicalPriceDefinition.planTier,
        canonicalPriceId: resolvedPrice.canonicalPriceDefinition.canonicalPriceId,
        businessOperationId,
      },
    }
    if (input.paymentMethodId) {
      createSubParams.default_payment_method = input.paymentMethodId
    }

    const stripeSub = await stripe.subscriptions.create(
      createSubParams,
      { idempotencyKey },
    )

    const latestInvoice = stripeSub.latest_invoice as Stripe.Invoice | null
    const paymentIntent = (latestInvoice && typeof latestInvoice !== 'string' && latestInvoice.payment_intent) as Stripe.PaymentIntent | null

    const currentPeriodStart = new Date(stripeSub.current_period_start * 1000)
    const currentPeriodEnd = new Date(stripeSub.current_period_end * 1000)
    const dueAt = new Date(currentPeriodStart.getTime() + 7 * 86400 * 1000)

    // 5. Synchronize canonical Platform models in atomic transaction
    return await this.db.$transaction(async (tx) => {
      // Find existing subscription
      const existingSub = await tx.platformSubscription.findUnique({
        where: { organizationId },
      })

      const effectiveTier = existingSub?.planTier ?? 'FREE'
      const targetTier = resolvedPrice.canonicalPriceDefinition.planTier as PlanTier

      // Upsert PlatformSubscription: keep current effective tier, store target in pending
      const sub = await tx.platformSubscription.upsert({
        where: { organizationId },
        create: {
          organizationId,
          planTier: effectiveTier, // Remains FREE/current until payment settles!
          status: mapStripeSubscriptionStatus(stripeSub.status),
          billingCycle: resolvedPrice.canonicalPriceDefinition.billingInterval as BillingCycle,
          preferredProvider: 'STRIPE',
          billingExecutionMode: 'PROVIDER_MANAGED',
          commercialModel: 'DIRECT_MERCHANT',
          stripeCustomerId: customerMapping.externalCustomerId,
          stripeSubscriptionId: stripeSub.id,
          stripePriceId: resolvedPrice.externalPriceId,
          pendingPlanTier: targetTier,
          pendingPlanEffectiveAt: currentPeriodStart,
          currentPeriodStart,
          currentPeriodEnd,
          cancelAtPeriodEnd: Boolean(stripeSub.cancel_at_period_end),
        },
        update: {
          preferredProvider: 'STRIPE',
          billingExecutionMode: 'PROVIDER_MANAGED',
          commercialModel: 'DIRECT_MERCHANT',
          stripeCustomerId: customerMapping.externalCustomerId,
          stripeSubscriptionId: stripeSub.id,
          stripePriceId: resolvedPrice.externalPriceId,
          pendingPlanTier: targetTier,
          pendingPlanEffectiveAt: currentPeriodStart,
          currentPeriodStart,
          currentPeriodEnd,
          cancelAtPeriodEnd: Boolean(stripeSub.cancel_at_period_end),
        },
      })

      // Create PlatformInvoice (PENDING)
      const invoiceAmount = new Prisma.Decimal(
        resolvedPrice.canonicalPriceDefinition.amount.amount.toString(),
      )

      const inv = await tx.platformInvoice.create({
        data: {
          subscriptionId: sub.id,
          organizationId,
          amount: invoiceAmount,
          currency: resolvedPrice.canonicalPriceDefinition.currency,
          status: 'PENDING',
          planTier: targetTier,
          marketingPlanName: `STUVIN Studio ${targetTier} Plan`,
          provider: 'STRIPE',
          stripeInvoiceId: latestInvoice?.id ?? null,
          stripePaymentIntentId: paymentIntent?.id ?? null,
          periodStart: currentPeriodStart,
          periodEnd: currentPeriodEnd,
          dueAt,
        },
      })

      // Link pendingPlanInvoiceId
      await tx.platformSubscription.update({
        where: { id: sub.id },
        data: { pendingPlanInvoiceId: inv.id },
      })

      // Register authoritative ProviderSubscriptionMapping
      await this.providerMappingService.registerSubscriptionMapping({
        subscriptionId: sub.id,
        provider: 'STRIPE',
        externalSubscriptionId: stripeSub.id,
        status: stripeSub.status,
        isAuthoritative: true,
      }, tx)

      return {
        subscription: sub,
        invoice: inv,
        stripeSubscriptionId: stripeSub.id,
        stripeInvoiceId: latestInvoice?.id ?? null,
        clientSecret: paymentIntent?.client_secret ?? null,
        paymentUrl: latestInvoice?.hosted_invoice_url ?? null,
        status: stripeSub.status,
      }
    })
  }

  /**
   * Cancels a Stripe Subscription.
   * Default: cancel_at_period_end = true (preserves entitlement until period end).
   */
  async cancelStripeSubscription(
    organizationId: string,
    options: { atPeriodEnd?: boolean; reason?: string; businessOperationId?: string } = {},
  ) {
    const { atPeriodEnd = true, reason } = options

    const sub = await this.db.platformSubscription.findUnique({
      where: { organizationId },
    })

    if (!sub || !sub.stripeSubscriptionId) {
      throw new Error(`No active Stripe subscription found for organization ${organizationId}`)
    }

    const stripe = getStripeClient()
    const opId = options.businessOperationId || `cancel_${organizationId}_${Date.now()}`
    const idempotencyKey = `platform-subscription-cancel:${opId}`

    if (atPeriodEnd) {
      // Standard cancellation: cancel at period end
      const updated = await stripe.subscriptions.update(
        sub.stripeSubscriptionId,
        { cancel_at_period_end: true },
        { idempotencyKey },
      )

      await this.db.platformSubscription.update({
        where: { id: sub.id },
        data: {
          cancelAtPeriodEnd: true,
          cancelReason: reason || 'STUDIO_CANCEL_AT_PERIOD_END',
        },
      })

      return {
        canceled: true,
        atPeriodEnd: true,
        currentPeriodEnd: new Date(updated.current_period_end * 1000),
      }
    } else {
      // Immediate cancellation (privileged platform operation)
      const canceled = await stripe.subscriptions.cancel(
        sub.stripeSubscriptionId,
        {},
        { idempotencyKey },
      )

      await this.db.$transaction(async (tx) => {
        await tx.platformSubscription.update({
          where: { id: sub.id },
          data: {
            status: 'CANCELED',
            canceledAt: new Date(),
            cancelReason: reason || 'IMMEDIATE_ADMIN_CANCELLATION',
            cancelAtPeriodEnd: false,
          },
        })

        await tx.organization.update({
          where: { id: organizationId },
          data: { planTier: 'FREE' },
        })

        await tx.providerSubscriptionMapping.updateMany({
          where: {
            subscriptionId: sub.id,
            externalSubscriptionId: canceled.id,
          },
          data: {
            status: 'canceled',
            isAuthoritative: false,
          },
        })
      })

      return {
        canceled: true,
        atPeriodEnd: false,
        canceledAt: new Date(),
      }
    }
  }

  /**
   * Creates a Stripe Customer Portal session.
   * Enforces server-side tenant ownership validation.
   */
  async createCustomerPortalSession(organizationId: string, returnUrl: string) {
    if (!returnUrl || typeof returnUrl !== 'string') {
      throw new Error('returnUrl is required')
    }

    try {
      const parsedUrl = new URL(returnUrl, 'http://localhost:3000')
      const host = parsedUrl.hostname
      const appDomain = (process.env.APP_DOMAIN || process.env.NEXT_PUBLIC_APP_DOMAIN || 'stuvin.com').toLowerCase()
      const isAllowed =
        host === 'localhost' ||
        host === '127.0.0.1' ||
        host === appDomain ||
        host.endsWith(`.${appDomain}`) ||
        host === 'stuvin.com' ||
        host.endsWith('.stuvin.com') ||
        host.endsWith('.localhost')
      if (!isAllowed) {
        throw new Error(`DISALLOWED_PORTAL_RETURN_URL: Return URL host "${host}" is not server-allowlisted`)
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.message.startsWith('DISALLOWED_PORTAL_RETURN_URL')) {
        throw err
      }
      throw new Error(`DISALLOWED_PORTAL_RETURN_URL: Malformed returnUrl "${returnUrl}"`)
    }

    const mapping = await this.db.providerCustomerMapping.findUnique({
      where: {
        domain_entityId_provider: {
          domain: 'PLATFORM',
          entityId: organizationId,
          provider: 'STRIPE',
        },
      },
    })

    if (!mapping) {
      throw new Error(`Organization ${organizationId} does not have a connected Stripe customer`)
    }

    const stripe = getStripeClient()
    const session = await stripe.billingPortal.sessions.create({
      customer: mapping.externalCustomerId,
      return_url: returnUrl,
    })

    return {
      url: session.url,
    }
  }
}
