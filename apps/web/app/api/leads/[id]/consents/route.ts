import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createMarketingConsentService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { RecordMarketingConsentSchema } from '@stuvin/marketing'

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

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_marketing_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createMarketingConsentService(webCtx.organizationId)

    const [history, effective] = await Promise.all([
      service.getConsentHistory(ctx, 'LEAD', id),
      service.getEffectiveConsent(ctx, 'LEAD', id),
    ])

    return Response.json({
      data: {
        history,
        effective,
      },
    })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_marketing_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createMarketingConsentService(webCtx.organizationId)

    const body = await req.json()
    const parsed = RecordMarketingConsentSchema.parse({
      ...body,
      subjectType: 'LEAD',
      subjectId: id,
    })

    const record = await service.recordConsent(ctx, parsed)
    return Response.json({ data: record }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
