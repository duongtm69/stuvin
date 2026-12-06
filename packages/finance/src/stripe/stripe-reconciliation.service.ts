import { prisma } from '@stuvin/db'
import type Stripe from 'stripe'
import { getStripeClient } from './stripe-client.ts'
import { mapStripeSubscriptionStatus } from './stripe-subscription.service.ts'

export interface ReconciliationResult {
  subscriptionId: string
  stripeSubscriptionId?: string | null
  discrepancies: Array<{
    field: string
    localValue: unknown
    stripeValue: unknown
    repaired: boolean
    requiresManualReview?: boolean
  }>
  repairedCount: number
  manualReviewRequired: boolean
}

export class StripeReconciliationService {
  constructor(private readonly db: typeof prisma = prisma) {}

  /**
   * Reconciles a STUVIN PlatformSubscription with its authoritative Stripe state.
   * STRICT INVARIANT: Never fabricates payments or settlements.
   */
  async reconcileSubscription(subscriptionId: string): Promise<ReconciliationResult> {
    const sub = await this.db.platformSubscription.findUnique({
      where: { id: subscriptionId },
      include: {
        organization: true,
        invoices: {
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
        providerMappings: {
          where: { provider: 'STRIPE' },
        },
      },
    })

    if (!sub) {
      throw new Error(`PlatformSubscription ${subscriptionId} not found`)
    }

    const discrepancies: ReconciliationResult['discrepancies'] = []
    let repairedCount = 0
    let manualReviewRequired = false

    const stripeSubId = sub.stripeSubscriptionId || sub.providerMappings.find((m) => m.isAuthoritative)?.externalSubscriptionId

    if (!stripeSubId) {
      return {
        subscriptionId,
        stripeSubscriptionId: null,
        discrepancies: [{
          field: 'stripeSubscriptionId',
          localValue: null,
          stripeValue: null,
          repaired: false,
          requiresManualReview: false,
        }],
        repairedCount: 0,
        manualReviewRequired: false,
      }
    }

    const stripe = getStripeClient()
    let stripeSub: Stripe.Subscription | null = null
    try {
      stripeSub = await stripe.subscriptions.retrieve(stripeSubId)
    } catch (err: unknown) {
      const stripeErr = err as { statusCode?: number; code?: string }
      if (stripeErr.statusCode === 404 || stripeErr.code === 'resource_missing') {
        discrepancies.push({
          field: 'externalSubscription',
          localValue: stripeSubId,
          stripeValue: 'MISSING_IN_STRIPE',
          repaired: false,
          requiresManualReview: true,
        })
        return {
          subscriptionId,
          stripeSubscriptionId: stripeSubId,
          discrepancies,
          repairedCount: 0,
          manualReviewRequired: true,
        }
      }
      throw err
    }

    // 1. Status Mismatch Check
    const expectedLocalStatus = mapStripeSubscriptionStatus(stripeSub.status)
    if (sub.status !== expectedLocalStatus) {
      await this.db.platformSubscription.update({
        where: { id: sub.id },
        data: { status: expectedLocalStatus },
      })
      discrepancies.push({
        field: 'status',
        localValue: sub.status,
        stripeValue: expectedLocalStatus,
        repaired: true,
      })
      repairedCount++
    }

    // 2. Period Start Mismatch Check
    const stripePeriodStart = new Date(stripeSub.current_period_start * 1000)
    if (Math.abs(sub.currentPeriodStart.getTime() - stripePeriodStart.getTime()) > 1000) {
      await this.db.platformSubscription.update({
        where: { id: sub.id },
        data: { currentPeriodStart: stripePeriodStart },
      })
      discrepancies.push({
        field: 'currentPeriodStart',
        localValue: sub.currentPeriodStart.toISOString(),
        stripeValue: stripePeriodStart.toISOString(),
        repaired: true,
      })
      repairedCount++
    }

    // 3. Period End Mismatch Check
    const stripePeriodEnd = new Date(stripeSub.current_period_end * 1000)
    if (Math.abs(sub.currentPeriodEnd.getTime() - stripePeriodEnd.getTime()) > 1000) {
      await this.db.platformSubscription.update({
        where: { id: sub.id },
        data: { currentPeriodEnd: stripePeriodEnd },
      })
      discrepancies.push({
        field: 'currentPeriodEnd',
        localValue: sub.currentPeriodEnd.toISOString(),
        stripeValue: stripePeriodEnd.toISOString(),
        repaired: true,
      })
      repairedCount++
    }

    // 4. Cancel At Period End Mismatch Check
    const stripeCancelAtPeriodEnd = Boolean(stripeSub.cancel_at_period_end)
    if (sub.cancelAtPeriodEnd !== stripeCancelAtPeriodEnd) {
      await this.db.platformSubscription.update({
        where: { id: sub.id },
        data: { cancelAtPeriodEnd: stripeCancelAtPeriodEnd },
      })
      discrepancies.push({
        field: 'cancelAtPeriodEnd',
        localValue: sub.cancelAtPeriodEnd,
        stripeValue: stripeCancelAtPeriodEnd,
        repaired: true,
      })
      repairedCount++
    }

    // 5. Invoices check: detect if Stripe invoice is paid while local is PENDING
    const latestStripeInvoiceId = typeof stripeSub.latest_invoice === 'string'
      ? stripeSub.latest_invoice
      : stripeSub.latest_invoice?.id

    if (latestStripeInvoiceId) {
      const localInvoice = sub.invoices.find((i) => i.stripeInvoiceId === latestStripeInvoiceId)
      if (localInvoice && localInvoice.status === 'PENDING') {
        const stripeInv = await stripe.invoices.retrieve(latestStripeInvoiceId)
        if (stripeInv.status === 'paid') {
          // Ambiguous financial discrepancy: requires manual review or authoritative webhook settlement
          // STRICT INVARIANT: DO NOT fabricate payment here directly; flag for review!
          discrepancies.push({
            field: 'invoiceStatus',
            localValue: 'PENDING',
            stripeValue: 'PAID',
            repaired: false,
            requiresManualReview: true,
          })
          manualReviewRequired = true
        }
      }
    }

    return {
      subscriptionId,
      stripeSubscriptionId: stripeSubId,
      discrepancies,
      repairedCount,
      manualReviewRequired,
    }
  }
}
