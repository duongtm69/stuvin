import { Prisma, type MemberSubscriptionPeriod } from '@stuvin/db'
import { z } from 'zod'
import { MemberSubscriptionDomainError } from './member-subscription.types.ts'
import { grantSubscriptionPeriodEntitlement } from './member-period-entitlement.ts'
import { readMemberInvoiceCashBalance } from '../member-invoice-cash.ts'

export const manualPlanSnapshotSchema = z.object({
  kind: z.literal('MANUAL_PLAN_CHANGE_V1'),
  changeId: z.string().min(1), organizationId: z.string().min(1), subscriptionId: z.string().min(1),
  offeringId: z.string().min(1), priceId: z.string().min(1), offeringName: z.string().min(1),
  amount: z.string().regex(/^\d+(\.\d+)?$/), currency: z.string().regex(/^[A-Z]{3}$/),
  intervalUnit: z.enum(['DAY', 'WEEK', 'MONTH', 'YEAR']), intervalCount: z.number().int().positive(),
  entitlementType: z.enum(['CREDIT_BASED', 'UNLIMITED', 'TIME_ACCESS']),
  creditsPerPeriod: z.number().int().positive().nullable(), rolloverPolicy: z.enum(['EXPIRE', 'ROLLOVER_ALL']),
  effectiveAt: z.string().datetime(),
}).strict().refine(value => value.entitlementType !== 'CREDIT_BASED' || value.creditsPerPeriod !== null)

const fail = (message: string, code = 'PLAN_CHANGE_RECONCILIATION_REQUIRED'): never => {
  throw new MemberSubscriptionDomainError(message, code, 409)
}
export const isManualPlanSnapshot = (value: unknown) => Boolean(value && typeof value === 'object' && 'kind' in value && value.kind === 'MANUAL_PLAN_CHANGE_V1')

/** Financial facts must exist in this same transaction, independently of an invoice's label. */
export async function verifyPaidInvoiceBalance(tx: Prisma.TransactionClient, organizationId: string, invoiceId: string, amount?: string, currency?: string) {
  const invoice = await tx.invoice.findFirst({
    where: { id: invoiceId, organizationId },
    include: { payments: { include: { refunds: { where: { status: 'SUCCEEDED' }, include: { returns: true } } } } },
  })
  if (!invoice || invoice.amount.isNegative() || invoice.status !== 'PAID' || (amount !== undefined && !invoice.amount.equals(amount)) || (currency !== undefined && invoice.currency !== currency)) return fail('A matching paid invoice is required')
  const cash = await readMemberInvoiceCashBalance(tx, { organizationId, invoiceId })
  if (cash.requiresReview) return fail('The invoice payment records require reconciliation')
  if (cash.net.lt(invoice.amount) || cash.net.isNegative()) return fail('The invoice does not have sufficient verified payment')
  return invoice
}

export async function verifyManualPlanInvoice(tx: Prisma.TransactionClient, organizationId: string, invoiceId: string, subscriptionId: string, amount?: string, currency?: string) {
  const invoice = await verifyPaidInvoiceBalance(tx, organizationId, invoiceId, amount, currency)
  if (invoice.sourceType !== 'MEMBER_SUBSCRIPTION' || invoice.sourceId !== subscriptionId) return fail('The invoice belongs to another subscription')
  return invoice
}

/** Called inside the payment/worker transaction. Current paid access remains unchanged before the boundary. */
export async function activateManualPlanPeriod(tx: Prisma.TransactionClient, organizationId: string, period: MemberSubscriptionPeriod, asOf: Date) {
  const parsed = manualPlanSnapshotSchema.safeParse(period.commercialSnapshot)
  if (!parsed.success) return fail('The manual plan snapshot is invalid')
  const snapshot = parsed.data
  if (snapshot.organizationId !== organizationId || snapshot.subscriptionId !== period.memberSubscriptionId || !period.invoiceId || period.periodStart.toISOString() !== snapshot.effectiveAt) return fail('The period does not match the confirmed change')
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sub:${period.memberSubscriptionId}`}))`
  const change = await tx.memberPlanChange.findFirst({ where: { id: snapshot.changeId, organizationId, memberSubscriptionId: period.memberSubscriptionId } })
  if (!change || change.invoiceId !== period.invoiceId || JSON.stringify(change.snapshot) !== JSON.stringify(period.commercialSnapshot)) return fail('The confirmed change differs from the period snapshot')
  const subscription = await tx.memberSubscription.findFirst({ where: { id: period.memberSubscriptionId, organizationId } })
  if (!subscription) return fail('The original subscription is missing')
  if (change.status === 'APPLIED' && period.activatedAt) return { outcome: 'ALREADY_ACTIVATED' as const, period, subscription }
  if (change.status !== 'SCHEDULED' || !['ACTIVE', 'PAST_DUE', 'CANCELING'].includes(subscription.status) || period.periodEnd <= asOf || period.status === 'REFUNDED' || period.status.startsWith('CANCEL')) return fail('This change is no longer eligible for activation')
  const invoice = await verifyManualPlanInvoice(tx, organizationId, period.invoiceId, subscription.id, snapshot.amount, snapshot.currency)
  if (invoice.customerProfileId !== subscription.customerProfileId) return fail('The invoice belongs to another customer')
  await tx.memberSubscriptionPeriod.update({ where: { id: period.id }, data: { status: 'SETTLED', settledAt: period.settledAt ?? invoice.paidAt ?? asOf } })
  if (period.periodStart > asOf) return { outcome: 'NOT_YET_DUE' as const, period, subscription }
  if (subscription.pendingOfferingId !== snapshot.offeringId || subscription.pendingPriceId !== snapshot.priceId || subscription.pendingEffectiveAt?.toISOString() !== snapshot.effectiveAt) return fail('The pending plan no longer matches its confirmed request')
  const updated = await tx.memberSubscription.update({ where: { id: subscription.id }, data: {
    offeringId: snapshot.offeringId, canonicalPriceId: snapshot.priceId,
    intervalUnit: snapshot.intervalUnit, intervalCount: snapshot.intervalCount,
    entitlementType: snapshot.entitlementType, creditsPerPeriod: snapshot.creditsPerPeriod, rolloverPolicy: snapshot.rolloverPolicy,
    pendingOfferingId: null, pendingPriceId: null, pendingEffectiveAt: null,
    currentPeriodStart: period.periodStart, currentPeriodEnd: period.periodEnd, nextBillingAt: period.periodEnd,
    status: subscription.cancelAtPeriodEnd ? 'CANCELING' : 'ACTIVE', failedPaymentCount: 0, version: { increment: 1 },
  } })
  const entitlement = await grantSubscriptionPeriodEntitlement(tx, updated, period.periodStart, period.periodEnd, invoice.id)
  await tx.entitlement.update({ where: { id: entitlement.id }, data: { scheduledOfferingId: null } })
  const updatedPeriod = await tx.memberSubscriptionPeriod.update({ where: { id: period.id }, data: { status: 'ACTIVE', activatedAt: asOf } })
  await tx.memberPlanChange.update({ where: { id: change.id }, data: { status: 'APPLIED', appliedAt: asOf } })
  await tx.auditLogBusiness.create({ data: { organizationId, entity: 'MemberPlanChange', entityId: change.id, action: 'member_plan_change_applied', actorId: 'system:member-billing', metadata: { invoiceId: invoice.id, periodId: period.id } } })
  await tx.outboxEvent.upsert({ where: { idempotencyKey: `member-plan-applied:${change.id}` }, create: {
    organizationId, eventType: 'billing.member_plan_change_applied', aggregateType: 'MEMBER_SUBSCRIPTION', aggregateId: subscription.id,
    idempotencyKey: `member-plan-applied:${change.id}`, payload: { changeId: change.id, invoiceId: invoice.id, entitlementId: entitlement.id },
  }, update: {} })
  return { outcome: 'ACTIVATED' as const, period: updatedPeriod, subscription: updated, entitlement }
}
