import { z } from 'zod'
import type { Entitlement, Invoice, OnlineCheckoutSession, Prisma } from '@stuvin/db'

/** A single purchase, with rights captured before collection rather than inferred at settlement. */
export const packagePurchaseSchema = z.object({
  kind: z.literal('STUVIN_CREDIT_PACK_PURCHASE_V1'),
  organizationId: z.string().min(1), customerProfileId: z.string().min(1),
  offeringId: z.string().min(1), priceId: z.string().min(1),
  amount: z.string().regex(/^\d+\.\d{4}$/), currency: z.string().regex(/^[A-Z]{3}$/),
  credits: z.number().int().positive().max(2147483647),
  intervalUnit: z.enum(['DAY', 'WEEK', 'MONTH', 'YEAR']).nullable(),
  intervalCount: z.number().int().positive().max(10000).nullable(),
}).strict().refine(value => (value.intervalUnit === null) === (value.intervalCount === null))

export function readPackageCheckoutContract(invoice: Invoice, session: OnlineCheckoutSession, entitlement: Entitlement) {
  const snapshot = session.itemSnapshot
  const parsed = packagePurchaseSchema.safeParse(snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot) ? snapshot.purchase : null)
  if (!parsed.success) return null
  const purchase = parsed.data
  if (session.sessionType !== 'MEMBERSHIP_OR_PACK' || session.status !== 'PENDING' || session.holdExpiresAt
    || session.organizationId !== invoice.organizationId || entitlement.organizationId !== invoice.organizationId
    || purchase.organizationId !== invoice.organizationId || session.invoiceId !== invoice.id || entitlement.invoiceId !== invoice.id
    || session.entitlementId !== entitlement.id || entitlement.status !== 'PENDING' || entitlement.deletedAt || entitlement.memberSubscriptionId
    || invoice.sourceType !== 'PACKAGE' || invoice.pricingSourceType !== 'OFFERING_PRICE'
    || purchase.offeringId !== invoice.sourceId || session.offeringId !== purchase.offeringId || entitlement.offeringId !== purchase.offeringId
    || purchase.priceId !== invoice.pricingSourceId || session.offeringPriceId !== purchase.priceId
    || purchase.customerProfileId !== invoice.customerProfileId || session.customerProfileId !== invoice.customerProfileId || entitlement.customerId !== invoice.customerProfileId
    || !invoice.amount.eq(purchase.amount) || !session.totalAmount.eq(invoice.amount) || purchase.currency !== invoice.currency || session.currency !== invoice.currency
    || entitlement.initialCredits !== purchase.credits || entitlement.remainingCredits !== 0 || entitlement.validFrom || entitlement.validUntil) return null
  return purchase
}

export async function readVerifiedPackageCheckoutContract(tx: Prisma.TransactionClient, invoice: Invoice, session: OnlineCheckoutSession, entitlement: Entitlement) {
  const purchase = readPackageCheckoutContract(invoice, session, entitlement)
  if (!purchase) return null
  const event = await tx.outboxEvent.findFirst({ where: { organizationId: invoice.organizationId, eventType: 'portal.package_purchase_created',
    aggregateType: 'CHECKOUT_SESSION', aggregateId: session.id, idempotencyKey: `package-purchase:${session.id}` } })
  const payload = event?.payload
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.invoiceId !== invoice.id || payload.entitlementId !== entitlement.id) return null
  const captured = packagePurchaseSchema.safeParse(payload.purchase)
  return captured.success && JSON.stringify(captured.data) === JSON.stringify(purchase) ? purchase : null
}
