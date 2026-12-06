/**
 * apps/web/app/api/customer/memberships/buy/route.ts
 *
 * STUVIN P1.6 — Customer Buy Membership & Pass Activation Engine
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { platformPrisma } from '@stuvin/db'

import { generateVietQRUrl } from '@/lib/integrations/vietqr'
import { CustomerPackagePurchaseSchema } from '@stuvin/portal'
import { customerPackagePurchases, customerPurchaseAuthority, customerPurchasePaymentDetails, customerPurchaseError } from '@/lib/customer-package-purchase'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json()
    const { offeringId } = body

    if (!offeringId) {
      return Response.json({ error: 'Missing offeringId' }, { status: 400 })
    }

    const requestedOrgId = req.headers.get('x-tenant-id') || req.headers.get('x-organization-id')

    // INGRESS_ROUTING: Fetch Offering (Platform DB discovery for public/customer entry point)
    const offering = await platformPrisma.offering.findUnique({
      where: { id: offeringId },
      include: {
        prices: {
          where: {
            status: 'ACTIVE',
            deletedAt: null,
            effectiveFrom: { lte: new Date() },
            OR: [{ effectiveTo: null }, { effectiveTo: { gt: new Date() } }],
          },
          orderBy: { effectiveFrom: 'desc' },
          take: 1,
        },
      },
    })

    if (offering?.type === 'CREDIT_PACK') {
      const { organizationId, ...input } = body
      const parsed = CustomerPackagePurchaseSchema.parse(input)
      const ctx = await customerPurchaseAuthority(req, organizationId ?? offering.organizationId, true)
      const receipt = await customerPackagePurchases.create(ctx, parsed)
      return Response.json(await customerPurchasePaymentDetails(ctx, receipt), { status: 201, headers: { 'Cache-Control': 'private, no-store' } })
    }

    if (!offering || offering.deletedAt || offering.status !== 'ACTIVE') {
      return Response.json({ error: 'Offering not found' }, { status: 404 })
    }

    if (requestedOrgId && requestedOrgId !== offering.organizationId) {
      return Response.json({ error: 'Offering does not belong to this studio' }, { status: 403 })
    }

    if (!['MEMBERSHIP', 'CREDIT_PACK'].includes(offering.type)) {
      return Response.json({ error: 'Sản phẩm này không phải gói hội viên' }, { status: 400 })
    }


    const price = offering.prices[0]
    if (!price || Number(price.amount) < 0) {
      return Response.json({ error: 'Gói chưa có giá đang hiệu lực' }, { status: 400 })
    }
    if (!offering.entitlementType ||
      (offering.entitlementType === 'CREDIT_BASED' && (!offering.creditsPerPeriod || offering.creditsPerPeriod < 1))) {
      return Response.json({ error: 'Gói chưa được cấu hình quyền lợi' }, { status: 400 })
    }
    const amount = Number(price.amount)
    const isZeroAmount = amount === 0

    // 2. Determine Credits & Validity from structured product configuration (R4A-7)
    const entitlementType = offering.entitlementType
    const initialCredits = entitlementType === 'CREDIT_BASED' ? offering.creditsPerPeriod : null

    // Ensure CustomerProfile exists for the user in this organization
    const customerProfile = await platformPrisma.customerProfile.findFirst({
      where: {
        organizationId: offering.organizationId,
        userId: session.user.id,
        deletedAt: null,
      },
    })

    if (!customerProfile || customerProfile.status !== 'ACTIVE') {
      return Response.json({ error: 'Tài khoản chưa có hồ sơ hội viên tại studio này' }, { status: 403 })
    }

    // COMPATIBILITY ROUTE DELEGATION:
    // Delegate canonical subscription, period, invoice, snapshot, and entitlement creation to MemberSubscriptionService
    const { MemberSubscriptionService } = await import('@stuvin/finance')
    const memberSubService = new MemberSubscriptionService(platformPrisma)

    const subResult = await memberSubService.createInitialSubscription({
      organizationId: offering.organizationId,
      customerProfileId: customerProfile.id,
      offeringId: offering.id,
      canonicalPriceId: price.id,
      entitlementType,
      creditsPerPeriod: initialCredits ?? undefined,
      billingProvider: 'SEPAY',
      billingExecutionMode: 'MANUAL',
      collectionMode: 'MANUAL_INVOICE',
      commercialModel: 'DIRECT_MERCHANT',
    })

    // Look up studio bank configuration for VietQR
    const providerAccount = await platformPrisma.paymentProviderAccount.findFirst({
      where: {
        organizationId: offering.organizationId,
        isActive: true,
        bankAccount: { not: null },
      },
    })

    const org = await platformPrisma.organization.findUnique({
      where: { id: offering.organizationId },
      select: { name: true, settings: true },
    })

    const result = {
      customerProfile,
      invoice: subResult.invoice,
      entitlement: subResult.entitlement,
      subscription: subResult.subscription,
      providerAccount,
      org,
    }

    const orgSettings = (typeof result.org?.settings === 'object' && result.org?.settings !== null ? result.org.settings : {}) as Record<string, unknown>
    const financeSettings = (typeof orgSettings.finance === 'object' && orgSettings.finance !== null ? orgSettings.finance : {}) as Record<string, unknown>

    const bankAccount = result.providerAccount?.bankAccount || (financeSettings.bankAccount as string | undefined) || null
    const bankCode = result.providerAccount?.bankCode || (financeSettings.bankCode as string | undefined) || null
    const accountName = (financeSettings.accountName as string | undefined) || result.org?.name || undefined

    const qrUrl = (!isZeroAmount && bankCode && bankAccount) ? generateVietQRUrl({
      bankCode,
      bankAccount,
      accountName,
      amount,
      paymentCode: result.invoice.paymentCode,
      template: 'compact2',
    }) : null

    return Response.json({
      success: true,
      status: result.invoice.status,
      message: isZeroAmount
        ? `Đã mua và kích hoạt gói ${offering.name} thành công!`
        : `Hóa đơn đã được tạo. Vui lòng thanh toán qua VietQR để kích hoạt gói ${offering.name}.`,
      entitlementId: result.entitlement.id,
      invoiceId: result.invoice.id,
      paymentCode: result.invoice.paymentCode,
      qrUrl,
      bankInfo: bankCode && bankAccount ? { bankCode, bankAccount, accountName } : null,
      totalAmount: Number(result.invoice.amount),
      currency: result.invoice.currency,
      validUntil: result.entitlement.validUntil,
      remainingCredits: isZeroAmount ? initialCredits : 0,
    })
  } catch (err) {
    console.error('[API /api/customer/memberships/buy] Error:', err)
    return customerPurchaseError(err)
  }
}
