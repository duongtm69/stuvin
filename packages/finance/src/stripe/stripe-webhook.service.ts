import { prisma, Prisma } from '@stuvin/db'
import type Stripe from 'stripe'
import { verifyStripeWebhookSignature, getStripeClient } from './stripe-client.ts'
import { mapStripeSubscriptionStatus } from './stripe-subscription.service.ts'
import { fromGatewayMinorUnits } from '../money.ts'

export interface WebhookProcessResult {
  processed: boolean
  duplicate?: boolean
  eventType: string
  eventId: string
  action?: string
  error?: string
}

export class StripeWebhookService {
  constructor(
    private readonly db: typeof prisma = prisma,
    private readonly stripeClient?: Stripe,
  ) {}

  private getStripe(): Stripe | null {
    if (this.stripeClient) return this.stripeClient
    try {
      return getStripeClient()
    } catch {
      return null
    }
  }

  /**
   * Verifies Stripe signature and processes webhook event with idempotency and authoritative state protection.
   */
  async handleWebhook(
    rawBody: string | Buffer,
    signature: string | null,
    webhookSecret?: string,
  ): Promise<WebhookProcessResult> {
    // 1. Fail-closed signature verification (R3-10)
    const event = verifyStripeWebhookSignature(rawBody, signature, webhookSecret)

    return await this.processEvent(event)
  }

  /**
   * Idempotent event processing.
   */
  async processEvent(event: Stripe.Event): Promise<WebhookProcessResult> {
    const eventId = event.id
    const eventType = event.type

    // 2. Event deduplication check (R3-11)
    const existingEvent = await this.db.platformPaymentEvent.findUnique({
      where: {
        provider_providerEventId: {
          provider: 'STRIPE',
          providerEventId: eventId,
        },
      },
    })
    if (existingEvent && existingEvent.processingStatus === 'PROCESSED') {
      return {
        processed: true,
        duplicate: true,
        eventType,
        eventId,
        action: 'DUPLICATE_IGNORED',
      }
    }

    try {
      let action = 'UNHANDLED_EVENT'

      switch (eventType) {
        case 'invoice.paid': {
          action = await this.handleInvoicePaid(event.data.object as Stripe.Invoice)
          break
        }

        case 'invoice.payment_failed': {
          action = await this.handleInvoicePaymentFailed(event.data.object as Stripe.Invoice)
          break
        }

        case 'customer.subscription.created':
        case 'customer.subscription.updated': {
          action = await this.handleSubscriptionUpdated(event.data.object as Stripe.Subscription)
          break
        }

        case 'customer.subscription.deleted': {
          action = await this.handleSubscriptionDeleted(event.data.object as Stripe.Subscription)
          break
        }

        case 'payment_intent.succeeded':
        case 'payment_intent.payment_failed': {
          action = 'PAYMENT_INTENT_OBSERVED'
          break
        }

        default:
          action = 'IGNORED_EVENT_TYPE'
          break
      }

      // Record processed event for deduplication
      if (this.db.platformPaymentEvent.upsert) {
        await this.db.platformPaymentEvent.upsert({
          where: {
            provider_providerEventId: {
              provider: 'STRIPE',
              providerEventId: eventId,
            },
          },
          create: {
            provider: 'STRIPE',
            providerEventId: eventId,
            transactionRef: eventId,
            amount: new Prisma.Decimal(0),
            currency: 'USD',
            rawPayload: event as unknown as Prisma.InputJsonValue,
            processingStatus: 'PROCESSED',
          },
          update: {
            processingStatus: 'PROCESSED',
          },
        }).catch((e) => {
          if ((e as { code?: string }).code !== 'P2002') console.warn('[StripeWebhook] Event log error:', e)
        })
      } else if (existingEvent && this.db.platformPaymentEvent.update) {
        await this.db.platformPaymentEvent.update({
          where: {
            provider_providerEventId: {
              provider: 'STRIPE',
              providerEventId: eventId,
            },
          },
          data: {
            processingStatus: 'PROCESSED',
          },
        }).catch(() => {})
      } else {
        await this.db.platformPaymentEvent.create({
          data: {
            provider: 'STRIPE',
            providerEventId: eventId,
            transactionRef: eventId,
            amount: new Prisma.Decimal(0),
            currency: 'USD',
            rawPayload: event as unknown as Prisma.InputJsonValue,
            processingStatus: 'PROCESSED',
          },
        }).catch((e) => {
          // P2002 on event duplicate is benign
          if ((e as { code?: string }).code !== 'P2002') console.warn('[StripeWebhook] Event log error:', e)
        })
      }

      return {
        processed: true,
        duplicate: false,
        eventType,
        eventId,
        action,
      }
    } catch (err: unknown) {
      console.error('[StripeWebhook] Event processing failure:', eventType, eventId, err)
      throw err
    }
  }

  private async handleInvoicePaid(stripeInvoice: Stripe.Invoice): Promise<string> {
    const subscriptionMeta = (
      stripeInvoice as Stripe.Invoice & { subscription_details?: { metadata?: Record<string, string> | null } }
    ).subscription_details?.metadata
    const invoiceId = stripeInvoice.metadata?.['invoiceId'] ?? subscriptionMeta?.['invoiceId']
    const stripeSubscriptionId =
      typeof stripeInvoice.subscription === 'string'
        ? stripeInvoice.subscription
        : stripeInvoice.subscription?.id ?? null
    const stripeCustomerId =
      typeof stripeInvoice.customer === 'string'
        ? stripeInvoice.customer
        : stripeInvoice.customer?.id ?? null
    const transactionRef = (
      typeof stripeInvoice.payment_intent === 'string'
        ? stripeInvoice.payment_intent
        : stripeInvoice.payment_intent?.id || stripeInvoice.id
    )

    // Idempotency check on PlatformPayment transactionRef
    const existingPayment = await this.db.platformPayment.findUnique({
      where: {
        provider_transactionRef: {
          provider: 'STRIPE',
          transactionRef,
        },
      },
    })
    if (existingPayment) {
      return 'PAYMENT_ALREADY_SETTLED'
    }

    // Locate PlatformInvoice: by metadata.invoiceId OR by stripeInvoiceId
    const invoice = await this.db.platformInvoice.findFirst({
      where: {
        OR: [
          ...(invoiceId ? [{ id: invoiceId }] : []),
          { stripeInvoiceId: stripeInvoice.id },
        ],
      },
      include: {
        subscription: true,
      },
    })

    if (!invoice) {
      // Automatic recurring Stripe renewal (month 2 / year 2) without a pre-created pending invoice:
      if (stripeSubscriptionId) {
        const recurringSub = await this.db.platformSubscription.findFirst({
          where: { stripeSubscriptionId },
        })
        if (recurringSub) {
          const renewalCurrency = (stripeInvoice.currency || 'VND').toUpperCase()
          const rawMinor = Number(stripeInvoice.amount_paid || stripeInvoice.amount_due || stripeInvoice.total || 0)
          const renewalAmount = fromGatewayMinorUnits(rawMinor, renewalCurrency)
          const paidAt = new Date(
            stripeInvoice.status_transitions?.paid_at
              ? stripeInvoice.status_transitions.paid_at * 1000
              : Date.now(),
          )
          const periodStart = Number.isFinite(stripeInvoice.period_start)
            ? new Date(stripeInvoice.period_start * 1000)
            : new Date()
          const periodEnd = Number.isFinite(stripeInvoice.period_end)
            ? new Date(stripeInvoice.period_end * 1000)
            : new Date(Date.now() + 30 * 86400000)

          await this.db.$transaction(async (tx) => {
            const createdInv = await tx.platformInvoice.create({
              data: {
                subscriptionId: recurringSub.id,
                organizationId: recurringSub.organizationId,
                amount: renewalAmount.toString(),
                paidAmount: renewalAmount.toString(),
                currency: renewalCurrency,
                status: 'PAID',
                planTier: recurringSub.planTier,
                marketingPlanName: `STUVIN Studio ${recurringSub.planTier} Auto-Renewal`,
                provider: 'STRIPE',
                stripeInvoiceId: stripeInvoice.id,
                periodStart,
                periodEnd,
                dueAt: paidAt,
                paidAt,
                providerPayload: stripeInvoice as unknown as Prisma.InputJsonValue,
              },
            })
            await tx.platformPayment.create({
              data: {
                invoiceId: createdInv.id,
                organizationId: recurringSub.organizationId,
                amount: renewalAmount,
                currency: renewalCurrency,
                provider: 'STRIPE',
                transactionRef,
                paymentDate: paidAt,
                providerPayload: stripeInvoice as unknown as Prisma.InputJsonValue,
              },
            })
            await tx.platformSubscription.update({
              where: { id: recurringSub.id },
              data: {
                status: 'ACTIVE',
                currentPeriodStart: periodStart,
                currentPeriodEnd: periodEnd,
              },
            })
          })
          return 'RECURRING_RENEWAL_SETTLED'
        }
      }
      return 'INVOICE_NOT_FOUND'
    }

    if (invoice.status === 'PAID') {
      return 'INVOICE_ALREADY_PAID'
    }

    // Provider authority verification (R1-14 / R3-4)
    if (invoice.subscription) {
      const activeMapping = await this.db.providerSubscriptionMapping.findFirst({
        where: {
          subscriptionId: invoice.subscription.id,
          isAuthoritative: true,
        },
      })
      const authoritativeProvider = activeMapping?.provider ?? invoice.subscription.preferredProvider ?? 'STRIPE'
      if (authoritativeProvider !== 'STRIPE') {
        throw new Error(
          `NON_AUTHORITATIVE_PROVIDER_WEBHOOK: Subscription ${invoice.subscription.id} authoritative provider is ${authoritativeProvider}, received STRIPE`,
        )
      }
    }

    const currency = (stripeInvoice.currency || invoice.currency || 'AUD').toUpperCase()
    const rawPaidMinor = Number(stripeInvoice.amount_paid || stripeInvoice.amount_due || stripeInvoice.total || 0)
    const paidAmountDecimal = fromGatewayMinorUnits(rawPaidMinor, currency)
    const paidAtDate = new Date(
      stripeInvoice.status_transitions?.paid_at
        ? stripeInvoice.status_transitions.paid_at * 1000
        : Date.now(),
    )

    try {
      await this.db.$transaction(async (tx) => {
        // 1. Record immutable PlatformPayment
        await tx.platformPayment.create({
          data: {
            invoiceId: invoice.id,
            organizationId: invoice.organizationId,
            amount: paidAmountDecimal,
            currency,
            provider: 'STRIPE',
            transactionRef,
            paymentDate: paidAtDate,
            providerPayload: stripeInvoice as unknown as Prisma.InputJsonValue,
          },
        })

        // 2. Mark PlatformInvoice PAID
        await tx.platformInvoice.update({
          where: { id: invoice.id },
          data: {
            status: 'PAID',
            paidAmount: paidAmountDecimal.toString(),
            paidAt: paidAtDate,
            stripeInvoiceId: stripeInvoice.id,
            providerPayload: stripeInvoice as unknown as Prisma.InputJsonValue,
          },
        })

        // 3. R3-8 STALE INVOICE GUARD
        // INVARIANT: Only the CURRENT actionable pending plan invoice may activate a pending plan!
        const hasPendingPlan = Boolean(invoice.subscription?.pendingPlanInvoiceId)
        const isCurrentPendingInvoice =
          hasPendingPlan &&
          invoice.subscription?.pendingPlanInvoiceId === invoice.id &&
          invoice.status !== 'VOID'
        const isRegularCycleInvoice = !hasPendingPlan

        if (isCurrentPendingInvoice) {
          // Authoritative target tier promotion
          const settledTier =
            invoice.subscription?.pendingPlanTier ||
            invoice.planTier ||
            invoice.subscription?.planTier ||
            'FREE'

          await tx.platformSubscription.update({
            where: { id: invoice.subscriptionId },
            data: {
              status: 'ACTIVE',
              planTier: settledTier,
              pendingPlanTier: null,
              pendingPlanInvoiceId: null,
              pendingPlanEffectiveAt: null,
              ...(stripeSubscriptionId ? { stripeSubscriptionId } : {}),
              ...(stripeCustomerId ? { stripeCustomerId } : {}),
              currentPeriodStart: Number.isFinite(stripeInvoice.period_start)
                ? new Date(stripeInvoice.period_start * 1000)
                : (invoice.periodStart || new Date()),
              currentPeriodEnd: Number.isFinite(stripeInvoice.period_end)
                ? new Date(stripeInvoice.period_end * 1000)
                : (invoice.periodEnd || new Date(Date.now() + 30 * 86400000)),
            },
          })

          await tx.organization.update({
            where: { id: invoice.organizationId },
            data: { planTier: settledTier },
          })
        } else if (isRegularCycleInvoice) {
          // Normal cycle renewal of already-active subscription
          const currentTier = invoice.subscription?.planTier || invoice.planTier || 'FREE'

          await tx.platformSubscription.update({
            where: { id: invoice.subscriptionId },
            data: {
              status: 'ACTIVE',
              planTier: currentTier,
              currentPeriodStart: Number.isFinite(stripeInvoice.period_start)
                ? new Date(stripeInvoice.period_start * 1000)
                : (invoice.periodStart || new Date()),
              currentPeriodEnd: Number.isFinite(stripeInvoice.period_end)
                ? new Date(stripeInvoice.period_end * 1000)
                : (invoice.periodEnd || new Date(Date.now() + 30 * 86400000)),
            },
          })

          await tx.organization.update({
            where: { id: invoice.organizationId },
            data: { planTier: currentTier },
          })
        } else {
          // Stale / superseded invoice: funds settled, but DO NOT mutate planTier or clear pendingPlanTier!
          console.warn(
            `[OBSERVABILITY] STALE_PLAN_INVOICE_SETTLED: invoice ${invoice.id} settled for org ${invoice.organizationId}, but active pendingPlanInvoiceId is ${invoice.subscription?.pendingPlanInvoiceId}. Entitlement unmutated, reconciliation required.`,
          )
        }
      })
      return 'INVOICE_SETTLED'
    } catch (err: unknown) {
      if ((err as { code?: string }).code === 'P2002') {
        return 'DUPLICATE_PAYMENT_TRANSACTION_REF'
      }
      throw err
    }
  }

  private async handleInvoicePaymentFailed(stripeInvoice: Stripe.Invoice): Promise<string> {
    // 1. Retrieve authoritative Stripe invoice if available
    const stripe = this.getStripe()
    let authoritativeInvoice = stripeInvoice
    if (stripe && stripeInvoice?.id) {
      try {
        authoritativeInvoice = await stripe.invoices.retrieve(stripeInvoice.id)
      } catch (err) {
        console.warn('[StripeWebhook] Failed to retrieve authoritative invoice from Stripe:', err)
      }
    }

    const invoiceId = authoritativeInvoice.metadata?.['invoiceId'] || stripeInvoice.metadata?.['invoiceId']
    const invoice = await this.db.platformInvoice.findFirst({
      where: {
        OR: [
          ...(invoiceId ? [{ id: invoiceId }] : []),
          { stripeInvoiceId: stripeInvoice.id },
        ],
      },
    })

    if (!invoice) {
      return 'INVOICE_NOT_FOUND'
    }

    // 2. Out-of-order / recovery protection (R3-12):
    // Stale payment_failed cannot regress an already-paid invoice to past_due.
    if (invoice.status === 'PAID' || authoritativeInvoice.status === 'paid') {
      return 'INVOICE_ALREADY_PAID_IGNORED'
    }

    await this.db.$transaction(async (tx) => {
      // Mark invoice PAST_DUE
      await tx.platformInvoice.update({
        where: { id: invoice.id },
        data: {
          status: 'PAST_DUE',
          providerPayload: authoritativeInvoice as unknown as Prisma.InputJsonValue,
        },
      })

      // Mark subscription PAST_DUE
      await tx.platformSubscription.update({
        where: { id: invoice.subscriptionId },
        data: { status: 'PAST_DUE' },
      })

      // Record failed payment attempt (R1-3 / R3-17)
      const idempotencyKey = `plat_att_failed_${invoice.id}_${Date.now()}`
      await tx.paymentAttempt.create({
        data: {
          domain: 'PLATFORM_BILLING',
          organizationId: invoice.organizationId,
          platformInvoiceId: invoice.id,
          provider: 'STRIPE',
          amount: invoice.amount,
          currency: invoice.currency,
          status: 'FAILED',
          externalAttemptId: typeof authoritativeInvoice.payment_intent === 'string' ? authoritativeInvoice.payment_intent : null,
          idempotencyKey,
          errorCode: 'PAYMENT_FAILED',
          errorMessage: 'Stripe invoice payment failed',
        },
      })
    })

    return 'INVOICE_MARKED_PAST_DUE'
  }

  private async handleSubscriptionUpdated(
    stripeSub: Stripe.Subscription,
  ): Promise<string> {
    // 1. Retrieve authoritative Stripe subscription if available
    const stripe = this.getStripe()
    let authoritativeSub = stripeSub
    if (stripe && stripeSub?.id) {
      try {
        authoritativeSub = await stripe.subscriptions.retrieve(stripeSub.id)
      } catch (err) {
        console.warn('[StripeWebhook] Failed to retrieve authoritative subscription from Stripe:', err)
      }
    }

    const sub = await this.db.platformSubscription.findFirst({
      where: {
        OR: [
          { stripeSubscriptionId: authoritativeSub.id },
          ...(authoritativeSub.metadata?.organizationId ? [{ organizationId: authoritativeSub.metadata.organizationId }] : []),
        ],
      },
    })

    if (!sub) return 'SUBSCRIPTION_NOT_FOUND'

    // 2. Anti-resurrection protection (R3-12):
    // Stale subscription.updated cannot resurrect a canceled subscription.
    if (sub.status === 'CANCELED' || authoritativeSub.status === 'canceled') {
      if (sub.status !== 'CANCELED') {
        await this.db.platformSubscription.update({
          where: { id: sub.id },
          data: {
            status: 'CANCELED',
            canceledAt: authoritativeSub.canceled_at ? new Date(authoritativeSub.canceled_at * 1000) : new Date(),
            cancelAtPeriodEnd: false,
          },
        })
      }
      await this.db.providerSubscriptionMapping.updateMany({
        where: {
          subscriptionId: sub.id,
          externalSubscriptionId: authoritativeSub.id,
        },
        data: {
          status: 'canceled',
          isAuthoritative: false,
        },
      })
      return 'SUBSCRIPTION_ALREADY_CANCELED_IGNORED'
    }

    const mappedStatus = mapStripeSubscriptionStatus(authoritativeSub.status)
    const currentPeriodStart = new Date(authoritativeSub.current_period_start * 1000)
    const currentPeriodEnd = new Date(authoritativeSub.current_period_end * 1000)
    const cancelAtPeriodEnd = Boolean(authoritativeSub.cancel_at_period_end)
    const canceledAt = authoritativeSub.canceled_at ? new Date(authoritativeSub.canceled_at * 1000) : null

    await this.db.platformSubscription.update({
      where: { id: sub.id },
      data: {
        status: mappedStatus,
        currentPeriodStart,
        currentPeriodEnd,
        cancelAtPeriodEnd,
        canceledAt,
        cancelReason: authoritativeSub.cancellation_details?.reason || sub.cancelReason,
      },
    })

    // Also sync ProviderSubscriptionMapping status
    await this.db.providerSubscriptionMapping.updateMany({
      where: {
        subscriptionId: sub.id,
        externalSubscriptionId: authoritativeSub.id,
      },
      data: {
        status: authoritativeSub.status,
      },
    })

    return 'SUBSCRIPTION_UPDATED'
  }

  private async handleSubscriptionDeleted(stripeSub: Stripe.Subscription): Promise<string> {
    const stripe = this.getStripe()
    let authoritativeSub = stripeSub
    if (stripe && stripeSub?.id) {
      try {
        authoritativeSub = await stripe.subscriptions.retrieve(stripeSub.id)
      } catch {
        // Stripe retrieve on deleted subscription may 404 or return status: 'canceled'
      }
    }

    const sub = await this.db.platformSubscription.findFirst({
      where: {
        OR: [
          { stripeSubscriptionId: authoritativeSub.id },
          ...(authoritativeSub.metadata?.organizationId ? [{ organizationId: authoritativeSub.metadata.organizationId }] : []),
        ],
      },
    })

    if (!sub) return 'SUBSCRIPTION_NOT_FOUND'

    await this.db.$transaction(async (tx) => {
      await tx.platformSubscription.update({
        where: { id: sub.id },
        data: {
          status: 'CANCELED',
          canceledAt: authoritativeSub.canceled_at ? new Date(authoritativeSub.canceled_at * 1000) : new Date(),
          cancelAtPeriodEnd: false,
          cancelReason: authoritativeSub.cancellation_details?.reason || 'STRIPE_SUBSCRIPTION_DELETED',
        },
      })

      // Revert org planTier projection to FREE
      await tx.organization.update({
        where: { id: sub.organizationId },
        data: { planTier: 'FREE' },
      })

      await tx.providerSubscriptionMapping.updateMany({
        where: {
          subscriptionId: sub.id,
          externalSubscriptionId: authoritativeSub.id,
        },
        data: {
          status: 'canceled',
          isAuthoritative: false,
        },
      })
    })

    return 'SUBSCRIPTION_CANCELED'
  }
}
