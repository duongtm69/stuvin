/**
 * apps/web/app/api/organization/team/invite/route.ts
 *
 * STUVIN P1.3-D — Team Invitation Engine (Canonicalized to @stuvin/auth)
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import {
  auth,
  normalizeStudioRole,
  requirePermission,
  getUserPermissions,
  ForbiddenError,
  createInvitation,
  requireQuota,
  incrementUsage,
  QuotaExceededError,
} from '@stuvin/auth'
import { prisma, withTenantContext } from '@stuvin/db'
import { requireTenant } from '@/lib/tenant'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED', invitations: [] }, { status: 401 })
    }

    const tenant = await requireTenant()
    const orgId = tenant.organizationId

    const { searchParams } = new URL(req.url)
    const clientSuppliedOrgId = searchParams.get('organizationId') || req.headers.get('x-organization-id') || req.headers.get('x-tenant-id')
    if (clientSuppliedOrgId && clientSuppliedOrgId !== orgId) {
      return Response.json(
        { error: 'Cannot access invitations for a different tenant', code: 'CROSS_TENANT_FORBIDDEN', invitations: [] },
        { status: 403 },
      )
    }

    // Require team.read or team.manage permission within this specific organization
    await requirePermission(session.user.id, orgId, 'team.read')

    // Query canonical invitations
    const canonicalInvites = await withTenantContext(orgId, (tx) =>
      tx.invitation.findMany({
        where: { organizationId: orgId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          organizationId: true,
          email: true,
          role: true,
          invitedBy: true,
          expiresAt: true,
          createdAt: true,
          acceptedAt: true,
          revokedAt: true,
        },
      }))

    const canonicalFormatted = canonicalInvites.map((inv) => {
      let status = 'PENDING'
      if (inv.revokedAt) {
        status = 'REVOKED'
      } else if (inv.acceptedAt) {
        status = 'ACCEPTED'
      } else if (inv.expiresAt < new Date()) {
        status = 'EXPIRED'
      }
      return {
        id: inv.id,
        organizationId: inv.organizationId,
        email: inv.email,
        role: inv.role,
        status,
        invitedBy: inv.invitedBy,
        expiresAt: inv.expiresAt,
        createdAt: inv.createdAt,
        acceptedAt: inv.acceptedAt,
      }
    })

    return Response.json({ success: true, invitations: canonicalFormatted })
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return Response.json({ error: 'Forbidden', code: 'FORBIDDEN', invitations: [] }, { status: 403 })
    }
    const message = err instanceof Error ? err.message : 'Internal error'
    if (message.includes('Tenant context required')) {
      return Response.json({ error: message, code: 'TENANT_REQUIRED', invitations: [] }, { status: 400 })
    }
    console.error('[API /api/organization/team/invite GET] Error:', err)
    return Response.json({ error: 'Internal server error', invitations: [] }, { status: 500 })
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    const tenant = await requireTenant()
    const orgId = tenant.organizationId

    const body = await req.json().catch(() => ({}))
    const { email, role = 'FRONT_DESK' } = body

    const clientSuppliedOrgId = body.organizationId || req.headers.get('x-organization-id') || req.headers.get('x-tenant-id')
    if (clientSuppliedOrgId && clientSuppliedOrgId !== orgId) {
      return Response.json(
        { error: 'Cannot create invitations for a different tenant', code: 'CROSS_TENANT_FORBIDDEN' },
        { status: 403 },
      )
    }

    if (!email || typeof email !== 'string' || !email.includes('@') || !email.includes('.')) {
      return Response.json({ error: 'Valid email is required', code: 'INVALID_EMAIL' }, { status: 400 })
    }

    // Require team.manage permission within this specific organization
    await requirePermission(session.user.id, orgId, 'team.manage')

    const canonicalRole = normalizeStudioRole(role) || 'FRONT_DESK'

    // Prevent privilege escalation: only ADMIN / org.admin can invite an ADMIN
    if (canonicalRole === 'ADMIN') {
      const permissions = await getUserPermissions(session.user.id, orgId)
      if (!permissions.includes('*') && !permissions.includes('org.admin')) {
        return Response.json(
          { error: 'Only organization administrators can invite other administrators', code: 'PRIVILEGE_ESCALATION_DENIED' },
          { status: 403 },
        )
      }
    }

    // Quota Enforcement: staff_accounts
    await requireQuota(orgId, 'staff_accounts')

    // Delegate to canonical invitation service
    const inviteResult = await createInvitation({
      organizationId: orgId,
      email: email.trim().toLowerCase(),
      role: canonicalRole,
      invitedBy: session.user.id,
    })

    await incrementUsage(orgId, 'staff_accounts')

    const existingUser = await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      select: { name: true },
    })

    const { sendStuvinEmail, emailCommandKey } = await import('@/lib/email-delivery-service')

    let emailDelivery: { status: string; success: boolean; logId: string } | null = null
    if (existingUser) {
      const delivery = await sendStuvinEmail({
        authority: { kind: 'TENANT', organizationId: orgId },
        commandKey: emailCommandKey('team-invitation', inviteResult.invitationId, inviteResult.token),
        templateKey: 'studio_access_granted',
        to: email,
        locale: 'vi',
        variables: {
          userName: existingUser.name || email.split('@')[0] || 'Member',
          studioName: tenant.name,
          loginUrl: inviteResult.acceptUrl,
        },
      }).catch((err) => { console.warn('[TeamInvite] Failed to dispatch access email:', { type: err instanceof Error ? err.name : 'UnknownError' }); return null })
      if (delivery) emailDelivery = { status: delivery.status, success: delivery.success, logId: delivery.logId }
    } else {
      const delivery = await sendStuvinEmail({
        authority: { kind: 'TENANT', organizationId: orgId },
        commandKey: emailCommandKey('team-invitation', inviteResult.invitationId, inviteResult.token),
        templateKey: 'teacher_account_created',
        to: email,
        locale: 'vi',
        variables: {
          teacherName: email.split('@')[0] || 'Teacher',
          studioName: tenant.name,
          email,
          createPasswordUrl: inviteResult.acceptUrl,
        },
      }).catch((err) => { console.warn('[TeamInvite] Failed to dispatch account created email:', { type: err instanceof Error ? err.name : 'UnknownError' }); return null })
      if (delivery) emailDelivery = { status: delivery.status, success: delivery.success, logId: delivery.logId }
    }

    return Response.json({
      success: true,
      message: 'Đã tạo lời mời. Trạng thái giao email được theo dõi riêng.',
      emailDelivery: emailDelivery ?? { status: 'NOT_QUEUED', success: false },
      invitation: {
        id: inviteResult.invitationId,
        organizationId: orgId,
        email: email.trim().toLowerCase(),
        role: canonicalRole,
        status: 'PENDING',
        invitedBy: session.user.id,
      },
    })
  } catch (err) {
    if (err instanceof QuotaExceededError) {
      return Response.json(
        { error: err.message, code: 'QUOTA_EXCEEDED', resourceKey: err.resourceKey, limit: err.limit },
        { status: 403 },
      )
    }
    if (err instanceof ForbiddenError) {
      return Response.json({ error: 'Forbidden', code: 'FORBIDDEN' }, { status: 403 })
    }
    const message = err instanceof Error ? err.message : 'Internal error'
    if (message.includes('Tenant context required')) {
      return Response.json({ error: message, code: 'TENANT_REQUIRED' }, { status: 400 })
    }
    if (message.includes('already exists') || message.includes('already a member')) {
      return Response.json({ error: message, code: 'CONFLICT' }, { status: 409 })
    }
    console.error('[API /api/organization/team/invite POST] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}
