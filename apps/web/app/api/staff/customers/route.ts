import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { auth, requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'

export const dynamic = 'force-dynamic'

export async function GET(request: NextRequest) {
  try {
    const tenant = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }
    await requirePermission(session.user.id, tenant.organizationId, 'customer.read')

    const params = request.nextUrl.searchParams
    const search = params.get('search')?.trim().slice(0, 100) ?? ''
    const rawPage = Number(params.get('page') ?? 1)
    const page = Number.isSafeInteger(rawPage) && rawPage > 0 ? rawPage : 1
    const pageSize = 20
    const now = new Date()

    const result = await withTenantContext(tenant.organizationId, async (tx) => {
      const where = {
        organizationId: tenant.organizationId,
        deletedAt: null,
        ...(search ? {
          OR: [
            { fullName: { contains: search, mode: 'insensitive' as const } },
            { phone: { contains: search } },
            { email: { contains: search, mode: 'insensitive' as const } },
          ],
        } : {}),
      }

      const [customers, total] = await Promise.all([
        tx.customerProfile.findMany({
          where,
          select: {
            id: true,
            fullName: true,
            phone: true,
            email: true,
            status: true,
            entitlements: {
              where: {
                organizationId: tenant.organizationId,
                deletedAt: null,
                status: { in: ['TRIAL', 'ACTIVE', 'FROZEN', 'PAUSED'] },
                AND: [
                  { OR: [{ validFrom: null }, { validFrom: { lte: now } }] },
                  { OR: [{ validUntil: null }, { validUntil: { gte: now } }] },
                ],
              },
              orderBy: { createdAt: 'desc' },
              take: 1,
              select: {
                status: true,
                remainingCredits: true,
                offering: { select: { organizationId: true, name: true } },
              },
            },
          },
          orderBy: [{ fullName: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        tx.customerProfile.count({ where }),
      ])

      return {
        items: customers.map(({ entitlements, ...customer }) => ({
          ...customer,
          passName: entitlements[0]?.offering.organizationId === tenant.organizationId
            ? entitlements[0].offering.name : null,
          passStatus: entitlements[0]?.status ?? null,
          remainingCredits: entitlements[0]?.remainingCredits ?? null,
        })),
        total,
        page,
        totalPages: Math.ceil(total / pageSize),
      }
    })

    return NextResponse.json(result)
  } catch (error) {
    return handleApiError(error)
  }
}
