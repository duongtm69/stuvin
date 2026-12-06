/** Customer gift cards and purchasable gift card offerings. */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { platformPrisma as prisma } from '@stuvin/db'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const params = new URL(req.url).searchParams
    const requestedOrgId = params.get('organizationId')
      || req.headers.get('x-tenant-id')
      || req.headers.get('x-organization-id')
    const profiles = await prisma.customerProfile.findMany({
      where: { userId: session.user.id, deletedAt: null },
      select: { organizationId: true },
    })
    const allowedOrgIds = [...new Set(profiles.map((profile) => profile.organizationId))]
    if (requestedOrgId && !allowedOrgIds.includes(requestedOrgId)) {
      return Response.json({ error: 'Bạn không có quyền truy cập studio này' }, { status: 403 })
    }
    if (!requestedOrgId && allowedOrgIds.length > 1) {
      return Response.json({ error: 'Vui lòng chọn studio' }, { status: 400 })
    }
    const organizationId = requestedOrgId || allowedOrgIds[0]
    if (!organizationId) {
      return Response.json({ success: true, giftCardTiers: [] })
    }

    const organization = await prisma.organization.findFirst({
      where: { id: organizationId, deletedAt: null },
      select: { id: true, name: true },
    })
    if (!organization) {
      return Response.json({ error: 'Studio không tồn tại' }, { status: 404 })
    }

    const code = params.get('code')?.trim()
    if (code) {
      const card = await prisma.giftCard.findFirst({
        where: { organizationId, code: { equals: code, mode: 'insensitive' }, deletedAt: null },
        select: { code: true, currentBalance: true, currency: true, status: true, expiresAt: true },
      })
      if (!card) {
        return Response.json({ success: false, error: 'Mã quà tặng không tồn tại' }, { status: 404 })
      }
      const expired = card.expiresAt !== null && card.expiresAt <= new Date()
      return Response.json({
        success: true,
        giftCard: {
          code: card.code,
          balance: Number(card.currentBalance),
          currency: card.currency,
          status: expired ? 'EXPIRED' : card.status,
          expiresAt: card.expiresAt,
          issuerStudio: organization.name,
        },
      })
    }

    const now = new Date()
    const offerings = await prisma.offering.findMany({
      where: { organizationId, type: 'GIFT_CARD', status: 'ACTIVE', deletedAt: null },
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
      orderBy: { createdAt: 'desc' },
    })
    const giftCardTiers = offerings.flatMap((offering) => {
      const price = offering.prices[0]
      return price && Number(price.amount) > 0 ? [{
        id: offering.id,
        name: offering.name,
        description: offering.description,
        amount: Number(price.amount),
        currency: price.currency,
      }] : []
    })
    return Response.json({ success: true, giftCardTiers })
  } catch (err) {
    console.error('[API /api/customer/gift-cards GET] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}
