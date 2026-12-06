/**
 * packages/finance/src/stripe/stripe-event-sanitizer.ts
 *
 * Stripe Event Payload Data Minimization & Sanitization.
 * 
 * Safe Production Policy:
 * 1. Strictly strips customer PII (email, name, phone, address, tax IDs, shipping).
 * 2. Strictly strips payment method sensitive details (card fingerprint, checks, banking details).
 * 3. Retains minimal operational, audit, correlation, and reconciliation envelope:
 *    - providerEventId (evt_...)
 *    - eventType
 *    - apiVersion
 *    - livemode
 *    - created
 *    - providerObjectType
 *    - providerObjectId
 *    - organizationId
 *    - subscriptionId
 *    - invoiceId
 *    - paymentIntentId
 *    - financial fields: amount, amount_paid, amount_due, currency, status, period dates
 * 4. Preserves Stripe.Event structural compatibility so workers can process without schema shifts.
 */

import type Stripe from 'stripe'

export interface SanitizedStripeEventEnvelope {
  id: string
  type: string
  apiVersion?: string | null
  created: number
  livemode: boolean
  providerEventId: string
  eventType: string
  providerObjectType: string
  providerObjectId: string | null
  organizationId: string | null
  subscriptionId: string | null
  invoiceId: string | null
  paymentIntentId: string | null
  currency: string | null
  amount: number | null
  status: string | null
  correlationId: string | null
  idempotencyKey: string | null
  data: {
    object: Record<string, unknown>
  }
}

export function sanitizeStripeEventPayload(event: Stripe.Event): SanitizedStripeEventEnvelope {
  const stripeObject = (event.data?.object || {}) as unknown as Record<string, unknown>
  const metadata = (typeof stripeObject.metadata === 'object' && stripeObject.metadata !== null
    ? stripeObject.metadata
    : {}) as Record<string, string>

  const providerObjectId = typeof stripeObject.id === 'string' ? stripeObject.id : null
  const providerObjectType = typeof stripeObject.object === 'string' ? stripeObject.object : (event.type?.split('.')[0] || 'unknown')

  const organizationId = metadata.organizationId || null
  const invoiceId = metadata.invoiceId || (providerObjectId?.startsWith('in_') ? providerObjectId : null)
  const subscriptionId = (typeof stripeObject.subscription === 'string' ? stripeObject.subscription : null) ||
    metadata.subscriptionId ||
    (providerObjectId?.startsWith('sub_') ? providerObjectId : null)

  const paymentIntentId = (
    typeof stripeObject.payment_intent === 'string'
      ? stripeObject.payment_intent
      : (stripeObject.payment_intent as { id?: string })?.id
  ) || (providerObjectId?.startsWith('pi_') ? providerObjectId : null)

  const currency = typeof stripeObject.currency === 'string' ? stripeObject.currency.toUpperCase() : null
  const amount = Number(stripeObject.amount_paid ?? stripeObject.amount_due ?? stripeObject.amount ?? stripeObject.total ?? 0)
  const status = typeof stripeObject.status === 'string' ? stripeObject.status : null

  // Minimal operational data object - STRIPPED OF ALL PII & SENSITIVE PAYMENT DETAILS
  const sanitizedObject: Record<string, unknown> = {
    id: providerObjectId,
    object: providerObjectType,
    status,
    currency: stripeObject.currency,
    amount: stripeObject.amount,
    amount_paid: stripeObject.amount_paid,
    amount_due: stripeObject.amount_due,
    total: stripeObject.total,
    subtotal: stripeObject.subtotal,
    metadata: stripeObject.metadata,
    payment_intent: stripeObject.payment_intent,
    subscription: stripeObject.subscription,
    customer: typeof stripeObject.customer === 'string' ? stripeObject.customer : (stripeObject.customer as { id?: string })?.id || null,
    period_start: stripeObject.period_start,
    period_end: stripeObject.period_end,
    current_period_start: stripeObject.current_period_start,
    current_period_end: stripeObject.current_period_end,
    status_transitions: stripeObject.status_transitions,
    cancel_at_period_end: stripeObject.cancel_at_period_end,
    canceled_at: stripeObject.canceled_at,
  }

  return {
    id: event.id,
    type: event.type,
    apiVersion: event.api_version,
    created: event.created,
    livemode: Boolean(event.livemode),
    providerEventId: event.id,
    eventType: event.type,
    providerObjectType,
    providerObjectId,
    organizationId,
    subscriptionId,
    invoiceId,
    paymentIntentId,
    currency,
    amount,
    status,
    correlationId: event.request?.id || null,
    idempotencyKey: event.request?.idempotency_key || null,
    data: {
      object: sanitizedObject,
    },
  }
}
