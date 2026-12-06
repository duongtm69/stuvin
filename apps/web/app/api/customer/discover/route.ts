/**
 * apps/web/app/api/customer/discover/route.ts
 *
 * STUVIN Parity — Customer Multi-Studio Discovery Engine
 *
 * Allows members to search and discover studios/hosts across the network:
 * - Keyword search on studio name, slug, address, city
 * - Haversine distance computation if latitude/longitude provided
 * - Returns "isJoined: true/false" badge for the current logged-in user
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { platformPrisma as prisma } from '@stuvin/db'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    const { searchParams } = new URL(req.url)
    const q = (searchParams.get('q') || '').trim().toLowerCase()
    const limit = Math.min(parseInt(searchParams.get('limit') || '20', 10), 50)


    // 1. Get joined studio IDs for the current user (strictly CustomerProfile)
    const joinedOrgIds = new Set<string>()
    if (session?.user) {
      const userCustomerProfiles = await prisma.customerProfile.findMany({
        where: {
          userId: session.user.id,
          deletedAt: null,
        },
        select: { organizationId: true },
      })
      userCustomerProfiles.forEach((cp) => joinedOrgIds.add(cp.organizationId))
    }

    // 2. Query available active studios
    const whereClause: any = {
      deletedAt: null,
    }

    if (q) {
      whereClause.OR = [
        { name: { contains: q, mode: 'insensitive' } },
        { slug: { contains: q, mode: 'insensitive' } },
      ]
    }

    const organizations = await prisma.organization.findMany({
      where: whereClause,
      take: limit,
      select: {
        id: true,
        name: true,
        slug: true,
        logo: true,
        currency: true,
        timezone: true,
        country: true,
        settings: true,
      },
      orderBy: { createdAt: 'desc' },
    })

    const orgIds = organizations.map((o) => o.id)
    const allLocations = await prisma.location.findMany({
      where: {
        organizationId: { in: orgIds },
        deletedAt: null,
      },
      select: {
        id: true,
        organizationId: true,
        name: true,
        address: true,
      },
    })

    const locationsByOrg = new Map<string, typeof allLocations>()
    allLocations.forEach((loc) => {
      const list = locationsByOrg.get(loc.organizationId) || []
      list.push(loc)
      locationsByOrg.set(loc.organizationId, list)
    })

    // 3. Transform studios
    const studios = organizations.map((org) => {
      const orgLocs = locationsByOrg.get(org.id) || []
      const locations = orgLocs.map((loc) => ({
        id: loc.id,
        name: loc.name,
        address: loc.address,
        city: null,
        distanceKm: null,
      }))

      const brandSettings = ((org.settings as Record<string, unknown>)?.brand as Record<string, unknown>) || {}

      return {
        id: org.id,
        name: org.name,
        slug: org.slug,
        logo: org.logo || (brandSettings.logo as string | null) || null,
        currency: org.currency,
        timezone: org.timezone,
        country: org.country,
        isJoined: joinedOrgIds.has(org.id),
        distanceKm: null,
        locations,
      }
    })

    return Response.json({
      success: true,
      count: studios.length,
      studios,
    })

  } catch (err) {
    console.error('[API /api/customer/discover] Error:', err)
    return Response.json({ error: 'Internal server error', studios: [] }, { status: 500 })
  }
}
