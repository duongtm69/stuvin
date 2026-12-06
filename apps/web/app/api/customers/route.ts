import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission, requirePermission, requireQuota, incrementUsage } from '@stuvin/auth'
import { CustomerProfileService } from '@stuvin/customer'
import { handleApiError } from '@/lib/api-response'

export async function GET(request: NextRequest) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    await requirePermission(session.user.id, webCtx.organizationId, 'customer.read')

    const { searchParams } = new URL(request.url)
    const search = searchParams.get('search') || undefined
    const status = (searchParams.get('status') as import('@stuvin/db').CustomerStatus) || undefined
    const page = searchParams.get('page') ? Number(searchParams.get('page')) : 1
    const pageSize = searchParams.get('pageSize') ? Number(searchParams.get('pageSize')) : 20

    const result = await CustomerProfileService.listProfiles({
      organizationId: webCtx.organizationId,
      search,
      status,
      page,
      pageSize,
    })

    return NextResponse.json(result)
  } catch (error: unknown) {
    return handleApiError(error)
  }
}

export async function POST(request: NextRequest) {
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

    // Quota Enforcement: active_students
    await requireQuota(webCtx.organizationId, 'active_students')

    const body = await request.json()

    const customer = await CustomerProfileService.createProfile({
      organizationId: webCtx.organizationId,
      fullName: body.fullName,
      preferredName: body.preferredName || undefined,
      email: body.email || undefined,
      phone: body.phone || undefined,
      dateOfBirth: body.dateOfBirth ? new Date(body.dateOfBirth) : undefined,
      gender: body.gender || undefined,
      code: body.code || undefined,
      userId: body.userId || undefined,
    })

    await incrementUsage(webCtx.organizationId, 'active_students')

    return NextResponse.json(customer, { status: 201 })
  } catch (error: unknown) {
    return handleApiError(error)
  }
}
