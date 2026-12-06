/** Customer-facing retail catalog, scoped to the authenticated studio membership. */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { platformPrisma as prisma } from '@stuvin/db'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', products: [] }, { status: 401 })
    }

    const requestedOrgId = new URL(req.url).searchParams.get('organizationId')
      || req.headers.get('x-tenant-id')
      || req.headers.get('x-organization-id')
    const profiles = await prisma.customerProfile.findMany({
      where: { userId: session.user.id, deletedAt: null },
      select: { organizationId: true },
    })
    const allowedOrgIds = [...new Set(profiles.map((profile) => profile.organizationId))]
    if (requestedOrgId && !allowedOrgIds.includes(requestedOrgId)) {
      return Response.json({ error: 'Bạn không có quyền truy cập studio này', products: [] }, { status: 403 })
    }
    if (!requestedOrgId && allowedOrgIds.length > 1) {
      return Response.json({ error: 'Vui lòng chọn studio', products: [] }, { status: 400 })
    }
    const organizationId = requestedOrgId || allowedOrgIds[0]
    if (!organizationId) {
      return Response.json({ success: true, products: [] })
    }

    const organization = await prisma.organization.findFirst({
      where: { id: organizationId, deletedAt: null },
      select: { id: true },
    })
    if (!organization) {
      return Response.json({ error: 'Studio không tồn tại', products: [] }, { status: 404 })
    }

    const now = new Date()
    const items = await prisma.inventoryItem.findMany({
      where: {
        organizationId,
        status: 'ACTIVE',
        deletedAt: null,
        displayInOnlineStore: true,
        offering: {
          organizationId,
          type: 'RETAIL_PRODUCT',
          status: 'ACTIVE',
          deletedAt: null,
        },
      },
      include: {
        offering: {
          include: {
            prices: {
              where: {
                organizationId,
                status: 'ACTIVE',
                deletedAt: null,
                effectiveFrom: { lte: now },
                OR: [{ effectiveTo: null }, { effectiveTo: { gt: now } }],
              },
              orderBy: { effectiveFrom: 'desc' },
              take: 1,
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    })

    const byOffering = new Map<string, {
      id: string; name: string; description: string | null; price: number;
      currency: string; category: string | null; inStock: boolean;
      image: string | null; availableQuantity: number
    }>()
    for (const item of items) {
      const offering = item.offering
      const price = offering?.prices[0]
      if (!offering || !price || Number(price.amount) < 0) continue

      const existing = byOffering.get(offering.id)
      if (existing) {
        existing.availableQuantity += Math.max(0, item.currentStock)
        existing.inStock ||= item.currentStock > 0 || item.allowBackorder
        continue
      }
      byOffering.set(offering.id, {
        id: offering.id,
        name: offering.name,
        description: offering.description,
        price: Number(price.amount),
        currency: price.currency,
        category: item.category,
        inStock: item.currentStock > 0 || item.allowBackorder,
        image: item.imageUrl,
        availableQuantity: Math.max(0, item.currentStock),
      })
    }

    return Response.json({ success: true, products: [...byOffering.values()] })
  } catch (err) {
    console.error('[API /api/customer/products GET] Error:', err)
    return Response.json({ error: 'Internal server error', products: [] }, { status: 500 })
  }
}
