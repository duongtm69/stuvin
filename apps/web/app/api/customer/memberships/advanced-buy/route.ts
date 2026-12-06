/**
 * apps/web/app/api/customer/memberships/advanced-buy/route.ts
 *
 * DECOMMISSIONED (D06-FIND-06): Replaced by canonical catalog purchase API /api/customer/memberships/buy.
 * Preserves tenant check and returns HTTP 410 Gone (ENDPOINT_DECOMMISSIONED).
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { requireTenant } from '@/lib/tenant'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    const tenant = await requireTenant()
    const orgId = tenant.organizationId

    const body = await req.json().catch(() => ({}))
    const reqHeaders = await headers()
    const clientSuppliedOrgId =
      body.organizationId ||
      req.nextUrl.searchParams.get('organizationId') ||
      reqHeaders.get('x-organization-id') ||
      reqHeaders.get('x-tenant-id')

    if (clientSuppliedOrgId && clientSuppliedOrgId !== orgId) {
      return Response.json(
        {
          error: 'Cannot purchase memberships for a different tenant',
          code: 'CROSS_TENANT_FORBIDDEN',
        },
        { status: 403 },
      )
    }

    return Response.json(
      {
        error: 'This endpoint is decommissioned. Use /api/customer/memberships/buy instead.',
        code: 'ENDPOINT_DECOMMISSIONED',
        target: '/api/customer/memberships/buy',
      },
      { status: 410 },
    )
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Internal error'
    if (message.includes('Tenant context required')) {
      return Response.json({ error: message, code: 'TENANT_REQUIRED' }, { status: 400 })
    }
    console.error('[API /api/customer/memberships/advanced-buy] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}
