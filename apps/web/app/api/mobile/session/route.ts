import type { NextRequest } from 'next/server'
import { auth } from '@stuvin/auth'
import { prisma, platformPrisma, withTenantContext } from '@stuvin/db'

export const dynamic = 'force-dynamic'

/** Native session renewal uses the same Better Auth authority and revocation as Web. */
export async function GET(request: NextRequest): Promise<Response> {
  try {
    const url = new URL('/api/auth/get-session', process.env.BETTER_AUTH_URL ?? request.url)
    const authority = await auth.handler(new Request(url, { headers: request.headers }))
    if (!authority.ok) return Response.json({ error: 'Session unavailable' }, { status: authority.status, headers: { 'cache-control': 'no-store' } })
    const session = await authority.json() as { session?: { id?: string }; user?: { id: string; email: string; name: string } } | null
    if (!session?.user || !session.session?.id) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: { 'cache-control': 'no-store' } })
    const enabledUser = await prisma.user.findFirst({ where: { id: session.user.id, disabledAt: null }, select: { id: true } })
    if (!enabledUser) return Response.json({ error: 'Unauthorized' }, { status: 401, headers: { 'cache-control': 'no-store' } })
    // Privileged lookup contains only boundary IDs. Every membership is rechecked
    // and its data read under the app role and tenant RLS.
    const links = await platformPrisma.customerProfile.findMany({ where: { userId: session.user.id, deletedAt: null, status: { not: 'ARCHIVED' }, organization: { deletedAt: null } }, select: { organizationId: true }, distinct: ['organizationId'] })
    const memberships = (await Promise.all(links.map(link => withTenantContext(link.organizationId, async tx => {
      const member = await tx.customerProfile.findFirst({ where: { organizationId: link.organizationId, userId: session.user!.id, deletedAt: null, status: { not: 'ARCHIVED' } }, select: { id: true } })
      if (!member) return null
      const studio = await tx.organization.findFirst({ where: { id: link.organizationId, deletedAt: null }, select: { id: true, name: true, slug: true } })
      if (!studio) return null
      const featureFlags = await tx.featureFlag.findMany({ where: { organizationId: studio.id }, select: { key: true, enabled: true } })
      return { ...studio, role: 'MEMBER', featureFlags: Object.fromEntries(featureFlags.map(flag => [flag.key, flag.enabled])) }
    })))).filter(row => row !== null).sort((a, b) => a.id.localeCompare(b.id))
    const headers = new Headers({ 'cache-control': 'no-store' })
    for (const cookie of authority.headers.getSetCookie()) headers.append('set-cookie', cookie)
    return Response.json({ session: { id: session.session.id }, user: { id: session.user.id, name: session.user.name, email: session.user.email }, memberships }, { headers })
  } catch {
    return Response.json({ error: 'Session unavailable' }, { status: 503, headers: { 'cache-control': 'no-store' } })
  }
}
