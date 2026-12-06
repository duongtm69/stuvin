import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission, requirePermission, decrementUsage } from '@stuvin/auth'
import { CustomerProfileService } from '@stuvin/customer'
import { handleApiError } from '@/lib/api-response'

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await requirePermission(session.user.id, webCtx.organizationId, 'customer.read')

    const { id } = await context.params
    const profile = await CustomerProfileService.getProfileById(webCtx.organizationId, id)

    return NextResponse.json(profile)
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Customer not found' },
      { status: err.status || 404 }
    )
  }
}

export async function PUT(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const hasWrite = await checkPermission(session.user.id, webCtx.organizationId, 'customer.write')
    const hasManage = await checkPermission(session.user.id, webCtx.organizationId, 'customer.manage')
    if (!hasWrite && !hasManage) {
      return NextResponse.json({ error: 'Permission denied: "customer.write" required' }, { status: 403 })
    }

    const { id } = await context.params
    const body = await request.json()

    const version =
      body.version !== undefined && body.version !== null && !isNaN(Number(body.version))
        ? Number(body.version)
        : undefined

    const updated = await CustomerProfileService.updateProfile({
      organizationId: webCtx.organizationId,
      id,
      version,
      fullName: body.fullName !== undefined ? body.fullName : undefined,
      preferredName: body.preferredName !== undefined ? body.preferredName : undefined,
      email: body.email !== undefined ? body.email : undefined,
      phone: body.phone !== undefined ? body.phone : undefined,
      dateOfBirth:
        body.dateOfBirth !== undefined
          ? body.dateOfBirth
            ? new Date(body.dateOfBirth)
            : null
          : undefined,
      gender: body.gender !== undefined ? (body.gender || null) : undefined,
      avatarUrl: body.avatarUrl !== undefined ? (body.avatarUrl || null) : undefined,
    })

    return NextResponse.json(updated)
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    const status = err.message?.includes('CONCURRENCY_CONFLICT')
      ? 409
      : err.message?.includes('VERSION_REQUIRED')
      ? 400
      : err.status || 500
    return NextResponse.json(
      { error: err.message || 'Failed to update customer' },
      { status }
    )
  }
}

export const PATCH = PUT

export async function DELETE(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const hasDelete = await checkPermission(session.user.id, webCtx.organizationId, 'customer.delete')
    const hasManage = await checkPermission(session.user.id, webCtx.organizationId, 'customer.manage')
    if (!hasDelete && !hasManage) {
      return NextResponse.json({ error: 'Permission denied: "customer.delete" required' }, { status: 403 })
    }

    const { id } = await context.params
    const archived = await CustomerProfileService.archiveProfile(webCtx.organizationId, id, session.user.id)

    await decrementUsage(webCtx.organizationId, 'active_students')

    return NextResponse.json(archived)
  } catch (error: unknown) {
    return handleApiError(error)
  }
}
