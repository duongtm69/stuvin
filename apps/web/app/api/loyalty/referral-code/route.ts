import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { createReferralService } from '@/lib/service-factory'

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

    const service = createReferralService()
    const code = await service.getOrCreateReferralCode(webCtx.organizationId, customerId)
    return Response.json({ data: code }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, webCtx.organizationId, 'customer.manage')

    const body = await req.json()
    const { customerId, customCode } = body
    if (!customerId) {
      return Response.json({ error: 'customerId is required' }, { status: 400 })
    }

    const service = createReferralService()
    const code = await service.getOrCreateReferralCode(webCtx.organizationId, customerId, customCode)
    return Response.json({ data: code }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
