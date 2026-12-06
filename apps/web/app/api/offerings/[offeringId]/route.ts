import { requireOfferingWriteScope } from '@/lib/offering-write-scope'
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { OfferingCatalogService } from '@stuvin/offering'
import { createOfferingService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'

async function buildCtx(organizationId: string) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const permissions = await getUserPermissions(session.user.id, organizationId)
  return {
    organizationId,
    userId: session.user.id,
    sessionId: session.session.id,
    role: (session.user as { role?: string }).role ?? 'MEMBER',
    permissions,
  }
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ offeringId: string }> }
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_offerings_enabled')
    const ctx = await buildCtx(webCtx.organizationId)

    const { offeringId } = await params
    const service = createOfferingService(webCtx.organizationId)
    const offering = await service.getOfferingById(ctx, offeringId)

    if (!offering) return Response.json({ error: 'Not found' }, { status: 404 })
    return Response.json({ data: offering })
  } catch (err) {
    return handleApiError(err)
  }
}


export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ offeringId: string }> }
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_offerings_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    requireOfferingWriteScope(req, ctx)

    const { offeringId } = await params
    const body: unknown = await req.json()
    const offering = await new OfferingCatalogService().update(ctx, offeringId, body)
    return Response.json({ data: offering })
  } catch (err) {
    return handleApiError(err)
  }
}

export const PATCH = PUT

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ offeringId: string }> }
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_offerings_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    requireOfferingWriteScope(req, ctx)

    const { offeringId } = await params
    const body = await req.json() as { expectedVersion?: number }
    await new OfferingCatalogService().update(ctx, offeringId, { expectedVersion: body.expectedVersion, status: 'ARCHIVED' })

    return Response.json({ success: true })
  } catch (err) {
    return handleApiError(err)
  }
}
