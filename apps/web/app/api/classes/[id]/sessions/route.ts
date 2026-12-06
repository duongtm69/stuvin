import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, stripUndefined } from '@/lib/api-response'
import { requirePermission, auth } from '@stuvin/auth'
import { createClassService } from '@/lib/service-factory'
import { createClassSessionSchema } from '@stuvin/class'
import type { CreateClassSessionInput } from '@stuvin/class'
import { withTenantContext } from '@stuvin/db'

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
    
    await requirePermission(ctx.userId, ctx.organizationId, 'class.read')
    
    const enrichedSessions = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createClassService(ctx.userId, ctx.organizationId, tx)
      const sessions = await service.listSessions(ctx, id)

      // Fetch parent ClassSchedule details
      const classSchedule = await tx.classSchedule.findFirst({
        where: { id, organizationId: ctx.organizationId, deletedAt: null },
        select: { name: true, instructorProfileId: true },
      })

      // Batch fetch instructor names for effective instructors
      const instructorIds = [...new Set(
        sessions
          .map((s) => (s as any).overrideInstructorProfileId ?? (s as any).overrideTeacherId ?? classSchedule?.instructorProfileId)
          .filter(Boolean) as string[]
      )]

      const instructors = instructorIds.length > 0
        ? await tx.instructorProfile.findMany({
            where: { id: { in: instructorIds }, organizationId: ctx.organizationId },
            include: { staffProfile: true },
          })
        : []
      const instructorMap = new Map(instructors.map((i) => [i.id, i.staffProfile?.fullName ?? 'Huấn luyện viên']))

      return sessions.map((s) => {
        const effId = (s as any).overrideInstructorProfileId ?? (s as any).overrideTeacherId ?? classSchedule?.instructorProfileId
        const teacherName = effId ? (instructorMap.get(effId) ?? 'Chưa phân công') : 'Chưa phân công'
        return {
          ...s,
          className: classSchedule?.name ?? 'Lớp học',
          teacherName,
        }
      })
    })
    
    return Response.json({ data: enrichedSessions })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(
  req: NextRequest,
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
    
    await requirePermission(ctx.userId, ctx.organizationId, 'class.write')
    
    const json = await req.json()
    const parsed = createClassSessionSchema.parse({ ...json, classScheduleId: id })
    const input = stripUndefined(parsed) as CreateClassSessionInput
    
    const classSession = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createClassService(ctx.userId, ctx.organizationId, tx)
      return service.createSession(ctx, input)
    })
    
    return Response.json({ data: classSession }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
