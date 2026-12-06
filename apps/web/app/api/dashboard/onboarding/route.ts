import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { createOrganizationService } from '@/lib/service-factory'
import { handleApiError } from '@/lib/api-response'

export const dynamic = 'force-dynamic'

export async function POST(request: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'org.settings.write')

    const body = await request.json()
    const service = createOrganizationService()
    const updatedOnboarding = await service.updateOnboardingSettings(
      tenantCtx.organizationId,
      body,
    )

    if (!updatedOnboarding) {
      return NextResponse.json({ error: 'Organization not found', code: 'ORGANIZATION_NOT_FOUND' }, { status: 404 })
    }

    return NextResponse.json({ success: true, onboarding: updatedOnboarding }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

