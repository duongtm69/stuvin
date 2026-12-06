import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createLeadService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'

async function buildCtx(organizationId: string) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const permissions = await getUserPermissions(session.user.id, organizationId)
  return {
    organizationId,
    userId: session.user.id,
    role: (session.user as { role?: string }).role ?? 'MEMBER',
    permissions,
  }
}

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_marketing_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createLeadService(webCtx.organizationId)

    const url = new URL(req.url)
    const email = url.searchParams.get('email') || undefined
    const phone = url.searchParams.get('phone') || undefined
    const excludeLeadId = url.searchParams.get('excludeLeadId') || undefined

    const suggestions = await service.getDuplicateSuggestions(ctx, { email, phone, excludeLeadId })
    return Response.json({ data: suggestions })
  } catch (err) {
    return handleApiError(err)
  }
}
