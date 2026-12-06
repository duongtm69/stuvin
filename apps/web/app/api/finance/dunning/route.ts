import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth, requirePermission } from '@stuvin/auth'
import { withTenantContext, type Prisma } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'

export const dynamic = 'force-dynamic'

const actionSchema = z.object({
  invoiceId: z.string().trim().min(1),
  action: z.enum(['RETRY_PAYMENT', 'SEND_REMINDER', 'MARK_RESOLVED']),
}).strict()

async function authorize(permission: 'finance.read' | 'finance.write') {
  const tenant = await requireTenant()
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) return null
  await requirePermission(session.user.id, tenant.organizationId, permission)
  return tenant.organizationId
}

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const organizationId = await authorize('finance.read')
    if (!organizationId) return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })

    const status = req.nextUrl.searchParams.get('status') || 'ALL'
    if (!['ALL', 'FAILED', 'OVERDUE', 'PENDING'].includes(status)) {
      return Response.json({ error: 'Invalid status filter', code: 'VALIDATION_ERROR' }, { status: 400 })
    }

    const now = new Date()
    const data = await withTenantContext(organizationId, async (tx) => {
      const base: Prisma.InvoiceWhereInput = { organizationId, status: 'PENDING' }
      const hasFailure: Prisma.InvoiceWhereInput = { paymentAttempts: { some: { organizationId, domain: 'MEMBER_COMMERCE', status: 'FAILED' } } }
      const noFailure: Prisma.InvoiceWhereInput = { paymentAttempts: { none: { organizationId, domain: 'MEMBER_COMMERCE', status: 'FAILED' } } }
      const where: Prisma.InvoiceWhereInput = status === 'FAILED'
        ? { ...base, ...hasFailure }
        : status === 'OVERDUE'
          ? { ...base, dueAt: { lt: now }, ...noFailure }
          : status === 'PENDING'
            ? { ...base, OR: [{ dueAt: null }, { dueAt: { gte: now } }], ...noFailure }
            : base

      const [invoices, total, failedCount, overdueCount] = await Promise.all([
        tx.invoice.findMany({
          where,
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: {
            customerProfile: { select: { id: true, organizationId: true, fullName: true, phone: true, email: true } },
            paymentAttempts: {
              where: { organizationId, domain: 'MEMBER_COMMERCE', status: 'FAILED' },
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: { errorCode: true, errorMessage: true },
            },
          },
        }),
        tx.invoice.count({ where: base }),
        tx.invoice.count({ where: { ...base, ...hasFailure } }),
        tx.invoice.count({ where: { ...base, dueAt: { lt: now }, ...noFailure } }),
      ])

      const items = invoices.map((invoice) => {
        const failure = invoice.paymentAttempts[0]
        const customer = invoice.customerProfile?.organizationId === organizationId ? invoice.customerProfile : null
        const displayStatus = failure ? 'FAILED' : invoice.dueAt && invoice.dueAt < now ? 'OVERDUE' : 'PENDING'
        return {
          id: invoice.id,
          invoiceNumber: invoice.paymentCode || invoice.id,
          customerId: customer?.id ?? null,
          customerName: customer?.fullName ?? null,
          customerPhone: customer?.phone ?? null,
          customerEmail: customer?.email ?? null,
          amount: invoice.amount.toString(),
          currency: invoice.currency,
          status: displayStatus,
          createdAt: invoice.createdAt.toISOString(),
          dueAt: invoice.dueAt?.toISOString() ?? null,
          failureReason: failure?.errorMessage ?? failure?.errorCode ?? null,
        }
      })

      return {
        items,
        total: status === 'FAILED' ? failedCount : status === 'OVERDUE' ? overdueCount : status === 'PENDING' ? total - failedCount - overdueCount : total,
        summary: { failedCount, overdueCount, pendingCount: total - failedCount - overdueCount },
      }
    })

    return Response.json({ success: true, data })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const organizationId = await authorize('finance.write')
    if (!organizationId) return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    const body: unknown = await req.clone().json().catch(() => null)
    if (body && typeof body === 'object' && 'action' in body && body.action === 'SEND_REMINDER') return (await import('@/lib/invoice-reminder-api')).createInvoiceReminderRoute()(req)
    const parsed = actionSchema.parse(body)
    const invoice = await withTenantContext(organizationId, (tx) => tx.invoice.findFirst({
      where: { id: parsed.invoiceId, organizationId, status: 'PENDING' },
      select: { id: true },
    }))
    if (!invoice) return Response.json({ error: 'Pending invoice not found', code: 'NOT_FOUND' }, { status: 404 })

    if (parsed.action === 'MARK_RESOLVED') {
      return Response.json({
        error: 'Open the invoice and confirm the actual payment to create a payment ledger entry.',
        code: 'PAYMENT_CONFIRMATION_REQUIRED',
      }, { status: 409 })
    }
    return Response.json({
      error: parsed.action === 'RETRY_PAYMENT'
        ? 'No verified payment retry provider is configured for this action.'
        : 'No verified reminder delivery was performed.',
      code: 'ACTION_NOT_AVAILABLE',
    }, { status: 501 })
  } catch (err) {
    return handleApiError(err)
  }
}
