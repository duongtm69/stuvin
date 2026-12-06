import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions, ForbiddenError } from '@stuvin/auth'
import { createSearchService } from '@/lib/service-factory'
import { searchQuerySchema } from '@stuvin/search'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    const permissions = await getUserPermissions(session.user.id, webCtx.organizationId)
    if (permissions.length === 0) {
      throw new ForbiddenError('search.read')
    }

    const q = req.nextUrl.searchParams.get('q') || ''
    const limitParam = req.nextUrl.searchParams.get('limit')
    const typesParam = req.nextUrl.searchParams.get('types')

    if (!q.trim()) {
      return Response.json({ data: [] }, { status: 200 })
    }

    const validated = searchQuerySchema.parse({
      q,
      ...(limitParam ? { limit: limitParam } : {}),
      ...(typesParam ? { types: typesParam } : {}),
    })

    const service = createSearchService()
    const results = await service.search(webCtx.organizationId, validated.q, {
      limit: validated.limit,
      types: validated.types,
    })

    return Response.json({ data: results }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
