import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { handleApiError } from '@/lib/api-response'

export const dynamic = 'force-dynamic'

type Params = { params: Promise<{ id: string }> }

export async function POST(_req: NextRequest, { params }: Params): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'org.settings.write')

    const { id: invoiceId } = await params

    const { platformPrisma } = await import('@stuvin/db')
    const invoice = await platformPrisma.platformInvoice.findFirst({
      where: { id: invoiceId, organizationId: tenantCtx.organizationId },
    })

    if (invoice) {
      if (invoice.status === 'PAID') {
        return NextResponse.json({
          success: true,
          message: 'Hóa đơn gói cước này đã được thanh toán trước đó.',
          invoice,
        })
      }

    }

    const org = await platformPrisma.organization.findUnique({
      where: { id: tenantCtx.organizationId },
      select: { id: true, name: true, slug: true, locale: true, planTier: true, settings: true },
    })

    if (!org) {
      return NextResponse.json({ error: 'Organization not found' }, { status: 404 })
    }

    const settings = (org.settings as Record<string, any>) || {}
    const billing = (settings.billing as Record<string, any>) || {}
    const history = Array.isArray(billing.history) ? [...billing.history] : []

    const invIndex = history.findIndex((inv) => inv.id === invoiceId)
    if (invIndex !== -1 && history[invIndex].status === 'PAID') {
      return NextResponse.json({
        success: true,
        message: 'Hóa đơn gói cước này đã được thanh toán trước đó.',
        invoice: history[invIndex],
      })
    }

    // STRICT INVARIANT (R0-13):
    // Clients cannot self-settle platform SaaS invoices in production.
    // Invoices must be paid via gateway (Stripe/SePay) or settled by platform operators under dual control.
    return NextResponse.json(
      {
        error: 'MANUAL_CLIENT_SETTLEMENT_FORBIDDEN',
        code: 'PAYMENT_GATEWAY_REQUIRED',
        message: 'Direct client assertion of SaaS invoice payment is forbidden. Please complete payment through supported payment gateways.',
      },
      { status: 400 },
    )
  } catch (err) {
    return handleApiError(err)
  }
}
