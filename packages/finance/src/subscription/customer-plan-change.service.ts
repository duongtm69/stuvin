import { createHash, randomUUID } from 'node:crypto'
import { Prisma, prisma, withTenantContext, type MemberSubscription } from '@stuvin/db'
import { MemberSubscriptionDomainError } from './member-subscription.types.ts'
import { calculatePeriodBounds } from './billing-interval.ts'
import { manualPlanSnapshotSchema, verifyManualPlanInvoice } from './manual-plan-snapshot.ts'

const quoteHash = (terms: object) => createHash('sha256').update(JSON.stringify(terms)).digest('hex')
const fail = (message: string, code: string, status = 409): never => { throw new MemberSubscriptionDomainError(message, code, status) }
const visibleStatus = (status: string, subscriptionStatus: string, invoiceStatus?: string) => status === 'SCHEDULED'
  && (['CANCELED', 'EXPIRED'].includes(subscriptionStatus) || ['CANCELLED', 'REFUNDED'].includes(invoiceStatus ?? '')) ? 'CANCELED' : status
export interface CustomerPlanChangeInput {
  organizationId: string; userId: string; entitlementId: string; targetOfferingId: string
  targetPriceId: string; businessOperationId: string; acknowledgedAmount: string; currency: string
  effectiveWhen: 'PERIOD_END' | 'IMMEDIATE'; quoteHash: string
}

export class CustomerPlanChangeService {
  constructor(private readonly db = prisma) {}

  private async owner(tx: Prisma.TransactionClient, organizationId: string, userId: string, entitlementId: string) {
    const entitlement = await tx.entitlement.findFirst({ where: { id: entitlementId, organizationId, deletedAt: null }, include: { customer: true } })
    if (!entitlement || entitlement.customer.deletedAt) return fail('Membership not found', 'ENTITLEMENT_NOT_FOUND', 404)
    const now = new Date()
    const guardian = entitlement.customer.userId === userId ? true : await tx.customerRelationship.findFirst({ where: {
      organizationId, relatedCustomerId: entitlement.customerId, status: 'ACTIVE', deletedAt: null,
      relationshipType: { in: ['PARENT', 'GUARDIAN'] }, effectiveDate: { lte: now },
      OR: [{ endDate: null }, { endDate: { gt: now } }],
      customer: { organizationId, userId, deletedAt: null }, relatedCustomer: { organizationId, deletedAt: null },
    } })
    if (!guardian) return fail('You cannot change this membership', 'UNAUTHORIZED_ACCESS', 403)
    return entitlement
  }

  private terms(snapshot: { offeringId: string; priceId: string; offeringName: string; amount: string; currency: string; intervalUnit: string; intervalCount: number; entitlementType: string; creditsPerPeriod: number | null; rolloverPolicy: string; effectiveAt: string }) {
    const { offeringId, priceId, offeringName, amount, currency, intervalUnit, intervalCount, entitlementType, creditsPerPeriod, rolloverPolicy, effectiveAt } = snapshot
    return { offeringId, priceId, offeringName, amount, currency, intervalUnit, intervalCount, entitlementType, creditsPerPeriod, rolloverPolicy, effectiveAt }
  }

  private async paidBoundary(tx: Prisma.TransactionClient, subscription: MemberSubscription) {
    const paidPeriods = await tx.memberSubscriptionPeriod.findMany({ where: { organizationId: subscription.organizationId, memberSubscriptionId: subscription.id, status: { in: ['ACTIVE', 'PAID', 'SETTLED'] }, periodEnd: { gt: subscription.currentPeriodStart } }, orderBy: { periodStart: 'asc' } })
    let boundary = subscription.currentPeriodEnd, currentVerified = false
    for (const period of paidPeriods) {
      if (!period.invoiceId) return fail('A paid period has no financial document', 'PLAN_CHANGE_RECONCILIATION_REQUIRED')
      const invoice = await verifyManualPlanInvoice(tx, subscription.organizationId, period.invoiceId, subscription.id)
      if (invoice.customerProfileId !== subscription.customerProfileId) return fail('A paid period belongs to another customer', 'PLAN_CHANGE_RECONCILIATION_REQUIRED')
      if (period.periodStart.getTime() === subscription.currentPeriodStart.getTime() && period.periodEnd.getTime() === subscription.currentPeriodEnd.getTime()) currentVerified = true
      if (period.periodStart >= subscription.currentPeriodEnd) {
        if (period.periodStart > boundary) return fail('Prepaid periods have a gap and need review', 'PLAN_CHANGE_RECONCILIATION_REQUIRED')
        if (period.periodEnd > boundary) boundary = period.periodEnd
      }
    }
    if (!currentVerified) return fail('The current period needs verified settlement', 'CURRENT_PERIOD_UNSETTLED')
    // An unresolved payment or legacy prebill must not be voided by a customer request.
    const unpaid = await tx.invoice.findFirst({ where: { organizationId: subscription.organizationId, sourceType: 'MEMBER_SUBSCRIPTION', sourceId: subscription.id, status: 'PENDING' } })
    if (unpaid) return fail('Resolve the existing renewal invoice before changing plans', 'EXISTING_RENEWAL_REQUIRES_REVIEW')
    return boundary
  }

  async options(input: { organizationId: string; userId: string; entitlementId: string }) {
    return withTenantContext(input.organizationId, async tx => {
      const entitlement = await this.owner(tx, input.organizationId, input.userId, input.entitlementId)
      const subscription = entitlement.memberSubscriptionId ? await tx.memberSubscription.findFirst({ where: { id: entitlement.memberSubscriptionId, organizationId: input.organizationId, customerProfileId: entitlement.customerId } }) : null
      if (!subscription) return fail('A reviewed subscription is required', 'SUBSCRIPTION_MIGRATION_REQUIRED')
      const now = new Date()
      const offerings = await tx.offering.findMany({ where: { organizationId: input.organizationId, type: 'MEMBERSHIP', status: 'ACTIVE', deletedAt: null }, include: { prices: { where: {
        organizationId: input.organizationId, pricingModel: 'FLAT_FEE', status: 'ACTIVE', deletedAt: null, effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
      } } }, orderBy: { name: 'asc' } })
      const pending = await tx.memberPlanChange.findFirst({ where: { organizationId: input.organizationId, memberSubscriptionId: subscription.id }, include: { invoice: { select: { id: true, status: true, amount: true, currency: true, paymentCode: true, dueAt: true } } }, orderBy: { createdAt: 'desc' } })
      let reasonCode: string | null = null
      let effectiveAt: Date | null = null
      if (subscription.billingExecutionMode !== 'MANUAL' || !['MANUAL_INVOICE', 'BANK_TRANSFER'].includes(subscription.collectionMode)) reasonCode = 'PROVIDER_PLAN_CHANGE_REQUIRED'
      else if (subscription.status !== 'ACTIVE' || entitlement.status !== 'ACTIVE' || subscription.cancelAtPeriodEnd || subscription.currentPeriodEnd <= now) reasonCode = 'SUBSCRIPTION_NOT_CHANGEABLE'
      else if (subscription.pendingOfferingId || pending?.status === 'SCHEDULED') reasonCode = 'PLAN_CHANGE_CONFLICT'
      else {
        try { effectiveAt = await this.paidBoundary(tx, subscription) }
        catch (error) {
          if (!(error instanceof MemberSubscriptionDomainError)) throw error
          reasonCode = error.code
        }
      }
      const storedTerms = manualPlanSnapshotSchema.safeParse(pending?.snapshot)
      return {
        canSchedule: !reasonCode, reasonCode, effectiveAt,
        currentPriceId: subscription.canonicalPriceId,
        entitlementId: entitlement.id, billingExecutionMode: subscription.billingExecutionMode,
        currentOfferingId: subscription.offeringId, currentPeriodEnd: subscription.currentPeriodEnd,
        pending: pending ? { id: pending.id, status: visibleStatus(pending.status, subscription.status, pending.invoice?.status), effectiveAt: pending.effectiveAt, invoiceId: pending.invoiceId, targetOfferingId: pending.targetOfferingId, terms: storedTerms.success ? this.terms(storedTerms.data) : null, invoice: pending.invoice ? { ...pending.invoice, amount: pending.invoice.amount.toString() } : null } : null,
        options: offerings.filter(offering => offering.intervalUnit && offering.intervalCount && offering.entitlementType && (offering.entitlementType !== 'CREDIT_BASED' || (offering.creditsPerPeriod ?? 0) > 0))
          .flatMap(offering => offering.prices.map(price => {
            const terms = { offeringId: offering.id, priceId: price.id, offeringName: offering.name, amount: price.amount.toString(), currency: price.currency, intervalUnit: offering.intervalUnit!, intervalCount: offering.intervalCount!, entitlementType: offering.entitlementType!, creditsPerPeriod: offering.entitlementType === 'CREDIT_BASED' ? offering.creditsPerPeriod : null, rolloverPolicy: offering.rolloverPolicy ?? 'EXPIRE', effectiveAt: effectiveAt?.toISOString() ?? null }
            return { ...terms, name: offering.name, quoteHash: effectiveAt ? quoteHash({ entitlementId: entitlement.id, ...terms }) : null }
          })),
      }
    }, this.db)
  }

  async schedule(input: CustomerPlanChangeInput) {
    const request = { entitlementId: input.entitlementId, userId: input.userId, targetOfferingId: input.targetOfferingId, targetPriceId: input.targetPriceId, acknowledgedAmount: new Prisma.Decimal(input.acknowledgedAmount).toString(), currency: input.currency, effectiveWhen: input.effectiveWhen, quoteHash: input.quoteHash }
    const hash = createHash('sha256').update(JSON.stringify(request)).digest('hex')
    return withTenantContext(input.organizationId, async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`member-plan-request:${input.organizationId}:${input.businessOperationId}`}))`
      let entitlement = await this.owner(tx, input.organizationId, input.userId, input.entitlementId)
      if (!entitlement.memberSubscriptionId) return fail('A reviewed subscription is required before changing plans', 'SUBSCRIPTION_MIGRATION_REQUIRED')
      const subscriptionId = entitlement.memberSubscriptionId
      const previous = await tx.memberPlanChange.findUnique({ where: { organizationId_businessOperationId: { organizationId: input.organizationId, businessOperationId: input.businessOperationId } }, include: { memberSubscription: { select: { status: true } }, invoice: { select: { status: true } } } })
      if (previous) {
        if (previous.requestHash !== hash) return fail('Operation ID has another request', 'IDEMPOTENCY_CONFLICT')
        if (!previous.invoiceId) return fail('The confirmed request has no invoice', 'PLAN_CHANGE_RECONCILIATION_REQUIRED')
        return { changeId: previous.id, status: visibleStatus(previous.status, previous.memberSubscription.status, previous.invoice?.status), effectiveAt: previous.effectiveAt, invoiceId: previous.invoiceId, duplicate: true }
      }
      // Replays are read-only after owner authorization; only new changes need the subscription mutation lock.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sub:${subscriptionId}`}))`
      entitlement = await this.owner(tx, input.organizationId, input.userId, input.entitlementId)
      if (entitlement.memberSubscriptionId !== subscriptionId) return fail('The membership changed during this request', 'PLAN_CHANGE_CONFLICT')
      const subscription = await tx.memberSubscription.findFirst({ where: { id: entitlement.memberSubscriptionId!, organizationId: input.organizationId, customerProfileId: entitlement.customerId } })
      if (!subscription) return fail('Subscription not found', 'SUBSCRIPTION_NOT_FOUND', 404)
      if (input.effectiveWhen !== 'PERIOD_END') return fail('An immediate plan change requires a payment preview and confirmation flow', 'IMMEDIATE_PLAN_PREVIEW_REQUIRED')
      if (subscription.billingExecutionMode !== 'MANUAL' || !['MANUAL_INVOICE', 'BANK_TRANSFER'].includes(subscription.collectionMode)) return fail('This membership must be changed through its connected billing provider', 'PROVIDER_PLAN_CHANGE_REQUIRED')
      const now = new Date()
      if (subscription.status !== 'ACTIVE' || entitlement.status !== 'ACTIVE' || subscription.cancelAtPeriodEnd || subscription.currentPeriodEnd <= now) return fail('Only an active paid membership can schedule a change', 'SUBSCRIPTION_NOT_CHANGEABLE')
      if (subscription.pendingOfferingId || await tx.memberPlanChange.count({ where: { organizationId: input.organizationId, memberSubscriptionId: subscription.id, status: 'SCHEDULED' } })) return fail('Another change is already scheduled', 'PLAN_CHANGE_CONFLICT')
      const target = await tx.offering.findFirst({ where: { id: input.targetOfferingId, organizationId: input.organizationId, status: 'ACTIVE', type: 'MEMBERSHIP', deletedAt: null }, include: { prices: { where: { id: input.targetPriceId, organizationId: input.organizationId, pricingModel: 'FLAT_FEE', status: 'ACTIVE', deletedAt: null, effectiveFrom: { lte: now }, OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }] } } } })
      if (!target || !target.prices[0]) return fail('An effective membership price in this studio is required', 'TARGET_PRICE_NOT_FOUND', 404)
      const price = target.prices[0]
      if (!price.amount.equals(request.acknowledgedAmount) || price.currency !== input.currency) return fail('The catalog price changed; review it again', 'PLAN_PRICE_CHANGED')
      if (target.id === subscription.offeringId && price.id === subscription.canonicalPriceId) return fail('This plan is already active', 'PLAN_ALREADY_ACTIVE')
      if (!target.intervalUnit || !target.intervalCount || !target.entitlementType || (target.entitlementType === 'CREDIT_BASED' && !(target.creditsPerPeriod && target.creditsPerPeriod > 0))) return fail('The target membership has an incomplete contract', 'PLAN_CONFIGURATION_REQUIRED')
      const boundary = await this.paidBoundary(tx, subscription)
      const id = randomUUID()
      const snapshot = manualPlanSnapshotSchema.parse({ kind: 'MANUAL_PLAN_CHANGE_V1', changeId: id, organizationId: input.organizationId, subscriptionId: subscription.id,
        offeringId: target.id, priceId: price.id, offeringName: target.name, amount: price.amount.toString(), currency: price.currency,
        intervalUnit: target.intervalUnit, intervalCount: target.intervalCount, entitlementType: target.entitlementType,
        creditsPerPeriod: target.entitlementType === 'CREDIT_BASED' ? target.creditsPerPeriod : null, rolloverPolicy: target.rolloverPolicy ?? 'EXPIRE', effectiveAt: boundary.toISOString(),
      })
      if (quoteHash({ entitlementId: entitlement.id, ...this.terms(snapshot) }) !== input.quoteHash) return fail('The membership terms or effective date changed; review the quote again', 'PLAN_QUOTE_CHANGED')
      const periodEnd = calculatePeriodBounds(boundary, snapshot.intervalUnit, snapshot.intervalCount).periodEnd
      const conflict = await tx.memberSubscriptionPeriod.findUnique({ where: { memberSubscriptionId_periodStart_periodEnd: { memberSubscriptionId: subscription.id, periodStart: boundary, periodEnd } } })
      if (conflict) return fail('An existing billing period needs reconciliation', 'PLAN_CHANGE_RECONCILIATION_REQUIRED')
      await tx.memberPlanChange.create({ data: { id, organizationId: input.organizationId, memberSubscriptionId: subscription.id, entitlementId: entitlement.id, actorUserId: input.userId, businessOperationId: input.businessOperationId, requestHash: hash, targetOfferingId: target.id, targetPriceId: price.id, effectiveAt: boundary, snapshot } })
      const zero = price.amount.isZero()
      const invoice = await tx.invoice.create({ data: {
        organizationId: input.organizationId, customerProfileId: subscription.customerProfileId, sourceType: 'MEMBER_SUBSCRIPTION', sourceId: subscription.id,
        sourceKey: `member-plan-change:${id}`, pricingSourceType: 'OFFERING_PRICE', pricingSourceId: price.id,
        description: `Membership change: ${target.name}`, amount: price.amount, currency: price.currency, status: zero ? 'PAID' : 'PENDING', paidAt: zero ? now : null,
        dueAt: boundary, paymentCode: `STV${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`,
        lines: { create: [{ description: target.name, quantity: 1, unitAmount: price.amount, lineTotal: price.amount, currency: price.currency, discount: 0, tax: 0, pricingSourceType: 'OFFERING_PRICE', pricingSourceId: price.id }] },
      } })
      await tx.memberSubscriptionPeriod.create({ data: { organizationId: input.organizationId, memberSubscriptionId: subscription.id, periodStart: boundary, periodEnd, invoiceId: invoice.id, status: zero ? 'SETTLED' : 'PENDING', settledAt: zero ? now : null, commercialSnapshot: snapshot } })
      await tx.memberPlanChange.update({ where: { id }, data: { invoiceId: invoice.id } })
      await tx.memberSubscription.update({ where: { id: subscription.id }, data: { pendingOfferingId: target.id, pendingPriceId: price.id, pendingEffectiveAt: boundary, version: { increment: 1 } } })
      await tx.entitlement.update({ where: { id: entitlement.id }, data: { scheduledOfferingId: target.id, version: { increment: 1 } } })
      await tx.auditLogBusiness.create({ data: { organizationId: input.organizationId, entity: 'MemberPlanChange', entityId: id, action: 'member_plan_change_scheduled', actorId: input.userId, metadata: { invoiceId: invoice.id, effectiveAt: boundary.toISOString(), amount: price.amount.toString(), currency: price.currency } } })
      await tx.outboxEvent.create({ data: { organizationId: input.organizationId, eventType: 'billing.member_plan_change_scheduled', aggregateType: 'MEMBER_SUBSCRIPTION', aggregateId: subscription.id, idempotencyKey: `member-plan-scheduled:${id}`, payload: { changeId: id, invoiceId: invoice.id, entitlementId: entitlement.id, effectiveAt: boundary.toISOString() } } })
      return { changeId: id, status: 'SCHEDULED', effectiveAt: boundary, invoiceId: invoice.id, duplicate: false }
    }, this.db)
  }
}
