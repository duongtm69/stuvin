import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, auth } from '@stuvin/auth'
import { createClassService } from '@/lib/service-factory'

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const { id } = await params
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions: [] as string[],
    }
    
    for (const key of ['student.read', 'class.read']) {
      await requirePermission(ctx.userId, ctx.organizationId, key)
    }
    
    const service = createClassService(ctx.userId, ctx.organizationId)
    const enrollments = await service.getEnrollmentsByStudent(ctx, id)
    
    return Response.json({ data: enrollments })
  } catch (err) {
    return handleApiError(err)
  }
}
