/**
 * apps/web/app/api/auth/invite/route.ts
 * POST /api/auth/invite — Secure staff/team invitation creation
 */
import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import {
  auth,
  requirePermission,
  getUserPermissions,
  normalizeStudioRole,
  ForbiddenError,
  createInvitation,
} from '@stuvin/auth'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'

export async function POST(request: NextRequest) {
  try {
    const tenant = await requireTenant()

    // 1. Session Authentication
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    // 2. Request body parsing & validation
    const body = (await request.json().catch(() => ({}))) as {
      email?: string
      role?: string
      organizationId?: string
    }

    const email = body.email?.trim().toLowerCase()
    const roleInput = body.role || 'INSTRUCTOR'

    if (!email || !email.includes('@') || !email.includes('.')) {
      return NextResponse.json(
        { error: 'Valid email is required', code: 'INVALID_EMAIL' },
        { status: 400 },
      )
    }

    // 3. Tenant scope validation (prevent cross-tenant injection)
    if (body.organizationId && body.organizationId !== tenant.organizationId) {
      return NextResponse.json(
        { error: 'Cannot create invitation for a different tenant', code: 'CROSS_TENANT_FORBIDDEN' },
        { status: 403 },
      )
    }

    // 4. Authorization: caller must have 'team.manage' permission in this organization
    await requirePermission(session.user.id, tenant.organizationId, 'team.manage')

    // 5. Canonical role normalization and privilege escalation prevention
    const targetRole = normalizeStudioRole(roleInput)
    if (targetRole === 'ADMIN') {
      const permissions = await getUserPermissions(session.user.id, tenant.organizationId)
      if (!permissions.includes('*') && !permissions.includes('org.admin')) {
        return NextResponse.json(
          {
            error: 'Only organization administrators can invite other administrators',
            code: 'PRIVILEGE_ESCALATION_DENIED',
          },
          { status: 403 },
        )
      }
    }

    // 6. Create invitation with actor strictly bound to authenticated session user ID
    const result = await createInvitation({
      organizationId: tenant.organizationId,
      email,
      role: targetRole,
      invitedBy: session.user.id,
    })

    // 7. Security: never return raw token or acceptUrl in response to prevent credential interception
    return NextResponse.json(
      {
        success: true,
        invitation: {
          id: result.invitationId,
          email,
          role: targetRole,
          organizationId: tenant.organizationId,
        },
      },
      { status: 201 },
    )
  } catch (err) {
    if (err instanceof ForbiddenError) {
      return NextResponse.json({ error: 'Forbidden', code: 'FORBIDDEN' }, { status: 403 })
    }
    const message = err instanceof Error ? err.message : 'Internal error'
    if (message.includes('Tenant context required')) {
      return NextResponse.json({ error: message, code: 'TENANT_REQUIRED' }, { status: 400 })
    }
    if (message.includes('already exists') || message.includes('already a member')) {
      return NextResponse.json({ error: message, code: 'CONFLICT' }, { status: 409 })
    }
    return handleApiError(err)
  }
}
