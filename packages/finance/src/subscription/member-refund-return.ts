import { createHash } from 'node:crypto'
import type Stripe from 'stripe'
import { Prisma, prisma, withTenantContext, lockMemberInvoicePayments, type MemberProviderWebhookEvent } from '@stuvin/db'
import { fromGatewayMinorUnits, getCurrencyDecimals } from '../money.ts'
import { MemberSubscriptionDomainError } from './member-subscription.types.ts'

const fail = (message: string, code = 'REFUND_RETURN_PROOF_INVALID'): never => {
  throw new MemberSubscriptionDomainError(message, code, 409)
}
const reference = (value: unknown): string | null => typeof value === 'string' ? value
  : value && typeof value === 'object' && 'id' in value && typeof value.id === 'string' ? value.id : null
const object = (value: Prisma.JsonValue | null) => value && typeof value === 'object' && !Array.isArray(value) ? value : null
const validMinor = (value: number) => Number.isSafeInteger(value)

function balanceProof(balance: Stripe.BalanceTransaction, input: {
  id: string; refund: Stripe.Refund; direction: 'DEBIT' | 'RETURN'
}) {
  const { refund, direction } = input
  const allowedTypes = direction === 'DEBIT' ? ['refund', 'payment_refund'] : ['refund_failure', 'payment_refund']
  if (balance.id !== input.id || balance.object !== 'balance_transaction' || !allowedTypes.includes(balance.type)
    || ![refund.id, reference(refund.charge)].includes(reference(balance.source))
    || !/^[a-z]{3}$/.test(balance.currency) || !validMinor(balance.amount) || !validMinor(balance.fee)
    || !validMinor(balance.net) || balance.fee < 0 || balance.net !== balance.amount - balance.fee
    || (direction === 'DEBIT' ? balance.amount >= 0 : balance.amount <= 0)
    || !Number.isSafeInteger(balance.created) || balance.created <= 0) return fail('The refund balance transaction does not prove the expected movement')
  const amount = fromGatewayMinorUnits(Math.abs(balance.amount), balance.currency)
  const original = fromGatewayMinorUnits(refund.amount, refund.currency)
  if (balance.currency === refund.currency) {
    if (!amount.eq(original)) return fail('The balance amount differs from the refund')
  } else {
    const rate = balance.exchange_rate
    if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0
      || !original.mul(String(rate)).toDecimalPlaces(getCurrencyDecimals(balance.currency)).eq(amount)) {
      return fail('The converted balance movement requires exchange-rate reconciliation')
    }
  }
  return { id: balance.id, type: balance.type, source: reference(balance.source), amountMinor: String(balance.amount),
    currency: balance.currency, feeMinor: String(balance.fee), netMinor: String(balance.net), created: balance.created,
    exchangeRate: balance.exchange_rate === null ? null : String(balance.exchange_rate) }
}

/** Called only after a stored event is retrieved and verified in the studio's connected account. */
export async function recordStripeRefundReturn(input: {
  organizationId: string; event: MemberProviderWebhookEvent; refund: Stripe.Refund; stripe: Stripe; tenant?: typeof prisma
}) {
  const { organizationId, event, refund, stripe } = input, tenant = input.tenant ?? prisma
  if (event.organizationId !== organizationId || event.providerObjectId !== refund.id || refund.object !== 'refund'
    || refund.status !== 'failed' || !validMinor(refund.amount) || refund.amount <= 0 || !/^[a-z]{3}$/.test(refund.currency)
    || reference(refund.payment_intent) !== event.paymentIntentId || !reference(refund.charge)) {
    return fail('The failed refund does not match its stored event')
  }
  const options: Stripe.RequestOptions = { stripeAccount: event.providerAccountId, timeout: 6000, maxNetworkRetries: 0 }
  const intent = await stripe.paymentIntents.retrieve(event.paymentIntentId!, options)
  const charge = await stripe.charges.retrieve(reference(refund.charge)!, options)
  if (intent.id !== event.paymentIntentId || intent.object !== 'payment_intent' || intent.livemode !== event.livemode
    || intent.status !== 'succeeded' || intent.currency !== refund.currency || !validMinor(intent.amount_received)
    || intent.amount_received < refund.amount || reference(intent.latest_charge) !== charge.id
    || charge.id !== reference(refund.charge) || charge.object !== 'charge' || charge.livemode !== event.livemode
    || reference(charge.payment_intent) !== intent.id || !charge.paid || charge.currency !== refund.currency) {
    return fail('The refund charge, account mode and payment intent do not agree')
  }
  const originalId = reference(refund.balance_transaction), returnedId = reference(refund.failure_balance_transaction)
  // A failed refund which never had a recorded success can release a reservation,
  // but an existing successful fact requires independent proof of returned funds.
  let evidence: Prisma.InputJsonObject | null = null
  let returnedBalance: Stripe.BalanceTransaction | null = null
  if (originalId && returnedId && originalId !== returnedId) {
    const original = await stripe.balanceTransactions.retrieve(originalId, options)
    const returned = await stripe.balanceTransactions.retrieve(returnedId, options)
    const debit = balanceProof(original, { id: originalId, refund, direction: 'DEBIT' })
    const credit = balanceProof(returned, { id: returnedId, refund, direction: 'RETURN' })
    if (credit.created < debit.created) return fail('The returned movement predates its original debit')
    evidence = { kind: 'STRIPE_REFUND_RETURN_V1', paymentIntentId: intent.id, chargeId: charge.id,
      providerAccountId: event.providerAccountId, livemode: event.livemode, providerRefundId: refund.id,
      refundStatus: 'failed', amountMinor: String(refund.amount), currency: refund.currency,
      originalBalanceTransactionId: originalId, returnBalanceTransactionId: returnedId, debit, credit }
    returnedBalance = returned
  }
  const amount = fromGatewayMinorUnits(refund.amount, refund.currency), currency = refund.currency.toUpperCase()
  const proofHash = evidence ? createHash('sha256').update(JSON.stringify(evidence)).digest('hex') : null
  return withTenantContext(organizationId, async tx => {
    const initial = await tx.payment.findFirst({ where: { organizationId, provider: 'STRIPE',
      externalTransactionId: `${event.providerAccountId}:${intent.id}` }, select: { invoiceId: true } })
    if (!initial?.invoiceId || !await lockMemberInvoicePayments(tx, organizationId, initial.invoiceId)) {
      return fail('The original capture requires reconciliation', 'PROVIDER_PAYMENT_REQUIRED')
    }
    const payment = await tx.payment.findFirst({ where: { organizationId, provider: 'STRIPE', invoiceId: initial.invoiceId,
      externalTransactionId: `${event.providerAccountId}:${intent.id}` }, include: { invoice: true } })
    const metadata = payment ? object(payment.metadata) : null
    if (!payment?.invoice || payment.invoice.organizationId !== organizationId || payment.amount.lte(0)
      || payment.invoice.currency !== currency || !payment.amount.eq(fromGatewayMinorUnits(intent.amount_received, intent.currency))
      || metadata?.stripeAccountId !== event.providerAccountId || metadata.providerPaymentIntentId !== intent.id) {
      return fail('The capture does not match the verified provider payment')
    }
    const originals = await tx.refund.findMany({ where: { organizationId, paymentId: payment.id, provider: 'STRIPE',
      providerRefundId: refund.id, metadata: { path: ['stripeAccountId'], equals: event.providerAccountId } } })
    if (originals.length > 1) return fail('Duplicate original refunds require reconciliation')
    const original = originals[0]
    if (original && (!original.amount.eq(amount) || original.currency !== currency)) return fail('The stored refund differs from the verified provider refund')
    if (!original || (original.status !== 'SUCCEEDED' && original.recognizedAt === null)) {
      if (original && !['REQUESTED', 'PROCESSING', 'FAILED'].includes(original.status)) return fail('The original refund state requires reconciliation')
      if (!original) await tx.refund.create({ data: { organizationId, paymentId: payment.id, provider: 'STRIPE', providerRefundId: refund.id,
        amount, currency, status: 'FAILED', idempotencyKey: `member-refund-failed:${event.livemode}:${event.providerAccountId}:${refund.id}`,
        metadata: { stripeAccountId: event.providerAccountId } } })
      else if (original.status !== 'FAILED') await tx.refund.update({ where: { id: original.id }, data: { status: 'FAILED' } })
      await tx.auditLogBusiness.create({ data: { organizationId, entity: 'Refund', entityId: original?.id ?? refund.id,
        actorId: 'system:member-webhook-worker', action: 'member_refund_failed_without_recorded_success',
        metadata: { providerEventId: event.providerEventId, providerRefundId: refund.id, amount: amount.toFixed(), currency,
          proofHash, ...(evidence ? { evidence } : {}) } } })
      return { outcome: 'REFUND_FAILED_WITHOUT_RECORDED_SUCCESS' as const }
    }
    if (!original.recognizedAt || !evidence || !returnedBalance || !proofHash || !originalId || !returnedId) {
      return fail('A successful refund needs verified return balance evidence', 'REFUND_RETURN_EVIDENCE_REQUIRED')
    }
    const existing = await tx.refundReturn.findUnique({ where: { refundId: original.id } })
    if (existing) {
      if (existing.organizationId !== organizationId || existing.proofHash !== proofHash || !existing.amount.eq(amount)
        || existing.currency !== currency || existing.providerAccountId !== event.providerAccountId || existing.livemode !== event.livemode
        || existing.providerBalanceTransactionId !== returnedId || existing.providerRefundId !== refund.id) {
        return fail('The replay differs from the recorded return proof', 'REFUND_RETURN_REPLAY_MISMATCH')
      }
      return { outcome: 'REFUND_RETURN_RECORDED' as const, returnId: existing.id, replayed: true }
    }
    const record = await tx.refundReturn.create({ data: { organizationId, refundId: original.id, amount, currency, provider: 'STRIPE',
      providerAccountId: event.providerAccountId, livemode: event.livemode, providerRefundId: refund.id, providerEventId: event.providerEventId,
      providerOriginalBalanceTransactionId: originalId, providerBalanceTransactionId: returnedId,
      balanceAmount: fromGatewayMinorUnits(returnedBalance.amount, returnedBalance.currency), balanceCurrency: returnedBalance.currency.toUpperCase(),
      providerCreatedAt: new Date(returnedBalance.created * 1000), proofHash, evidence } })
    await tx.auditLogBusiness.create({ data: { organizationId, entity: 'RefundReturn', entityId: record.id,
      actorId: 'system:member-webhook-worker', action: 'member_refund_return_recorded', metadata: {
        refundId: original.id, paymentId: payment.id, providerEventId: event.providerEventId, providerRefundId: refund.id,
        providerBalanceTransactionId: returnedId, amount: amount.toFixed(), currency, proofHash,
      } } })
    return { outcome: 'REFUND_RETURN_RECORDED' as const, returnId: record.id, replayed: false }
  }, tenant)
}
