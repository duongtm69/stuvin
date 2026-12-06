import { type NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { IntakeFormService } from '@stuvin/customer'

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const hasRead = await checkPermission(session.user.id, webCtx.organizationId, 'customer.read')
    if (!hasRead) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
    }

    const { id } = await context.params
    const { searchParams } = new URL(request.url)
    const customerId = searchParams.get('customerId') || undefined

    const { items, total } = await IntakeFormService.listSubmissions(webCtx.organizationId, {
      ...(id !== 'all' ? { formId: id } : {}),
      ...(customerId ? { customerId } : {}),
    })

    return NextResponse.json({ data: items, total })
  } catch (error: unknown) {
    const err = error as { message?: string; status?: number }
    return NextResponse.json(
      { error: err.message || 'Failed to fetch submissions' },
      { status: err.status || 500 }
    )
  }
}
