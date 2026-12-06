/** Applies access after durable invoice/payment facts in the same tenant transaction. */
import { readVerifiedPackageCheckoutContract } from '../package-checkout-contract.ts'
import { readVerifiedInvoicePaymentEvidence } from '../invoice-payment-evidence.ts'
import { calculateNextBillingDate } from './billing-interval.ts'
import type { Prisma } from '@stuvin/db'
import { settleVerifiedMemberPeriod } from './manual-period-settlement.ts'
import { verifyPaidInvoiceBalance } from './manual-plan-snapshot.ts'
import { MemberSubscriptionDomainError } from './member-subscription.types.ts'

export interface ActivateSettledPurchaseInput {
  organizationId: string
  invoice: { id: string; sourceType?: string | null; sourceId?: string | null; status?: string | null }
  receivedAt: Date
}
export interface ActivationResult {
  activatedSubscriptions: string[]
  activatedEntitlements: string[]
  creditsGranted: number
}

export class MembershipActivationService {
  static async activateSettledPurchase(tx: Prisma.TransactionClient, input: ActivateSettledPurchaseInput): Promise<ActivationResult> {
    const { organizationId, invoice, receivedAt } = input
    const result: ActivationResult = { activatedSubscriptions: [], activatedEntitlements: [], creditsGranted: 0 }
    if (invoice.sourceType !== 'PACKAGE' && invoice.sourceType !== 'MEMBER_SUBSCRIPTION') return result
    const paid = await verifyPaidInvoiceBalance(tx, organizationId, invoice.id)
    if (paid.sourceType !== invoice.sourceType || paid.sourceId !== invoice.sourceId) throw new MemberSubscriptionDomainError('Invoice identity changed during activation', 'PERIOD_RECONCILIATION_REQUIRED', 409)

    if (invoice.sourceType === 'MEMBER_SUBSCRIPTION') {
      if (!invoice.sourceId) throw new MemberSubscriptionDomainError('A membership contract is required', 'PERIOD_RECONCILIATION_REQUIRED', 409)
      const before = await tx.memberSubscriptionPeriod.findFirst({ where: { invoiceId: invoice.id, organizationId, memberSubscriptionId: invoice.sourceId } })
      const previousGrant = await tx.creditLedgerEntry.aggregate({ where: { organizationId, sourceId: invoice.id, type: 'CREDIT_GRANTED' }, _sum: { amount: true } })
      const applied = await settleVerifiedMemberPeriod(tx, { organizationId, memberSubscriptionId: invoice.sourceId, invoiceId: invoice.id, settledAt: receivedAt, idempotencyKey: `invoice-settlement:${invoice.id}` })
      const after = await tx.memberSubscriptionPeriod.findFirst({ where: { invoiceId: invoice.id, organizationId, memberSubscriptionId: invoice.sourceId } })
      if (!before?.activatedAt && after?.activatedAt) {
        result.activatedSubscriptions.push(applied.subscription.id)
        result.activatedEntitlements.push(applied.entitlement.id)
      }
      const currentGrant = await tx.creditLedgerEntry.aggregate({ where: { organizationId, sourceId: invoice.id, type: 'CREDIT_GRANTED' }, _sum: { amount: true } })
      result.creditsGranted = (currentGrant._sum.amount ?? 0) - (previousGrant._sum.amount ?? 0)
      return result
    }

    // A package is tied to its own invoice; membership renewals use the authority above.
    await tx.$queryRaw`SELECT id FROM online_checkout_sessions WHERE "organizationId"=${organizationId} AND "invoiceId"=${invoice.id} AND "sessionType"='MEMBERSHIP_OR_PACK' ORDER BY id FOR UPDATE`
    await tx.$queryRaw`SELECT id FROM entitlements WHERE "organizationId"=${organizationId} AND "invoiceId"=${invoice.id} ORDER BY id FOR UPDATE`
    const pending = await tx.entitlement.findMany({ where: { organizationId, invoiceId: invoice.id, status: 'PENDING', deletedAt: null } })
    const packageCheckouts = await tx.onlineCheckoutSession.findMany({ where: { organizationId, invoiceId: invoice.id, sessionType: 'MEMBERSHIP_OR_PACK' }, orderBy: { id: 'asc' } })
    if (packageCheckouts.length === 1 && !pending.length && packageCheckouts[0]!.status === 'COMPLETED') {
      const session = packageCheckouts[0]!
      const completion = await tx.outboxEvent.findFirst({ where: { organizationId, eventType: 'portal.checkout_completed', aggregateId: session.id,
        idempotencyKey: `package-payment-completed:${invoice.id}` } })
      const payload = completion?.payload
      if (payload && typeof payload === 'object' && !Array.isArray(payload) && payload.invoiceId === invoice.id && payload.entitlementId === session.entitlementId) return result
    }
    const contracts = await Promise.all(packageCheckouts.map(async session => {
      const entitlement = pending.find(row => row.id === session.entitlementId)
      return entitlement ? readVerifiedPackageCheckoutContract(tx, paid, session, entitlement) : null
    }))
    const evidence = contracts[0] ? await readVerifiedInvoicePaymentEvidence(tx, organizationId, invoice.id, { allowZero: true }) : null
    if (contracts[0]) await tx.$queryRaw`SELECT id FROM customer_profiles WHERE "organizationId"=${organizationId} AND id=${contracts[0].customerProfileId} FOR SHARE`
    const customer = contracts[0] ? await tx.customerProfile.findFirst({ where: { organizationId, id: contracts[0].customerProfileId, status: 'ACTIVE', archivedAt: null, deletedAt: null }, select: { id: true } }) : null
    const reviewReason = evidence?.reason ?? (contracts[0] && !customer ? 'CUSTOMER_UNAVAILABLE' : null)
    if (packageCheckouts.length && (packageCheckouts.length !== 1 || pending.length !== 1 || contracts.some(contract => !contract) || reviewReason)) {
      const recorded = await tx.outboxEvent.createMany({ data: [{ organizationId, eventType: 'portal.package_payment_review_required',
        aggregateType: 'INVOICE', aggregateId: invoice.id, idempotencyKey: `package-payment-review:${invoice.id}`,
        payload: { invoiceId: invoice.id, reason: reviewReason ?? 'PURCHASE_CONTRACT_MISMATCH' } }], skipDuplicates: true })
      if (recorded.count) await tx.auditLogBusiness.create({ data: { organizationId, actorId: 'SYSTEM', entity: 'Invoice', entityId: invoice.id,
        action: 'PACKAGE_PAYMENT_REVIEW_REQUIRED', metadata: { reason: reviewReason ?? 'PURCHASE_CONTRACT_MISMATCH' } } })
      return result
    }
    for (const candidate of pending) {
      if (candidate.memberSubscriptionId) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`sub:${candidate.memberSubscriptionId}`}))`
      await tx.$queryRaw`SELECT id FROM entitlements WHERE id = ${candidate.id} AND "organizationId" = ${organizationId} FOR UPDATE`
      const entitlement = await tx.entitlement.findFirst({ where: { id: candidate.id, organizationId, invoiceId: invoice.id, status: 'PENDING', deletedAt: null } })
      if (!entitlement) continue
      if (entitlement.customerId !== paid.customerProfileId) throw new MemberSubscriptionDomainError('Package invoice belongs to another customer', 'PERIOD_RECONCILIATION_REQUIRED', 409)
      const key = `cle:init:${invoice.id}:${entitlement.id}`
      const existing = await tx.creditLedgerEntry.findFirst({ where: { organizationId, idempotencyKey: key } })
      const purchase = contracts[0]
      const validFrom = purchase ? paid.paidAt ?? receivedAt : entitlement.validFrom
      const validUntil = purchase && validFrom && purchase.intervalUnit && purchase.intervalCount
        ? calculateNextBillingDate(validFrom, purchase.intervalUnit, purchase.intervalCount) : entitlement.validUntil
      await tx.entitlement.update({ where: { id: entitlement.id }, data: { status: 'ACTIVE', remainingCredits: entitlement.initialCredits ?? entitlement.remainingCredits,
        ...(purchase ? { validFrom, validUntil } : {}) } })
      result.activatedEntitlements.push(entitlement.id)
      if (entitlement.memberSubscriptionId) {
        const activated = await tx.memberSubscription.updateMany({ where: { id: entitlement.memberSubscriptionId, organizationId, status: 'PENDING' }, data: { status: 'ACTIVE' } })
        if (activated.count) result.activatedSubscriptions.push(entitlement.memberSubscriptionId)
      }
      if (!existing && entitlement.initialCredits && entitlement.initialCredits > 0) {
        await tx.creditLedgerEntry.create({ data: { organizationId, customerId: entitlement.customerId, entitlementId: entitlement.id, type: 'CREDIT_GRANTED', amount: entitlement.initialCredits, balanceAfter: entitlement.initialCredits, sourceType: 'INVOICE_SETTLEMENT', sourceId: invoice.id, idempotencyKey: key } })
        result.creditsGranted += entitlement.initialCredits
      }
    }
    if (contracts[0] && packageCheckouts[0]) {
      const session = packageCheckouts[0]
      await tx.onlineCheckoutSession.update({ where: { id: session.id }, data: { status: 'COMPLETED', completedAt: paid.paidAt ?? receivedAt } })
      await tx.outboxEvent.createMany({ data: [{ organizationId, eventType: 'portal.checkout_completed', aggregateType: 'CHECKOUT_SESSION', aggregateId: session.id,
        idempotencyKey: `package-payment-completed:${invoice.id}`, payload: { sessionId: session.id, invoiceId: invoice.id, entitlementId: session.entitlementId } }], skipDuplicates: true })
    }
    return result
  }
}
