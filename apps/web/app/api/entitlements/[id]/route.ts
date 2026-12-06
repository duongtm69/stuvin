import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createTenantDb } from '@stuvin/db'

async function buildCtx(organizationId: string) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const permissions = await getUserPermissions(session.user.id, organizationId)
  return {
    organizationId,
    userId: session.user.id,
    role: (session.user as { role?: string }).role ?? 'MEMBER',
    permissions,
  }
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await buildCtx(webCtx.organizationId)

    const { id } = await params
    const db = createTenantDb(webCtx.organizationId)

    const entitlement = await db.entitlement.findUnique({
      where: { id, organizationId: webCtx.organizationId, deletedAt: null },
      include: {
        offering: true,
        freezes: {
          orderBy: { createdAt: 'desc' },
        },
        ledgerEntries: {
          orderBy: { createdAt: 'desc' },
          take: 20,
        },
      },
    })

    if (!entitlement) {
      return Response.json({ error: 'Thẻ tập không tồn tại' }, { status: 404 })
    }

    // Resolve customer info
    const customerProfile = await db.customerProfile.findUnique({
      where: { id: entitlement.customerId },
      select: { id: true, fullName: true, avatarUrl: true, phone: true, email: true },
    })

    const resolvedStudent = customerProfile || {
      id: entitlement.customerId,
      fullName: 'Khách hàng',
      avatarUrl: null,
      phone: null,
      email: null,
    }

    return Response.json({
      data: {
        ...entitlement,
        student: resolvedStudent,
      },
    })
  } catch (err) {
    console.error('API Error in GET /api/entitlements/[id]:', err)
    return handleApiError(err)
  }
}
