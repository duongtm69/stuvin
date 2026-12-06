import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { generateVietQRUrl, VIETNAMESE_BANKS } from '@/lib/integrations/vietqr'
import { createFinanceService } from '@/lib/service-factory'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { handleApiError } from '@/lib/api-response'
import { createTenantDb } from '@stuvin/db'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'finance.read')

    const { searchParams } = new URL(request.url)
    const invoiceId = searchParams.get('invoiceId')

    if (!invoiceId) {
      return NextResponse.json({
        banks: VIETNAMESE_BANKS,
      }, { status: 200 })
    }

    const financeService = createFinanceService(tenantCtx.organizationId)
    const invoice = await financeService.getInvoiceForVietQR(tenantCtx.organizationId, invoiceId)

    if (!invoice) {
      return NextResponse.json({ error: 'Invoice not found', code: 'INVOICE_NOT_FOUND' }, { status: 404 })
    }

    // Resolve authoritative bank configuration from database truth using tenant client
    const tenantDb = createTenantDb(tenantCtx.organizationId)
    const providerAccount = await tenantDb.paymentProviderAccount.findFirst({
      where: {
        organizationId: tenantCtx.organizationId,
        isActive: true,
        bankAccount: { not: null },
      },
    })

    const org = await tenantDb.organization.findUnique({
      where: { id: tenantCtx.organizationId },
      select: { name: true, settings: true },
    })

    const orgSettings = (typeof org?.settings === 'object' && org?.settings !== null ? org.settings : {}) as Record<string, unknown>
    const financeSettings = (typeof orgSettings.finance === 'object' && orgSettings.finance !== null ? orgSettings.finance : {}) as Record<string, unknown>

    const authBankAccount = providerAccount?.bankAccount || (financeSettings.bankAccount as string | undefined) || null
    const authBankCode = providerAccount?.bankCode || (financeSettings.bankCode as string | undefined) || null
    const authAccountName = (financeSettings.accountName as string | undefined) || org?.name || undefined

    const qrUrl = authBankCode && authBankAccount ? generateVietQRUrl({
      bankCode: authBankCode,
      bankAccount: authBankAccount,
      accountName: authAccountName,
      amount: Number(invoice.amount),
      paymentCode: invoice.paymentCode,
      template: 'compact2',
    }) : null

    return NextResponse.json({
      invoice: {
        id: invoice.id,
        amount: Number(invoice.amount),
        currency: invoice.currency,
        description: invoice.description,
        status: invoice.status,
        paymentCode: invoice.paymentCode,
        paidAt: invoice.paidAt,
      },
      paymentCode: invoice.paymentCode,
      qrUrl,
      isPaid: invoice.status === 'PAID',
    }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

