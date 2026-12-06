import { createHash } from 'node:crypto'
import type Stripe from 'stripe'
import { Prisma } from '@stuvin/db'
import { fromGatewayMinorUnits } from '../money.ts'
import { MemberSubscriptionDomainError } from './member-subscription.types.ts'

const reject = (code: string): never => {
  throw new MemberSubscriptionDomainError(
    'Provider invoice requires financial reconciliation',
    code,
    409,
  )
}
const paymentCode = (value: string) => {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
  return `STV${Array.from(createHash('sha256').update(value).digest().subarray(0, 10), (byte) => alphabet[byte % alphabet.length]).join('')}`
}

/** Cash is only a confirmed PaymentIntent. Signed invoice totals and balance movements remain separate. */
export async function recordProviderInvoice(
  tx: Prisma.TransactionClient,
  input: {
    stripe: Stripe
    options: Stripe.RequestOptions
    organizationId: string
    account: string
    subscriptionId: string
    customerProfileId: string
    canonicalPriceId: string
    invoiceId: string
    invoice: Stripe.Invoice
    eventId: string
  },
) {
  const { invoice, account, organizationId: org, invoiceId } = input
  const amounts = [
    invoice.total,
    invoice.amount_paid,
    invoice.amount_due,
    invoice.starting_balance,
    invoice.ending_balance,
  ]
  if (
    !invoice.paid ||
    invoice.status !== 'paid' ||
    invoice.paid_out_of_band ||
    invoice.amount_remaining !== 0 ||
    !amounts.every(Number.isSafeInteger) ||
    invoice.amount_paid < 0 ||
    invoice.amount_paid !== invoice.amount_due ||
    invoice.starting_balance + invoice.total - invoice.amount_paid !==
      invoice.ending_balance
  )
    return reject('PROVIDER_INVOICE_RECONCILIATION_REQUIRED')
  const paidAt = new Date((invoice.status_transitions.paid_at ?? NaN) * 1000)
  if (!Number.isFinite(paidAt.getTime()))
    return reject('PROVIDER_RESPONSE_INVALID')
  const money = (minor: number) =>
    fromGatewayMinorUnits(minor, invoice.currency)
  let intent: Stripe.PaymentIntent | null = null
  if (invoice.amount_paid > 0) {
    const intentId =
      typeof invoice.payment_intent === 'string'
        ? invoice.payment_intent
        : invoice.payment_intent?.id
    if (!intentId) return reject('PROVIDER_PAYMENT_REQUIRED')
    intent = await input.stripe.paymentIntents.retrieve(intentId, input.options)
    if (
      intent.status !== 'succeeded' ||
      intent.amount_received !== invoice.amount_paid ||
      intent.currency !== invoice.currency ||
      intent.customer !== invoice.customer
    )
      return reject('PROVIDER_PAYMENT_REQUIRED')
    const chargeId =
      typeof intent.latest_charge === 'string'
        ? intent.latest_charge
        : intent.latest_charge?.id
    if (!chargeId) return reject('PROVIDER_PAYMENT_REQUIRED')
    const charge = await input.stripe.charges.retrieve(chargeId, input.options)
    if (
      !charge.paid ||
      !charge.captured ||
      charge.amount_refunded > 0 ||
      charge.payment_intent !== intent.id ||
      charge.customer !== invoice.customer
    )
      return reject('PROVIDER_PAYMENT_RECONCILIATION_REQUIRED')
  }
  const existing = await tx.invoice.findUnique({ where: { id: invoiceId } })
  if (
    existing &&
    (existing.organizationId !== org ||
      existing.sourceId !== input.subscriptionId ||
      !existing.amount.equals(money(invoice.total)) ||
      existing.currency !== invoice.currency.toUpperCase() ||
      existing.status !== 'PAID')
  )
    return reject('PROVIDER_INVOICE_RECONCILIATION_REQUIRED')
  if (!existing)
    await tx.invoice.create({
      data: {
        id: invoiceId,
        organizationId: org,
        customerProfileId: input.customerProfileId,
        sourceType: 'MEMBER_SUBSCRIPTION',
        sourceId: input.subscriptionId,
        sourceKey: `stripe:${account}:${invoice.id}`,
        amount: money(invoice.total),
        currency: invoice.currency.toUpperCase(),
        description: 'Provider subscription invoice',
        pricingSourceType: 'OFFERING_PRICE',
        pricingSourceId: input.canonicalPriceId,
        status: 'PAID',
        paidAt,
        paymentCode: paymentCode(invoiceId),
      },
    })
  const facts = {
    organizationId: org,
    invoiceId,
    providerAccountId: account,
    externalInvoiceId: invoice.id,
    currency: invoice.currency.toUpperCase(),
    totalAmount: money(invoice.total),
    cashPaid: money(invoice.amount_paid),
    balanceBefore: money(invoice.starting_balance),
    balanceAfter: money(invoice.ending_balance!),
    settledAt: paidAt,
  }
  const recorded = await tx.memberProviderInvoiceSettlement.findUnique({
    where: { invoiceId },
  })
  if (
    recorded &&
    (recorded.organizationId !== org ||
      recorded.providerAccountId !== account ||
      recorded.externalInvoiceId !== invoice.id ||
      !recorded.totalAmount.equals(facts.totalAmount) ||
      !recorded.cashPaid.equals(facts.cashPaid) ||
      !recorded.balanceBefore.equals(facts.balanceBefore) ||
      !recorded.balanceAfter.equals(facts.balanceAfter))
  )
    return reject('PROVIDER_SETTLEMENT_FACTS_CHANGED')
  if (!recorded)
    await tx.memberProviderInvoiceSettlement.create({
      data: {
        ...facts,
        pricingSnapshot: {
          subtotalMinor: invoice.subtotal,
          totalMinor: invoice.total,
          lines: invoice.lines.data.map((line) => ({
            id: line.id,
            priceId: line.price?.id ?? null,
            amountMinor: line.amount,
            proration: line.proration,
            quantity: line.quantity,
            periodStart: line.period.start,
            periodEnd: line.period.end,
            discounts:
              line.discount_amounts?.map((entry) => ({
                amountMinor: entry.amount,
              })) ?? [],
            taxes: line.tax_amounts.map((entry) => ({
              amountMinor: entry.amount,
              inclusive: entry.inclusive,
            })),
          })),
          discounts:
            invoice.total_discount_amounts?.map((entry) => ({
              amountMinor: entry.amount,
            })) ?? [],
          taxes:
            invoice.total_tax_amounts?.map((entry) => ({
              amountMinor: entry.amount,
              inclusive: entry.inclusive,
            })) ?? [],
        },
      },
    })
  if (intent) {
    const key = {
      provider_externalTransactionId: {
        provider: 'STRIPE' as const,
        externalTransactionId: `${account}:${intent.id}`,
      },
    }
    const existingPayment = await tx.payment.findUnique({ where: key })
    if (
      existingPayment &&
      (existingPayment.organizationId !== org ||
        existingPayment.invoiceId !== invoiceId ||
        !existingPayment.amount.equals(money(invoice.amount_paid)))
    )
      return reject('PROVIDER_PAYMENT_REQUIRED')
    const payment =
      existingPayment ??
      (await tx.payment.create({
        data: {
          organizationId: org,
          invoiceId,
          provider: 'STRIPE',
          externalTransactionId:
            key.provider_externalTransactionId.externalTransactionId,
          amount: money(invoice.amount_paid),
          receivedAt: paidAt,
          metadata: {
            stripeAccountId: account,
            providerInvoiceId: invoice.id,
            providerPaymentIntentId: intent.id,
            providerEventId: input.eventId,
            currency: invoice.currency.toUpperCase(),
          },
        },
      }))
    const allocated = Math.min(invoice.amount_paid, Math.max(invoice.total, 0))
    if (allocated > 0)
      await tx.paymentAllocation.upsert({
        where: { idempotencyKey: `stripe:allocation:${account}:${intent.id}` },
        create: {
          organizationId: org,
          invoiceId,
          paymentId: payment.id,
          amount: money(allocated),
          idempotencyKey: `stripe:allocation:${account}:${intent.id}`,
        },
        update: {},
      })
  } else if (
    await tx.payment.count({
      where: { organizationId: org, invoiceId, amount: { gt: 0 } },
    })
  )
    return reject('PROVIDER_PAYMENT_REQUIRED')
  return { paidAt }
}
