import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { prisma } from '@stuvin/db'

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', memberships: [] }, { status: 401 })
    }

    const memberships = await prisma.membership.findMany({
      where: {
        userId: session.user.id,
        deletedAt: null,
      },
      select: {
        role: true,
        organization: {
          select: {
            id: true,
            name: true,
            slug: true,
            timezone: true,
            planTier: true,
          },
        },
      },
    })

    const staffOrgIds = new Set(memberships.map((m) => m.organization.id))

    // Query customer profiles for this user/email to find studios where they are a member/student
    const customerProfiles = await prisma.customerProfile.findMany({
      where: {
        OR: [
          { userId: session.user.id },
          ...(session.user.email ? [{ email: session.user.email }] : []),
        ],
        deletedAt: null,
      },
      select: {
        organizationId: true,
      },
    })

    const customerOrgIds = Array.from(new Set(customerProfiles.map((c) => c.organizationId)))
    const missingOrgIds = customerOrgIds.filter((id) => !staffOrgIds.has(id))

    const customerOrgs = missingOrgIds.length > 0
      ? await prisma.organization.findMany({
          where: {
            id: { in: missingOrgIds },
            deletedAt: null,
          },
          select: {
            id: true,
            name: true,
            slug: true,
            timezone: true,
            planTier: true,
          },
        })
      : []

    const formattedStaffOrgs = memberships.map((m) => ({
      id: m.organization.id,
      name: m.organization.name,
      slug: m.organization.slug,
      timezone: m.organization.timezone,
      planTier: m.organization.planTier,
      role: m.role,
    }))

    const formattedCustomerOrgs = customerOrgs.map((org) => ({
      id: org.id,
      name: org.name,
      slug: org.slug,
      timezone: org.timezone,
      planTier: org.planTier,
      role: 'CUSTOMER',
    }))

    return Response.json({
      userId: session.user.id,
      memberships: [...formattedStaffOrgs, ...formattedCustomerOrgs],
    })
  } catch (err) {
    console.error('[API /api/auth/memberships] Error fetching memberships:', err)
    return Response.json({ error: 'Internal server error', memberships: [] }, { status: 500 })
  }
}
