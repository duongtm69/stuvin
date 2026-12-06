import { headers } from 'next/headers'
import { type NextRequest } from 'next/server'
import { z } from 'zod'
import { auth, requirePermission } from '@stuvin/auth'
import { Prisma, withTenantContext } from '@stuvin/db'
import { handleApiError } from '@/lib/api-response'
import { requireTenant } from '@/lib/tenant'

export const dynamic = 'force-dynamic'

const settingsSchema = z.object({
  welcomeMessage: z.string().max(500),
  primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
}).strict()

function record(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {}
}

async function authorize(permission: 'org.settings.read' | 'org.settings.write') {
  const tenant = await requireTenant()
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) return { tenant, userId: null }
  await requirePermission(session.user.id, tenant.organizationId, permission)
  return { tenant, userId: session.user.id }
}

export async function GET(): Promise<Response> {
  try {
    const { tenant, userId } = await authorize('org.settings.read')
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const data = await withTenantContext(tenant.organizationId, async (tx) => {
      const now = new Date()
      const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
      const [org, flag, accesses, checkouts, reviews, revenue] = await Promise.all([
        tx.organization.findUnique({
          where: { id: tenant.organizationId, deletedAt: null },
          select: { id: true, name: true, settings: true },
        }),
        tx.featureFlag.findUnique({
          where: { organizationId_key: { organizationId: tenant.organizationId, key: 'feature_customer_portal_enabled' } },
          select: { enabled: true },
        }),
        tx.customerPortalAccess.findMany({
          where: {
            organizationId: tenant.organizationId,
            status: 'ACTIVE',
            deletedAt: null,
            customerProfile: { status: 'ACTIVE', deletedAt: null },
          },
          select: { customerProfileId: true },
          distinct: ['customerProfileId'],
        }),
        tx.onlineCheckoutSession.count({
          where: { organizationId: tenant.organizationId, status: 'COMPLETED', completedAt: { gte: monthStart } },
        }),
        tx.classReview.aggregate({
          where: { organizationId: tenant.organizationId },
          _avg: { rating: true },
          _count: { rating: true },
        }),
        tx.onlineCheckoutSession.groupBy({
          by: ['currency'],
          where: { organizationId: tenant.organizationId, status: 'COMPLETED', completedAt: { gte: monthStart } },
          _sum: { totalAmount: true },
        }),
      ])
      if (!org) return null
      const settings = record(org.settings)
      const portal = record(settings.portal)
      const brand = record(settings.brand)
      return {
        id: org.id,
        name: org.name,
        enabled: flag?.enabled === true,
        welcomeMessage: typeof portal.welcomeMessage === 'string' ? portal.welcomeMessage : '',
        primaryColor: typeof brand.primaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(brand.primaryColor)
          ? brand.primaryColor : '#4F46E5',
        metrics: {
          activeCustomers: accesses.length,
          completedCheckoutsThisMonth: checkouts,
          averageClassRating: reviews._avg.rating,
          classReviewCount: reviews._count.rating,
          completedCheckoutRevenueThisMonth: revenue.map((row) => ({
            currency: row.currency,
            amount: row._sum.totalAmount?.toString() ?? '0',
          })),
        },
      }
    })
    if (!data) return Response.json({ error: 'Organization not found' }, { status: 404 })
    return Response.json({ data })
  } catch (error) {
    return handleApiError(error)
  }
}

export async function PATCH(request: NextRequest): Promise<Response> {
  try {
    const { tenant, userId } = await authorize('org.settings.write')
    if (!userId) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const input = settingsSchema.parse(await request.json())
    const data = await withTenantContext(tenant.organizationId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${tenant.organizationId} FOR UPDATE`
      const org = await tx.organization.findUnique({
        where: { id: tenant.organizationId, deletedAt: null },
        select: { settings: true },
      })
      if (!org) return null
      const settings = record(org.settings)
      const nextSettings: Prisma.InputJsonObject = {
        ...settings,
        portal: { ...record(settings.portal), welcomeMessage: input.welcomeMessage },
        brand: { ...record(settings.brand), primaryColor: input.primaryColor },
      }
      await tx.organization.update({
        where: { id: tenant.organizationId },
        data: { settings: nextSettings },
      })
      return input
    })
    if (!data) return Response.json({ error: 'Organization not found' }, { status: 404 })
    return Response.json({ data })
  } catch (error) {
    return handleApiError(error)
  }
}
