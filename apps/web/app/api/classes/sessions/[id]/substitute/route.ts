import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createPayrollService } from '@/lib/service-factory'

const substituteSchema = z.object({
  substituteInstructorId: z.string().nullable().optional(),
  substituteInstructorProfileId: z.string().nullable().optional(),
  substituteTeacherId: z.string().nullable().optional(),
  reason: z.string().max(255).optional(),
}).refine(
  (data) =>
    data.substituteInstructorId !== undefined ||
    data.substituteInstructorProfileId !== undefined ||
    data.substituteTeacherId !== undefined,
  {
    message: 'substituteInstructorProfileId or substituteInstructorId is required',
  },
)

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })

    const userPermissions = await getUserPermissions(session.user.id, webCtx.organizationId)
    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      role: (session.user as { role?: string }).role ?? 'MEMBER',
      permissions: userPermissions,
    }

    const { id } = await params
    const body = await req.json()
    const parsed = substituteSchema.parse(body)

    const payrollService = createPayrollService(webCtx.organizationId)
    const resolvedSubstituteId =
      parsed.substituteInstructorProfileId ??
      parsed.substituteInstructorId ??
      parsed.substituteTeacherId ??
      null

    const result = await payrollService.substituteInstructorAndRecalculate(
      ctx,
      id,
      {
        substituteInstructorProfileId: resolvedSubstituteId,
        substituteTeacherId: resolvedSubstituteId,
        reason: parsed.reason,
      },
      ctx.userId
    )

    return Response.json({ data: result }, { status: 200 })
  } catch (error: unknown) {
    return handleApiError(error)
  }
}
