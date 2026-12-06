import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, getUserPermissions, requirePermission } from '@stuvin/auth'
import { createEntitlementService } from '@/lib/service-factory'
import { withTenantContext } from '@stuvin/db'
import { z } from 'zod'

const provisionSchema = z.object({
  customerId: z.string(),
  offeringId: z.string(),
  invoiceId: z.string().optional(),
  initialCredits: z.number().int().optional(),
  validFrom: z.string().datetime().optional(),
  validUntil: z.string().datetime().optional(),
  sourceId: z.string().default('manual_grant'),
  idempotencyKey: z.string().default(() => `grant_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`),
  payload: z.record(z.unknown()).optional(),
})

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

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const ctx = await buildCtx(webCtx.organizationId) // Auth & Permissions
    await requirePermission(ctx.userId, webCtx.organizationId, 'membership.read')

    const { searchParams } = new URL(req.url)
    const status = searchParams.get('status') || 'ACTIVE'
    const studentId = searchParams.get('studentId')
    const offeringType = searchParams.get('offeringType')
    const search = searchParams.get('search')?.trim() || ''
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10))
    const limit = Math.max(1, Math.min(100, parseInt(searchParams.get('limit') || '20', 10)))

    const now = new Date()

    return await withTenantContext(webCtx.organizationId, async (db) => {

    // 1. Resolve matching customer IDs if search query provided
    let matchingCustomerIds: string[] | null = null
    if (search) {
      const matchingProfiles = await db.customerProfile.findMany({
        where: {
          organizationId: webCtx.organizationId,
          OR: [
            { fullName: { contains: search, mode: 'insensitive' } },
            { email: { contains: search, mode: 'insensitive' } },
            { phone: { contains: search, mode: 'insensitive' } },
          ],
        },
        select: { id: true },
      })

      matchingCustomerIds = Array.from(
        new Set(matchingProfiles.map((p: { id: string }) => p.id))
      )
    }

    // 2. Build Where clause for Status & Validity
    let statusFilter = {}
    if (status === 'ACTIVE') {
      statusFilter = {
        status: 'ACTIVE',
        OR: [{ validUntil: null }, { validUntil: { gt: now } }],
      }
    } else if (status === 'PAUSED') {
      statusFilter = {
        status: 'PAUSED',
      }
    } else if (status === 'EXPIRED') {
      statusFilter = {
        OR: [
          { status: 'EXPIRED' },
          { status: 'ACTIVE', validUntil: { lte: now } },
        ],
      }
    } else if (status && status !== 'ALL') {
      statusFilter = { status }
    }

    // 3. Build Offering Filter
    const offeringFilter =
      offeringType && offeringType !== 'ALL'
        ? { offering: { type: offeringType as never } }
        : {}

    // 4. Combine all where filters
    const where = {
      organizationId: webCtx.organizationId,
      deletedAt: null,
      ...statusFilter,
      ...offeringFilter,
      ...(studentId ? { customerId: studentId } : {}),
      ...(matchingCustomerIds !== null ? { customerId: { in: matchingCustomerIds } } : {}),
    }

    // 5. Query data and tab counts in parallel
    const [total, entitlements, activeCount, pausedCount, expiredCount] = await Promise.all([
      db.entitlement.count({ where }),
      db.entitlement.findMany({
        where,
        include: {
          offering: {
            select: { id: true, name: true, type: true, description: true },
          },
          freezes: {
            where: { status: 'ACTIVE' },
            take: 1,
            orderBy: { createdAt: 'desc' },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      db.entitlement.count({
        where: {
          organizationId: webCtx.organizationId,
          deletedAt: null,
          status: 'ACTIVE',
          OR: [{ validUntil: null }, { validUntil: { gt: now } }],
        },
      }),
      db.entitlement.count({
        where: {
          organizationId: webCtx.organizationId,
          deletedAt: null,
          status: 'PAUSED',
        },
      }),
      db.entitlement.count({
        where: {
          organizationId: webCtx.organizationId,
          deletedAt: null,
          OR: [
            { status: 'EXPIRED' },
            { status: 'ACTIVE', validUntil: { lte: now } },
          ],
        },
      }),
    ])

    // 6. Batch fetch CustomerProfile info for all customerIds
    const customerIds = Array.from(new Set(entitlements.map((e) => e.customerId)))
    const customerProfiles =
      customerIds.length > 0
        ? await db.customerProfile.findMany({
            where: { organizationId: webCtx.organizationId, id: { in: customerIds } },
            select: { id: true, fullName: true, avatarUrl: true, phone: true, email: true },
          })
        : []

    const profileMap = new Map<
      string,
      { id: string; fullName: string; avatarUrl: string | null; phone: string | null; email: string | null }
    >()
    for (const cp of customerProfiles) {
      profileMap.set(cp.id, cp)
    }

    const items = entitlements.map((e) => ({
      ...e,
      student: profileMap.get(e.customerId) || {
        id: e.customerId,
        fullName: 'Học viên',
        avatarUrl: null,
        phone: null,
        email: null,
      },
    }))

      return Response.json({
        data: items,
        total,
        page,
        limit,
        totalPages: Math.max(1, Math.ceil(total / limit)),
        counts: {
          active: activeCount,
          paused: pausedCount,
          expired: expiredCount,
        },
      })
    })
  } catch (err) {
    console.error('API Error in GET /api/entitlements:', err)
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const ctx = await buildCtx(webCtx.organizationId) // Auth & Permissions
    await requirePermission(ctx.userId, webCtx.organizationId, 'membership.write')

    const body = await req.json()
    const parsed = provisionSchema.parse(body)

    const result = await withTenantContext(webCtx.organizationId, async (tx) => {
      const service = createEntitlementService(webCtx.organizationId, tx)
      return await service.provisionEntitlement({
        organizationId: webCtx.organizationId,
        customerId: parsed.customerId,
        offeringId: parsed.offeringId,
        sourceId: parsed.sourceId,
        idempotencyKey: parsed.idempotencyKey,
        ...(parsed.invoiceId && { invoiceId: parsed.invoiceId }),
        ...(parsed.initialCredits !== undefined && { initialCredits: parsed.initialCredits }),
        ...(parsed.validFrom && { validFrom: new Date(parsed.validFrom) }),
        ...(parsed.validUntil && { validUntil: new Date(parsed.validUntil) }),
        ...(parsed.payload && { payload: parsed.payload }),
      })
    })

    return Response.json({ data: result }, { status: 201 })
  } catch (err) {
    console.error('API Error in POST /api/entitlements:', err)
    return handleApiError(err)
  }
}
