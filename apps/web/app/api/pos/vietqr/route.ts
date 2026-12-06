import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth, requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { generateVietQRUrl } from '@/lib/integrations/vietqr'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest): Promise<Response> {
  try {
    const tenant = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    await requirePermission(session.user.id, tenant.organizationId, 'pos.write')

    const invoiceId = new URL(request.url).searchParams.get('invoiceId')?.trim()
    if (!invoiceId || invoiceId.length > 100) {
      return Response.json({ error: 'Invoice ID is required' }, { status: 400 })
    }

    const result = await withTenantContext(tenant.organizationId, async (tx) => {
      const invoice = await tx.invoice.findFirst({
        where: { id: invoiceId, organizationId: tenant.organizationId, sourceType: 'POS_CHECKOUT' },
        select: { id: true, sourceId: true, amount: true, currency: true, paymentCode: true, status: true, dueAt: true },
      })
      if (!invoice) return null
      const [order, account, organization] = await Promise.all([
        tx.posOrder.findFirst({
          where: { id: invoice.sourceId, organizationId: tenant.organizationId },
          select: {
            status: true,
            receiptSnapshot: true,
            lines: { where: { itemType: 'GIFT_CARD' }, select: {
              giftCard: { select: { id: true, code: true, initialBalance: true } },
            } },
          },
        }),
        tx.paymentProviderAccount.findFirst({
          where: {
            organizationId: tenant.organizationId,
            provider: 'SEPAY',
            isActive: true,
            bankCode: { not: null },
            bankAccount: { not: null },
            encryptedSecret: { not: null },
          },
          select: { bankCode: true, bankAccount: true },
        }),
        tx.organization.findUnique({
          where: { id: tenant.organizationId },
          select: { name: true, settings: true },
        }),
      ])
      if (!order) return null
      const orgSettings = organization?.settings && typeof organization.settings === 'object' && !Array.isArray(organization.settings)
        ? organization.settings as Record<string, unknown>
        : {}
      const financeSettings = orgSettings.finance && typeof orgSettings.finance === 'object' && !Array.isArray(orgSettings.finance)
        ? orgSettings.finance as Record<string, unknown>
        : {}
      const bankCode = account?.bankCode || ''
      const bankAccount = account?.bankAccount || ''
      const receipt = order.receiptSnapshot && typeof order.receiptSnapshot === 'object' && !Array.isArray(order.receiptSnapshot)
        ? order.receiptSnapshot as Record<string, unknown>
        : {}
      const paymentMethod = typeof receipt.paymentMethod === 'string' ? receipt.paymentMethod : null
      const accountName = typeof financeSettings.accountName === 'string'
        ? financeSettings.accountName
        : organization?.name
      const qrUrl = invoice.status === 'PENDING' && invoice.currency === 'VND'
        && paymentMethod !== 'PAY_LATER' && (!invoice.dueAt || invoice.dueAt > new Date())
        ? generateVietQRUrl({
            bankCode, bankAccount, accountName,
            amount: Number(invoice.amount), paymentCode: invoice.paymentCode, template: 'compact2',
          })
        : null
      return {
        invoiceId: invoice.id,
        amount: Number(invoice.amount),
        currency: invoice.currency,
        paymentCode: invoice.paymentCode,
        paymentMethod,
        dueAt: invoice.dueAt,
        invoiceStatus: invoice.status,
        orderStatus: order.status,
        qrUrl,
        bankCode: bankCode || null,
        bankAccount: bankAccount || null,
        accountName: accountName || null,
        issuedGiftCards: order.status === 'COMPLETED'
          ? order.lines.flatMap((line) => line.giftCard
            ? [{ giftCardId: line.giftCard.id, code: line.giftCard.code, initialBalance: Number(line.giftCard.initialBalance) }]
            : [])
          : [],
      }
    })

    if (!result) return Response.json({ error: 'POS invoice not found' }, { status: 404 })
    return Response.json(result)
  } catch (error) {
    return handleApiError(error)
  }
}
