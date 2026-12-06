/**
 * apps/web/app/api/customer/payments/route.ts
 *
 * Returns billing history, invoices, and payments for the authenticated customer.
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { platformPrisma as prisma } from '@stuvin/db'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', invoices: [] }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const orgId = searchParams.get('organizationId') || req.headers.get('x-organization-id') || undefined

    // 1. Resolve customer's enrolled organizations (strictly non-deleted CustomerProfile)
    const customerProfiles = await prisma.customerProfile.findMany({
      where: {
        userId: session.user.id,
        deletedAt: null,
      },
      select: { id: true, organizationId: true },
    })

    const enrolledOrgIds = Array.from(new Set(customerProfiles.map((cp) => cp.organizationId)))

    if (orgId && !enrolledOrgIds.includes(orgId)) {
      return Response.json(
        { error: 'Bạn không có quyền truy cập studio này', code: 'STUDIO_ACCESS_DENIED', invoices: [] },
        { status: 403 },
      )
    }

    const baseProfileIds = customerProfiles
      .filter((cp) => !orgId || cp.organizationId === orgId)
      .map((cp) => cp.id)

    const relationships = await prisma.customerRelationship.findMany({
      where: {
        customerId: { in: baseProfileIds },
        ...(orgId ? { organizationId: orgId } : {}),
        relationshipType: { in: ['PARENT', 'GUARDIAN'] },
        status: 'ACTIVE',
        deletedAt: null,
      },
      select: { relatedCustomerId: true },
    })
    const customerProfileIds = Array.from(
      new Set([...baseProfileIds, ...relationships.map((r) => r.relatedCustomerId)])
    )

    const invoices = await prisma.invoice.findMany({
      where: {
        ...(orgId ? { organizationId: orgId } : {}),
        customerProfileId: { in: customerProfileIds },
      },
      include: {
        payments: true,
      },
      orderBy: { createdAt: 'desc' },
      take: 50,
    })

    return Response.json({
      success: true,
      invoices: invoices.map((inv) => ({
        id: inv.id,
        amount: Number(inv.amount),
        currency: inv.currency,
        status: inv.status,
        dueAt: inv.dueAt,
        paidAt: inv.paidAt,
        createdAt: inv.createdAt,
        paymentMethod: inv.payments[0]?.provider || 'VIETQR',
      })),
    })
  } catch (err) {
    console.error('[API /api/customer/payments] Error:', err)
    return Response.json({ error: 'Internal server error', invoices: [] }, { status: 500 })
  }
}
