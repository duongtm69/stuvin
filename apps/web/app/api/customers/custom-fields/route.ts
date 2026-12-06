import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, checkPermission } from '@stuvin/auth'
import { CustomerCustomFieldService } from '@stuvin/customer'
import { z } from 'zod'

const createCustomFieldSchema = z.object({
  name: z.string().min(1, 'Tên trường hiển thị không được để trống'),
  key: z.string().min(1, 'Mã thuộc tính không được để trống'),
  type: z.enum(['TEXT', 'NUMBER', 'BOOLEAN', 'DATE', 'SINGLE_SELECT', 'MULTI_SELECT', 'SELECT']).default('TEXT'),
  options: z.array(z.string()).optional(),
  required: z.boolean().default(false),
})

export async function GET() {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const hasRead = await checkPermission(session.user.id, webCtx.organizationId, 'customer.read')
    if (!hasRead) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const fields = await CustomerCustomFieldService.listDefinitions(webCtx.organizationId)
    return NextResponse.json({ data: fields })
  } catch (error) {
    console.error('[GET /api/customers/custom-fields] error:', error)
    return NextResponse.json({ error: 'Failed to fetch custom fields' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

    const hasWrite = await checkPermission(session.user.id, webCtx.organizationId, 'customer.write')
    if (!hasWrite) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

    const body = await req.json()
    const parsed = createCustomFieldSchema.parse(body)

    let fieldType = parsed.type === 'SELECT' ? 'SINGLE_SELECT' : parsed.type

    const field = await CustomerCustomFieldService.createDefinition({
      organizationId: webCtx.organizationId,
      key: parsed.key,
      label: parsed.name,
      fieldType: fieldType as any,
      options: parsed.options || [],
      isRequired: parsed.required,
    })

    return NextResponse.json({ data: field }, { status: 201 })
  } catch (error: any) {
    console.error('[POST /api/customers/custom-fields] error:', error)
    return NextResponse.json({ error: error.message || 'Failed to create custom field' }, { status: 400 })
  }
}
