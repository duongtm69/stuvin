import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { handleApiError } from '@/lib/api-response'
import { createCustomDomainService } from '@/lib/service-factory'
import { z } from 'zod'

const AddDomainSchema = z.object({
  domain: z.string().min(3).max(255),
})

export const dynamic = 'force-dynamic'

export async function GET(_request: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'org.settings.read')

    const customDomainService = createCustomDomainService()
    const domains = await customDomainService.listDomains(tenantCtx.organizationId)
    return NextResponse.json({ data: domains }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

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
    const parsed = AddDomainSchema.parse(body)

    const customDomainService = createCustomDomainService()
    const domain = await customDomainService.addDomain(tenantCtx.organizationId, parsed.domain)
    return NextResponse.json({ data: domain }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
