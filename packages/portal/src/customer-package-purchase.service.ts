import { createHash } from 'node:crypto'
import { z } from 'zod'
import { getUserPermissions } from '@stuvin/auth'
import { withTenantContext, type Prisma, type OnlineCheckoutSession } from '@stuvin/db'
import { readMemberInvoiceCashBalance } from '@stuvin/finance/member-invoice-cash'
import { PortalCheckoutService } from './portal-checkout.service.ts'
import { PortalAccessService } from './portal-access.service.ts'
import { PortalAccessDeniedError, PortalDomainError, type TenantContext } from './types.ts'
import { lockCurrentPortalSession } from './portal-session-authority.ts'

export interface CustomerPurchaseContext extends TenantContext { sessionId: string }
export const CustomerPackagePurchaseSchema = z.object({
  customerProfileId: z.string().trim().min(1).max(200),
  offeringId: z.string().trim().min(1).max(200),
  offeringPriceId: z.string().trim().min(1).max(200),
  expectedOfferingVersion: z.number().int().positive(),
  idempotencyKey: z.string().uuid(),
}).strict()
export type CustomerPackagePurchaseInput = z.infer<typeof CustomerPackagePurchaseSchema>

/** Customer entry point: live signed session and self access share the purchase transaction. */
export class CustomerPackagePurchaseService {
  private readonly checkout = new PortalCheckoutService()
  private readonly access = new PortalAccessService()

  private async authorize(tx: Prisma.TransactionClient, ctx: CustomerPurchaseContext, customerProfileId: string) {
    await lockCurrentPortalSession(tx, ctx)
    await this.access.assertDependentAuthorized(ctx, customerProfileId, customerProfileId, tx)
    const self = await tx.customerProfile.findFirst({ where: { id: customerProfileId, organizationId: ctx.organizationId, userId: ctx.userId, status: 'ACTIVE', deletedAt: null }, select: { id: true } })
    if (!self) throw new PortalAccessDeniedError('Hồ sơ mua gói không thuộc tài khoản hiện tại.')
    return { ...ctx, permissions: await getUserPermissions(ctx.userId, ctx.organizationId, tx) }
  }

  private async receipt(tx: Prisma.TransactionClient, ctx: CustomerPurchaseContext, session: OnlineCheckoutSession) {
    const invoice = await tx.invoice.findFirst({ where: { id: session.invoiceId ?? '', organizationId: ctx.organizationId, customerProfileId: session.customerProfileId } })
    const entitlement = await tx.entitlement.findFirst({ where: { id: session.entitlementId ?? '', organizationId: ctx.organizationId, customerId: session.customerProfileId, deletedAt: null } })
    if (!invoice || !entitlement || entitlement.invoiceId !== invoice.id || invoice.currency !== session.currency || !invoice.amount.eq(session.totalAmount))
      throw new PortalDomainError('Đơn mua gói cần được studio kiểm tra.', 'PURCHASE_REVIEW_REQUIRED', 409)
    const balance = await readMemberInvoiceCashBalance(tx, { organizationId: ctx.organizationId, invoiceId: invoice.id })
    const remainder = invoice.amount.minus(balance.net)
    const outstanding = invoice.status !== 'PENDING' || remainder.lt(0) ? remainder.mul(0) : remainder
    const snapshot = session.itemSnapshot && typeof session.itemSnapshot === 'object' && !Array.isArray(session.itemSnapshot) ? session.itemSnapshot : {}
    return {
      success: true as const, checkoutSessionId: session.id, invoiceId: invoice.id, entitlementId: entitlement.id,
      organizationId: ctx.organizationId, viewerUserId: ctx.userId, offeringId: session.offeringId,
      offeringName: typeof snapshot.offeringName === 'string' ? snapshot.offeringName : '',
      status: session.status, invoiceStatus: invoice.status, entitlementStatus: entitlement.status,
      totalAmount: session.totalAmount.toFixed(4), outstandingAmount: outstanding.toFixed(4), currency: session.currency,
      paymentCode: invoice.paymentCode, requiresReview: balance.requiresReview,
      remainingCredits: entitlement.remainingCredits, initialCredits: entitlement.initialCredits,
      validFrom: entitlement.validFrom, validUntil: entitlement.validUntil,
      canPay: !balance.requiresReview && invoice.status === 'PENDING' && session.status === 'PENDING' && outstanding.gt(0),
    }
  }

  async create(ctx: CustomerPurchaseContext, input: CustomerPackagePurchaseInput) {
    const parsed = CustomerPackagePurchaseSchema.parse(input)
    return withTenantContext(ctx.organizationId, async tx => {
      const current = await this.authorize(tx, ctx, parsed.customerProfileId)
      const disabled = await tx.featureFlag.findFirst({ where: { organizationId: ctx.organizationId, key: 'feature_customer_portal_enabled', enabled: false }, select: { id: true } })
      if (disabled) throw new PortalAccessDeniedError('Studio đang tạm dừng mua gói qua cổng khách hàng.')
      const session = await this.checkout.createCheckoutSession(current, { ...parsed, sessionType: 'MEMBERSHIP_OR_PACK', expectedOfferingType: 'CREDIT_PACK' }, tx)
      const receipt = await this.receipt(tx, ctx, session)
      await lockCurrentPortalSession(tx, ctx)
      return receipt
    })
  }

  async lookup(ctx: CustomerPurchaseContext, idempotencyKey: string) {
    const key = z.string().uuid().parse(idempotencyKey)
    return withTenantContext(ctx.organizationId, async tx => {
      const commandKey = 'portal-checkout:' + createHash('sha256').update(JSON.stringify([ctx.organizationId, key])).digest('hex')
      const session = await tx.onlineCheckoutSession.findFirst({ where: { organizationId: ctx.organizationId, userId: ctx.userId, idempotencyKey: commandKey, sessionType: 'MEMBERSHIP_OR_PACK' } })
      if (!session) {
        await lockCurrentPortalSession(tx, ctx)
        return null
      }
      await this.authorize(tx, ctx, session.customerProfileId)
      const receipt = await this.receipt(tx, ctx, session)
      await lockCurrentPortalSession(tx, ctx)
      return receipt
    })
  }
}
