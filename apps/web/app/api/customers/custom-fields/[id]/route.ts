import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { prisma } from '@stuvin/db'

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const hasWrite = await checkPermission(session.user.id, webCtx.organizationId, 'customer.write')
    if (!hasWrite) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const { id } = await params

    const existing = await prisma.customerCustomFieldDefinition.findFirst({
      where: { id, organizationId: webCtx.organizationId },
    })

    if (!existing) {
      return NextResponse.json({ error: 'Không tìm thấy trường tùy biến' }, { status: 404 })
    }

    await prisma.customerCustomFieldDefinition.delete({
      where: { id: existing.id },
    })

    return NextResponse.json({ success: true, message: 'Đã xóa trường tùy biến thành công' })
  } catch (error: any) {
    console.error('[DELETE /api/customers/custom-fields/[id]] error:', error)
    return NextResponse.json({ error: error.message || 'Failed to delete custom field' }, { status: 500 })
  }
}
