/**
 * POST /api/webhooks/paypal — Production PayPal Platform Billing Webhook
 *
 * Verifies every event via PayPal /v1/notifications/verify-webhook-signature (fail-closed)
 * and settles STUVIN PlatformInvoice / recurring PlatformSubscription renewals atomically.
 */
import { NextRequest, NextResponse } from 'next/server'
import { platformPrisma, Prisma } from '@stuvin/db'
import { PayPalPlatformGateway } from '@stuvin/finance'
import { resolvePlatformBillingConfig, StudioSubscriptionService } from '@stuvin/organization'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest): Promise<Response> {
  const billingConfig = await resolvePlatformBillingConfig()
  const paypalCfg = billingConfig.paypalConfig
  if (!paypalCfg || !paypalCfg.webhookId) {
    return NextResponse.json(
      { error: 'PayPal webhook verification is not configured on server' },
      { status: 503 },
    )
  }

  let event: Record<string, unknown>
  try {
    event = (await request.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 })
  }

  const hdrs: Record<string, string | undefined> = {}
  request.headers.forEach((value, key) => {
    hdrs[key.toLowerCase()] = value
  })

  const verified = await PayPalPlatformGateway.verifyWebhookSignature(paypalCfg, hdrs, event).catch(
    () => false,
  )
  if (!verified) {
    return NextResponse.json({ error: 'Invalid PayPal webhook signature' }, { status: 401 })
  }

  const eventType = String(event.event_type || '')
  const resource = (event.resource as Record<string, unknown> | undefined) ?? {}

  try {
    if (eventType === 'PAYMENT.CAPTURE.COMPLETED' || eventType === 'PAYMENT.SALE.COMPLETED') {
      const amountObj = (resource.amount as Record<string, unknown> | undefined) ?? {}
      const amountStr = String(amountObj.value || amountObj.total || '').trim()
      const currency = String(amountObj.currency_code || amountObj.currency || 'USD').toUpperCase()
      const transactionRef = String(resource.id || event.id || '').trim()
      const invoiceId =
        typeof resource.custom_id === 'string' && resource.custom_id.trim()
          ? resource.custom_id.trim()
          : typeof resource.custom === 'string' && resource.custom.trim()
            ? resource.custom.trim()
            : null
      const billingAgreementId =
        typeof resource.billing_agreement_id === 'string' && resource.billing_agreement_id.trim()
          ? resource.billing_agreement_id.trim()
          : null

      if (!transactionRef || !amountStr || Number(amountStr) <= 0) {
        return NextResponse.json({ received: true, outcome: 'IGNORED_INVALID_AMOUNT' })
      }

      if (invoiceId) {
        const existingInv = await platformPrisma.platformInvoice.findUnique({
          where: { id: invoiceId },
        })
        if (existingInv) {
          const result = await StudioSubscriptionService.settlePlatformInvoice({
            invoiceId: existingInv.id,
            paidAmount: amountStr,
            currency,
            provider: 'PAYPAL',
            transactionRef,
            paymentDate: new Date(),
            providerPayload: event as unknown as Prisma.InputJsonValue,
            actorId: 'webhook:PAYPAL',
          })

          // Store PayPal subscription external ref if present for future recurring renewals
          if (billingAgreementId && !result.staleSettlement) {
            await platformPrisma.providerSubscriptionMapping.upsert({
              where: {
                provider_externalSubscriptionId: {
                  provider: 'PAYPAL',
                  externalSubscriptionId: billingAgreementId,
                },
              },
              create: {
                subscriptionId: result.subscription.id,
                provider: 'PAYPAL',
                externalSubscriptionId: billingAgreementId,
                status: 'ACTIVE',
                isAuthoritative: true,
              },
              update: {
                subscriptionId: result.subscription.id,
                status: 'ACTIVE',
                isAuthoritative: true,
              },
            })
            await platformPrisma.platformSubscription.update({
              where: { id: result.subscription.id },
              data: { preferredProvider: 'PAYPAL' },
            })
          }

          return NextResponse.json({
            received: true,
            outcome: result.settlementResult,
            invoiceId: existingInv.id,
          })
        }
      }

      // Recurring PayPal Subscription renewal (future cycle)
      if (billingAgreementId) {
        const mapping = await platformPrisma.providerSubscriptionMapping.findUnique({
          where: {
            provider_externalSubscriptionId: {
              provider: 'PAYPAL',
              externalSubscriptionId: billingAgreementId,
            },
          },
          include: { subscription: true },
        })
        const sub = mapping?.subscription
        if (sub) {
          const dup = await platformPrisma.platformPayment.findUnique({
            where: { provider_transactionRef: { provider: 'PAYPAL', transactionRef } },
          })
          if (dup) {
            return NextResponse.json({ received: true, outcome: 'IDEMPOTENT_REPLAY' })
          }

          const now = new Date()
          const periodEnd = new Date(now)
          if (sub.billingCycle === 'YEARLY') {
            periodEnd.setFullYear(periodEnd.getFullYear() + 1)
          } else {
            periodEnd.setMonth(periodEnd.getMonth() + 1)
          }

          await platformPrisma.$transaction(async (tx) => {
            const renewalInv = await tx.platformInvoice.create({
              data: {
                subscriptionId: sub.id,
                organizationId: sub.organizationId,
                amount: new Prisma.Decimal(amountStr),
                paidAmount: new Prisma.Decimal(amountStr),
                currency,
                status: 'PAID',
                planTier: sub.planTier,
                marketingPlanName: `STUVIN Studio ${sub.planTier} Auto-Renewal (PayPal)`,
                provider: 'PAYPAL',
                periodStart: now,
                periodEnd,
                dueAt: now,
                paidAt: now,
                providerPayload: event as unknown as Prisma.InputJsonValue,
              },
            })
            await tx.platformPayment.create({
              data: {
                invoiceId: renewalInv.id,
                organizationId: sub.organizationId,
                amount: new Prisma.Decimal(amountStr),
                currency,
                provider: 'PAYPAL',
                transactionRef,
                paymentDate: now,
                recordedBy: 'webhook:PAYPAL',
                providerPayload: event as unknown as Prisma.InputJsonValue,
              },
            })
            await tx.platformSubscription.update({
              where: { id: sub.id },
              data: {
                status: 'ACTIVE',
                currentPeriodStart: now,
                currentPeriodEnd: periodEnd,
              },
            })
          })

          return NextResponse.json({ received: true, outcome: 'RECURRING_RENEWAL_SETTLED' })
        }
      }

      return NextResponse.json({ received: true, outcome: 'INVOICE_NOT_FOUND' })
    }

    if (eventType === 'BILLING.SUBSCRIPTION.ACTIVATED') {
      const subscriptionId = typeof resource.id === 'string' ? resource.id : null
      const invoiceId = typeof resource.custom_id === 'string' ? resource.custom_id : null
      if (subscriptionId && invoiceId) {
        const inv = await platformPrisma.platformInvoice.findUnique({ where: { id: invoiceId } })
        if (inv) {
          await platformPrisma.providerSubscriptionMapping.upsert({
            where: {
              provider_externalSubscriptionId: {
                provider: 'PAYPAL',
                externalSubscriptionId: subscriptionId,
              },
            },
            create: {
              subscriptionId: inv.subscriptionId,
              provider: 'PAYPAL',
              externalSubscriptionId: subscriptionId,
              status: 'ACTIVE',
              isAuthoritative: true,
            },
            update: {
              subscriptionId: inv.subscriptionId,
              status: 'ACTIVE',
              isAuthoritative: true,
            },
          })
          await platformPrisma.platformSubscription.update({
            where: { id: inv.subscriptionId },
            data: { preferredProvider: 'PAYPAL' },
          })
        }
      }
      return NextResponse.json({ received: true, outcome: 'SUBSCRIPTION_LINKED' })
    }

    if (eventType === 'BILLING.SUBSCRIPTION.CANCELLED' || eventType === 'BILLING.SUBSCRIPTION.SUSPENDED') {
      const subscriptionId = typeof resource.id === 'string' ? resource.id : null
      if (subscriptionId) {
        const mapping = await platformPrisma.providerSubscriptionMapping.findUnique({
          where: {
            provider_externalSubscriptionId: {
              provider: 'PAYPAL',
              externalSubscriptionId: subscriptionId,
            },
          },
        })
        if (mapping) {
          await platformPrisma.providerSubscriptionMapping.update({
            where: { id: mapping.id },
            data: { status: 'CANCELED', isAuthoritative: false },
          })
          await platformPrisma.platformSubscription.update({
            where: { id: mapping.subscriptionId },
            data: { cancelAtPeriodEnd: true },
          })
        }
      }
      return NextResponse.json({ received: true, outcome: 'SUBSCRIPTION_CANCEL_RECORDED' })
    }

    return NextResponse.json({ received: true, outcome: 'EVENT_IGNORED' })
  } catch (err) {
    console.error('[PayPal Webhook Error]:', err)
    return NextResponse.json({ error: 'Failed to process PayPal webhook' }, { status: 500 })
  }
}
