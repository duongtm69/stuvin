import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { createLoyaltyService } from '@/lib/service-factory'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, webCtx.organizationId, 'customer.read')

    const customerId = req.nextUrl.searchParams.get('customerId')
    if (!customerId) {
      return Response.json({ error: 'customerId query parameter is required' }, { status: 400 })
    }

    const limit = req.nextUrl.searchParams.get('limit') ? parseInt(req.nextUrl.searchParams.get('limit')!, 10) : 50
    const cursor = req.nextUrl.searchParams.get('cursor')

    const options: { limit: number; cursor?: string } = { limit }
    if (cursor) {
      options.cursor = cursor
    }

    const service = createLoyaltyService()
    const transactions = await service.listTransactions(webCtx.organizationId, customerId, options)
    return Response.json({ data: transactions }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
