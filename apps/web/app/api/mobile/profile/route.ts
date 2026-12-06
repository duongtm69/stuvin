import type { NextRequest } from 'next/server'
import { auth } from '@stuvin/auth'
import { getTenantContext } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { readNativeProfile } from '@/lib/native-profile'

export const dynamic = 'force-dynamic'
export async function GET(request: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: request.headers })
    if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const tenant = await getTenantContext()
    return Response.json({ success: true, data: await readNativeProfile(session.user.id, tenant?.organizationId) }, { headers: { 'cache-control': 'private, no-store' } })
  } catch (error) { return handleApiError(error) }
}
