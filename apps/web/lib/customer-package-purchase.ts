import { headers } from 'next/headers'
import type { NextRequest } from 'next/server'
import { auth } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { CustomerPackagePurchaseService, PortalDomainError, type CustomerPurchaseContext } from '@stuvin/portal'
import { STUDIO_SCOPE_HEADERS } from './studio-scope-contract'
import { hasSameRequestOrigin } from './request-origin'
import { handleApiError } from './api-response'

export const customerPackagePurchases = new CustomerPackagePurchaseService()
export async function customerPurchaseAuthority(request: NextRequest, organizationId: string, write: boolean): Promise<CustomerPurchaseContext> {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user.id || !session.session.id) throw new PortalDomainError('Unauthorized', 'UNAUTHORIZED', 401)
  if (write && !hasSameRequestOrigin(request)) throw new PortalDomainError('Yêu cầu phải xuất phát từ STUVIN.', 'PURCHASE_ORIGIN_REQUIRED', 403)
  if (request.headers.get(STUDIO_SCOPE_HEADERS.organization) !== organizationId || request.headers.get(STUDIO_SCOPE_HEADERS.viewer) !== session.user.id)
    throw new PortalDomainError('Studio hoặc tài khoản đã thay đổi. Vui lòng tải lại.', 'PURCHASE_CONTEXT_CHANGED', 409)
  return { organizationId, userId: session.user.id, sessionId: session.session.id, permissions: [] }
}

export async function customerPurchasePaymentDetails(ctx: CustomerPurchaseContext, receipt: Awaited<ReturnType<CustomerPackagePurchaseService['create']>>) {
  const bank = receipt.canPay && receipt.currency === 'VND' ? await withTenantContext(ctx.organizationId, async tx => {
    const [account, org] = await Promise.all([
      tx.paymentProviderAccount.findFirst({ where: { organizationId: ctx.organizationId, provider: 'SEPAY', isActive: true, bankAccount: { not: null }, bankCode: { not: null } }, select: { bankAccount: true, bankCode: true } }),
      tx.organization.findFirst({ where: { id: ctx.organizationId, deletedAt: null }, select: { name: true } }),
    ])
    return account?.bankAccount && account.bankCode && org ? { bankAccount: account.bankAccount, bankCode: account.bankCode, accountName: org.name } : null
  }) : null
  const amount = /^(\d{1,15})(?:\.0{1,4})?$/.exec(receipt.outstandingAmount)?.[1]
  const query = new URLSearchParams({ amount: amount ?? '', addInfo: receipt.paymentCode, ...(bank ? { accountName: bank.accountName } : {}) })
  const qrUrl = bank && amount ? `https://img.vietqr.io/image/${encodeURIComponent(bank.bankCode)}-${encodeURIComponent(bank.bankAccount)}-compact2.png?${query}` : null
  return { ...receipt, qrUrl, bankInfo: qrUrl ? bank : null,
    message: receipt.status === 'COMPLETED' && receipt.entitlementStatus === 'ACTIVE'
      ? 'Gói đã được kích hoạt.' : receipt.requiresReview ? 'Studio đang kiểm tra giao dịch của đơn mua này.'
      : receipt.canPay ? qrUrl ? 'Vui lòng thanh toán số tiền còn lại. Gói được kích hoạt sau khi studio xác nhận khoản thu.'
        : 'Đơn đã được tạo và đang chờ thanh toán. Vui lòng liên hệ studio để được hướng dẫn.'
      : 'Đơn mua đang được xử lý. Vui lòng kiểm tra trạng thái hoặc liên hệ studio.' }
}
export function customerPurchaseError(error: unknown) {
  if (error instanceof SyntaxError) return Response.json({ error: 'Nội dung yêu cầu không hợp lệ.', code: 'INVALID_JSON' }, { status: 400 })
  if (error instanceof PortalDomainError) return Response.json({ error: error.message, code: error.code }, { status: error.statusCode, headers: { 'Cache-Control': 'private, no-store' } })
  return handleApiError(error)
}
