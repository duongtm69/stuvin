/**
 * POST /api/webhooks/polar — Production Polar.sh Merchant of Record Webhook
 *
 * Verifies Standard Webhooks HMAC-SHA256 signatures (fail-closed) and settles
 * STUVIN PlatformInvoice and recurring subscription renewals atomically.
 */
import { NextRequest, NextResponse } from 'next/server'
import { platformPrisma, Prisma } from '@stuvin/db'
import { fromGatewayMinorUnits, PolarPlatformGateway } from '@stuvin/finance'
import { resolvePlatformBillingConfig, StudioSubscriptionService } from '@stuvin/organization'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest): Promise<Response> {
  const billingConfig = await resolvePlatformBillingConfig()
  const webhookSecret =
    billingConfig.polarConfig?.webhookSecret ?? process.env.POLAR_WEBHOOK_SECRET?.trim() ?? ''

  if (!webhookSecret) {
    return NextResponse.json(
      { error: 'POLAR_WEBHOOK_SECRET is not configured on server' },
      { status: 503 },
    )
  }

  const rawBody = await request.text()
  const hdrs: Record<string, string | undefined> = {}
  request.headers.forEach((value, key) => {
    hdrs[key.toLowerCase()] = value
  })

  if (!PolarPlatformGateway.verifyWebhookSignature(rawBody, hdrs, webhookSecret)) {
    return NextResponse.json({ error: 'Invalid Polar webhook signature' }, { status: 401 })
  }

  let event: { type?: string; data?: Record<string, unknown> }
  try {
    event = JSON.parse(rawBody) as { type?: string; data?: Record<string, unknown> }
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 })
  }

  const eventType = String(event.type || '')
  const data = event.data ?? {}

  try {
    if (eventType === 'order.paid') {
      const orderId = String(data.id || '').trim()
      const currency = String(data.currency || 'usd').toUpperCase()
      const rawMinor = Number(data.total_amount ?? data.net_amount ?? data.amount ?? 0)
      const amountDecimal = fromGatewayMinorUnits(rawMinor, currency)
      const metadata = (data.metadata as Record<string, unknown> | undefined) ?? {}
      const invoiceId =
        typeof metadata.invoiceId === 'string' && metadata.invoiceId.trim()
          ? metadata.invoiceId.trim()
          : null
      const polarSubscriptionId =
        typeof data.subscription_id === 'string' && data.subscription_id.trim()
          ? data.subscription_id.trim()
          : null

      if (!orderId || amountDecimal.lte(0)) {
        return NextResponse.json({ received: true, outcome: 'IGNORED_INVALID_ORDER' })
      }

      if (invoiceId) {
        const existingInv = await platformPrisma.platformInvoice.findUnique({
          where: { id: invoiceId },
        })
        if (existingInv) {
          const result = await StudioSubscriptionService.settlePlatformInvoice({
            invoiceId: existingInv.id,
            paidAmount: amountDecimal.toString(),
            currency,
            provider: 'POLAR',
            transactionRef: orderId,
            paymentDate: new Date(),
            providerPayload: event as unknown as Prisma.InputJsonValue,
            actorId: 'webhook:POLAR',
          })

          if (polarSubscriptionId && !result.staleSettlement) {
            await platformPrisma.providerSubscriptionMapping.upsert({
              where: {
                provider_externalSubscriptionId: {
                  provider: 'POLAR',
                  externalSubscriptionId: polarSubscriptionId,
                },
              },
              create: {
                subscriptionId: result.subscription.id,
                provider: 'POLAR',
                externalSubscriptionId: polarSubscriptionId,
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
              data: { preferredProvider: 'POLAR' },
            })
          }

          return NextResponse.json({
            received: true,
            outcome: result.settlementResult,
            invoiceId: existingInv.id,
          })
        }
      }

      // Recurring Polar renewal cycle
      if (polarSubscriptionId) {
        const mapping = await platformPrisma.providerSubscriptionMapping.findUnique({
          where: {
            provider_externalSubscriptionId: {
              provider: 'POLAR',
              externalSubscriptionId: polarSubscriptionId,
            },
          },
          include: { subscription: true },
        })
        const sub = mapping?.subscription
        if (sub) {
          const dup = await platformPrisma.platformPayment.findUnique({
            where: { provider_transactionRef: { provider: 'POLAR', transactionRef: orderId } },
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
                amount: amountDecimal,
                paidAmount: amountDecimal,
                currency,
                status: 'PAID',
                planTier: sub.planTier,
                marketingPlanName: `STUVIN Studio ${sub.planTier} Auto-Renewal (Polar)`,
                provider: 'POLAR',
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
                amount: amountDecimal,
                currency,
                provider: 'POLAR',
                transactionRef: orderId,
                paymentDate: now,
                recordedBy: 'webhook:POLAR',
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

    if (eventType === 'subscription.canceled' || eventType === 'subscription.revoked') {
      const subId = typeof data.id === 'string' ? data.id : null
      if (subId) {
        const mapping = await platformPrisma.providerSubscriptionMapping.findUnique({
          where: {
            provider_externalSubscriptionId: {
              provider: 'POLAR',
              externalSubscriptionId: subId,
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
            data: {
              cancelAtPeriodEnd: true,
              ...(eventType === 'subscription.revoked' ? { status: 'CANCELED' } : {}),
            },
          })
        }
      }
      return NextResponse.json({ received: true, outcome: 'SUBSCRIPTION_UPDATED' })
    }

    return NextResponse.json({ received: true, outcome: 'EVENT_IGNORED' })
  } catch (err) {
    console.error('[Polar Webhook Error]:', err)
    return NextResponse.json({ error: 'Failed to process Polar webhook' }, { status: 500 })
  }
}
