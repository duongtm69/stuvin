import type { Prisma, MemberSubscription, Invoice, Entitlement } from '@stuvin/db'
import { MemberSubscriptionDomainError, SubscriptionNotFoundError, type SettleSubscriptionPeriodInput } from './member-subscription.types.ts'
import { validateSubscriptionTransition } from './member-subscription-state-machine.ts'
import { isManualPlanSnapshot, activateManualPlanPeriod, verifyManualPlanInvoice } from './manual-plan-snapshot.ts'
import { grantSubscriptionPeriodEntitlement } from './member-period-entitlement.ts'

async function emitOutboxEvent(tx: Prisma.TransactionClient, event: {
  organizationId: string; eventType: string; aggregateType?: string; aggregateId?: string
  payload: Prisma.InputJsonValue; idempotencyKey: string
}) {
  await tx.outboxEvent.upsert({ where: { idempotencyKey: event.idempotencyKey }, create: {
    ...event, aggregateType: event.aggregateType ?? null, aggregateId: event.aggregateId ?? null, status: 'PENDING',
  }, update: {} })
}

/** Finalizes existing, verified financial facts. It never creates a Payment or marks an invoice paid. */
export async function settleVerifiedMemberPeriod(tx: Prisma.TransactionClient, input: SettleSubscriptionPeriodInput): Promise<{
  subscription: MemberSubscription; invoice: Invoice; entitlement: Entitlement
}> {
  // 1. Advisory lock on subscription to prevent concurrent settlement collisions
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sub:${input.memberSubscriptionId}`}))`

  const subscription = await tx.memberSubscription.findFirst({
    where: {
      id: input.memberSubscriptionId,
      organizationId: input.organizationId,
    },
  })

  if (!subscription) {
    throw new SubscriptionNotFoundError(input.memberSubscriptionId)
  }

  if (subscription.billingExecutionMode !== 'MANUAL') throw new MemberSubscriptionDomainError('Provider settlement requires its verified provider authority', 'PROVIDER_SETTLEMENT_REQUIRED', 409)
  const invoice = await verifyManualPlanInvoice(tx, input.organizationId, input.invoiceId, subscription.id)
  if (invoice.customerProfileId !== subscription.customerProfileId) throw new MemberSubscriptionDomainError('Invoice belongs to another customer', 'PERIOD_RECONCILIATION_REQUIRED', 409)
  if (input.paymentId && !invoice.payments.some(payment => payment.id === input.paymentId && payment.status === 'COMPLETED')) throw new MemberSubscriptionDomainError('Payment does not belong to this invoice', 'PAYMENT_NOT_FOUND', 404)
  const settledAtDate = input.settledAt ?? invoice.paidAt ?? new Date()
  if (!Number.isFinite(settledAtDate.getTime()) || (input.settledAt && invoice.paidAt && input.settledAt.getTime() !== invoice.paidAt.getTime())) throw new MemberSubscriptionDomainError('Settlement time must match the verified invoice', 'INVALID_SETTLEMENT_TIME', 409)
  const updatedInvoice = invoice
  const period = await tx.memberSubscriptionPeriod.findFirst({ where: { invoiceId: invoice.id, organizationId: input.organizationId, memberSubscriptionId: subscription.id } })
  if (!period || period.status.startsWith('CANCEL') || period.status === 'REFUNDED') throw new MemberSubscriptionDomainError('A valid billing period is required', 'PERIOD_RECONCILIATION_REQUIRED', 409)

  let entitlement = await tx.entitlement.findFirst({
    where: {
      memberSubscriptionId: subscription.id,
      organizationId: input.organizationId,
    },
  })

  if (!entitlement) entitlement = await tx.entitlement.create({ data: {
    organizationId: input.organizationId, customerId: subscription.customerProfileId, offeringId: subscription.offeringId,
    memberSubscriptionId: subscription.id, invoiceId: invoice.id, status: 'PENDING',
    initialCredits: subscription.entitlementType === 'CREDIT_BASED' ? subscription.creditsPerPeriod : null,
    remainingCredits: 0, validFrom: subscription.currentPeriodStart, validUntil: subscription.currentPeriodEnd,
  } })
  if (isManualPlanSnapshot(period.commercialSnapshot)) {
    const result = await activateManualPlanPeriod(tx, input.organizationId, period, settledAtDate)
    const latestEntitlement = await tx.entitlement.findFirstOrThrow({ where: { memberSubscriptionId: subscription.id, organizationId: input.organizationId } })
    return { subscription: result.subscription, invoice: updatedInvoice, entitlement: latestEntitlement }
  }
  if (period.activatedAt && period.status === 'ACTIVE' && subscription.status === 'ACTIVE' && entitlement.status === 'ACTIVE') return { subscription, invoice: updatedInvoice, entitlement }
  if (period.status === 'SETTLED' && period.settledAt && period.periodStart > settledAtDate) return { subscription, invoice: updatedInvoice, entitlement }

  let updatedSubscription = subscription
  let updatedEntitlement = entitlement

  if (period) {
    // Critical: Separate financial settlement from commercial period activation! (R4B-1 Closing)
    const isFuturePeriod = period.periodStart > settledAtDate

    if (isFuturePeriod) {
      // Future period paid early before periodStart!
      // 1. Mark period SETTLED
      // 2. Record settledAt, keep activatedAt = null
      // 3. Do NOT advance subscription bounds
      // 4. Do NOT grant next-period credits prematurely
      await tx.memberSubscriptionPeriod.update({
        where: { id: period.id },
        data: {
          status: 'SETTLED',
          settledAt: settledAtDate,
        },
      })

      // Emit transactional outbox event
      await emitOutboxEvent(tx, {
        organizationId: input.organizationId,
        aggregateType: 'MEMBER_SUBSCRIPTION_PERIOD',
        aggregateId: period.id,
        eventType: 'member_subscription.period_settled',
        payload: {
          subscriptionId: subscription.id,
          periodId: period.id,
          invoiceId: invoice.id,
          periodStart: period.periodStart.toISOString(),
          periodEnd: period.periodEnd.toISOString(),
          settledAt: settledAtDate.toISOString(),
          isFuture: true,
        },
        idempotencyKey: `evt:sub_period_settled:${period.id}`,
      })

      return {
        subscription: updatedSubscription,
        invoice: updatedInvoice,
        entitlement: updatedEntitlement!,
      }
    }

    // Current period or late payment! Period is already effective!
    await tx.memberSubscriptionPeriod.update({
      where: { id: period.id },
      data: {
        status: 'ACTIVE',
        settledAt: settledAtDate,
        activatedAt: settledAtDate,
      },
    })
  }

  // Transition Subscription status to ACTIVE & advance period if newer
  const shouldAdvancePeriod = period && period.periodEnd > subscription.currentPeriodEnd
  const shouldActivate = subscription.status !== 'ACTIVE'

  if (shouldActivate || shouldAdvancePeriod) {
    if (shouldActivate) {
      validateSubscriptionTransition(subscription.status, 'ACTIVE')
    }
    updatedSubscription = await tx.memberSubscription.update({
      where: { id: subscription.id },
      data: {
        status: 'ACTIVE',
        failedPaymentCount: 0,
        ...(shouldAdvancePeriod
          ? {
              currentPeriodStart: period.periodStart,
              currentPeriodEnd: period.periodEnd,
            }
          : {}),
        version: { increment: 1 },
      },
    })
  }

  // Grant the contract snapshot once and apply its actual rollover policy.
  updatedEntitlement = await grantSubscriptionPeriodEntitlement(tx, subscription,
    period?.periodStart ?? subscription.currentPeriodStart,
    period?.periodEnd ?? subscription.currentPeriodEnd, invoice.id)

  return {
    subscription: updatedSubscription,
    invoice: updatedInvoice,
    entitlement: updatedEntitlement!,
  }
}
