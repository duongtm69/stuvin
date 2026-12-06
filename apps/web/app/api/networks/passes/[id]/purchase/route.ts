import type { NextRequest } from 'next/server'
import { requirePermission } from '@stuvin/auth'
import { prisma, withTenantContext } from '@stuvin/db'
import { NetworkPassError } from '@stuvin/organization/network-pass-contract'
import { networkPassAuthority, networkPassPurchaseSchema, requireNetworkPassOrigin, handleNetworkPassError } from '@/lib/network-pass-commerce'

/** Checkout is still unavailable. A legacy network member is neither consent nor a paid entitlement. */
export async function POST(request: NextRequest, _context: { params: Promise<{ id: string }> }) {
  try {
    requireNetworkPassOrigin(request)
    const authority = await networkPassAuthority()
    const body = networkPassPurchaseSchema.parse(await request.json().catch(() => null))
    await withTenantContext(authority.organizationId, async tx => {
      await tx.$executeRaw`SELECT set_config('app.current_user_id',${authority.actorId},true),set_config('app.current_session_id',${authority.sessionId},true)`
      const actor = await tx.$queryRaw<Array<{ id: string }>>`SELECT u.id FROM public.users u JOIN public.sessions s ON s."userId"=u.id
        WHERE u.id=${authority.actorId} AND u."disabledAt" IS NULL AND s.id=${authority.sessionId} AND s."expiresAt">statement_timestamp() FOR SHARE OF u,s`
      if (actor.length !== 1) throw new NetworkPassError('UNAUTHORIZED', 401, 'Unauthorized')
      const customer = await tx.customerProfile.findFirst({ where: {
        ...(body.customerId ? { id: body.customerId } : { userId: authority.actorId }),
        organizationId: authority.organizationId, status: 'ACTIVE', deletedAt: null, archivedAt: null,
      }, select: { id: true, userId: true } })
      if (!customer) throw new NetworkPassError('CUSTOMER_NOT_FOUND', 404, 'Không tìm thấy hồ sơ khách hàng đang hoạt động tại studio.')
      if (customer.userId !== authority.actorId) {
        await requirePermission(authority.actorId, authority.organizationId, 'customer.write', tx)
        await requirePermission(authority.actorId, authority.organizationId, 'finance.write', tx)
      }
    }, prisma)
    // No pass discovery is exposed to buyers before C2/C3 publish an authorized
    // link/quote. The same response reveals no foreign/legacy issuer existence.
    return Response.json({ code: 'NETWORK_PASS_CHECKOUT_UNAVAILABLE', checkoutAvailable: false,
      error: 'Chưa thể mua thẻ liên studio: luồng hóa đơn, thu tiền và kích hoạt thẻ chưa sẵn sàng.' }, { status: 503 })
  } catch (error) { return handleNetworkPassError(error) }
}
