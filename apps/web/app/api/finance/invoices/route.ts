/**
 * GET /api/finance/invoices  — list invoices for organization
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, paginated, stripUndefined } from '@/lib/api-response'
import { requirePermission, auth } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { createFinanceService } from '@/lib/service-factory'
import { z } from 'zod'
import type { ListInvoicesInput } from '@stuvin/finance'

const listInvoicesSchema = z.object({
  status: z.enum(['PENDING', 'PAID', 'CANCELLED', 'REFUNDED', 'FAILED', 'OVERDUE']).optional(),
  search: z.string().trim().max(100).optional(),
  studentId: z.string().optional(),
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
})

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions: [] as string[],
    }
    const parsed = listInvoicesSchema.parse(Object.fromEntries(req.nextUrl.searchParams))
    const input = stripUndefined(parsed) as ListInvoicesInput
    const result = await withTenantContext(ctx.organizationId, async tx => {
      await requirePermission(ctx.userId, ctx.organizationId, 'finance.read', tx)
      return createFinanceService(ctx.organizationId, tx).listInvoices(ctx, input)
    })
    const response = paginated(result.items, result.total, input.page ?? 1, input.pageSize ?? 20)
    response.headers.set('Cache-Control', 'private, no-store')
    return response
  } catch (err) {
    return handleApiError(err)
  }
}

export { createManualInvoice as POST } from '@/lib/manual-invoice-api'
