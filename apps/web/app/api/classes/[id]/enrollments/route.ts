/**
 * GET  /api/classes/:id/enrollments  — list enrollments for a class
 * POST /api/classes/:id/enrollments  — enroll a student in a class
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, stripUndefined } from '@/lib/api-response'
import { requirePermission, auth } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { createClassService } from '@/lib/service-factory'
import { z } from 'zod'
import type { CreateEnrollmentInput } from '@stuvin/class'

const enrollStudentBodySchema = z.object({
  customerProfileId: z.string().optional(),
  studentId: z.string().optional(),
  classSessionId: z.string().optional(),
  entitlementId: z.string().optional(),
  notes: z.string().optional(),
}).refine((data) => !!(data.customerProfileId || data.studentId), {
  message: 'customerProfileId is required',
})

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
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
    const enrollments = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createClassService(ctx.userId, ctx.organizationId, tx)
      return service.getEnrollmentsByClass(ctx, id)
    })

    return Response.json({ data: enrollments })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id: classScheduleId } = await params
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
    const body = await req.json() as unknown
    const parsedBody = enrollStudentBodySchema.parse(body)
    const bodyInput = stripUndefined(parsedBody)
    const effectiveCustomerId = bodyInput.customerProfileId ?? bodyInput.studentId!
    const input: CreateEnrollmentInput = {
      classScheduleId,
      customerProfileId: effectiveCustomerId,
      studentId: effectiveCustomerId,
      ...(bodyInput.classSessionId ? { classSessionId: bodyInput.classSessionId } : {}),
      ...(bodyInput.entitlementId ? { entitlementId: bodyInput.entitlementId } : {}),
      ...(bodyInput.notes !== undefined ? { notes: bodyInput.notes } : {}),
    }
    const enrollment = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createClassService(ctx.userId, ctx.organizationId, tx)
      return service.enrollStudent(ctx, input)
    })
    return Response.json({ data: enrollment }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
