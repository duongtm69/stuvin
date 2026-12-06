import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { createAiService } from '@/lib/service-factory'
import { generateMarketingCopySchema } from '@stuvin/ai'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, webCtx.organizationId, 'marketing.write')

    const body = await req.json().catch(() => ({}))
    const validated = generateMarketingCopySchema.parse(body)

    const service = createAiService()
    const copy = await service.generateMarketingCopy(webCtx.organizationId, validated)

    return Response.json({ data: copy }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
