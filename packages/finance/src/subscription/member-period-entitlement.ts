import { type Prisma, type MemberSubscription, type Entitlement } from '@stuvin/db'
import { MemberSubscriptionDomainError } from './member-subscription.types.ts'

export async function grantSubscriptionPeriodEntitlement(tx: Prisma.TransactionClient, subscription: MemberSubscription, start: Date, end: Date, invoiceId: string | null): Promise<Entitlement> {
    let entitlement = await tx.entitlement.findFirst({ where: { organizationId: subscription.organizationId, memberSubscriptionId: subscription.id, deletedAt: null } })
    if (entitlement) {
      await tx.$queryRaw`SELECT id FROM entitlements WHERE id = ${entitlement.id} AND "organizationId" = ${subscription.organizationId} FOR UPDATE`
      entitlement = await tx.entitlement.findUniqueOrThrow({ where: { id: entitlement.id } })
      if (entitlement.status === 'CANCELLED' || entitlement.status === 'REVOKED') throw new MemberSubscriptionDomainError('Revoked access requires reconciliation before renewal', 'ENTITLEMENT_RECONCILIATION_REQUIRED', 409)
    }
    const credits = subscription.entitlementType === 'CREDIT_BASED' ? subscription.creditsPerPeriod : null
    if (subscription.entitlementType === 'CREDIT_BASED' && (!credits || credits < 1)) throw new MemberSubscriptionDomainError('Contract credit snapshot is required', 'ENTITLEMENT_CONFIGURATION_REQUIRED', 409)
    const grantKey = `cle:sub_period:${subscription.id}:${start.toISOString()}:${end.toISOString()}`
    const alreadyGranted = credits !== null ? await tx.creditLedgerEntry.findUnique({ where: { idempotencyKey: grantKey } }) : null
    if (alreadyGranted && entitlement) return entitlement
    const previous = entitlement?.remainingCredits ?? 0
    const remaining = credits === null ? null : credits + (subscription.rolloverPolicy === 'ROLLOVER_ALL' ? previous : 0)
    const values = { offeringId: subscription.offeringId, status: 'ACTIVE' as const, validFrom: start, validUntil: end, initialCredits: credits, remainingCredits: remaining, invoiceId }
    const updated = entitlement ? await tx.entitlement.update({ where: { id: entitlement.id }, data: { ...values, version: { increment: 1 } } }) : await tx.entitlement.create({ data: { ...values, organizationId: subscription.organizationId, customerId: subscription.customerProfileId, offeringId: subscription.offeringId, memberSubscriptionId: subscription.id } })
    if (previous > 0 && (credits === null || subscription.rolloverPolicy === 'EXPIRE')) await tx.creditLedgerEntry.create({ data: { organizationId: subscription.organizationId, customerId: subscription.customerProfileId, entitlementId: updated.id, type: 'CREDIT_FORFEITED', amount: -previous, balanceAfter: 0, sourceType: 'SUBSCRIPTION_SETTLEMENT', sourceId: invoiceId ?? subscription.id, idempotencyKey: `${grantKey}:expire` } })
    if (credits !== null) {
      await tx.creditLedgerEntry.create({ data: { organizationId: subscription.organizationId, customerId: subscription.customerProfileId, entitlementId: updated.id, type: 'CREDIT_GRANTED', amount: credits, balanceAfter: remaining!, sourceType: 'SUBSCRIPTION_SETTLEMENT', sourceId: invoiceId ?? subscription.id, idempotencyKey: grantKey } })
    }
    return updated
}
