import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, stripUndefined } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createPosOrderService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'

const CreatePosOrderLineSchema = z.object({
  offeringId: z.string().optional(),
  inventoryItemId: z.string().optional(),
  giftCardId: z.string().optional(),
  itemType: z.enum(['CLASS', 'MEMBERSHIP', 'CREDIT_PACK', 'SERVICE', 'RETAIL_PRODUCT', 'GIFT_CARD']),
  itemName: z.string().min(1, 'Item name is required'),
  sku: z.string().optional(),
  unitPrice: z.number().min(0, 'Unit price cannot be negative'),
  quantity: z.number().int().min(1, 'Quantity must be at least 1'),
  discountAmount: z.number().min(0).optional(),
  taxAmount: z.number().min(0).optional(),
  itemSnapshot: z.record(z.unknown()).optional(),
})

const CreatePosOrderSchema = z.object({
  customerId: z.string().optional(),
  locationId: z.string().optional(),
  currency: z.string().optional(),
  notes: z.string().optional(),
  lines: z.array(CreatePosOrderLineSchema).min(1, 'Order must contain at least 1 line item'),
  idempotencyKey: z.string().optional(),
})

async function buildCtx(organizationId: string) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  const permissions = await getUserPermissions(session.user.id, organizationId)
  return {
    organizationId,
    userId: session.user.id,
    role: (session.user as { role?: string }).role ?? 'MEMBER',
    permissions,
  }
}

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_pos_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createPosOrderService(webCtx.organizationId)

    const url = new URL(req.url)
    const locationId = url.searchParams.get('locationId') || undefined
    const customerId = url.searchParams.get('customerId') || undefined
    const status = url.searchParams.get('status') || undefined
    const startDate = url.searchParams.get('startDate') || undefined
    const endDate = url.searchParams.get('endDate') || undefined

    const filter: Record<string, unknown> = {}
    if (locationId) filter.locationId = locationId
    if (customerId) filter.customerId = customerId
    if (status) filter.status = status
    if (startDate) filter.startDate = startDate
    if (endDate) filter.endDate = endDate

    const orders = await service.listOrders(ctx, filter)
    return Response.json({ data: orders }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_pos_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createPosOrderService(webCtx.organizationId)

    const body = await req.json()
    const parsed = CreatePosOrderSchema.parse(body)

    const orderInput = stripUndefined(parsed) as unknown as Parameters<typeof service.createOrder>[1]
    const order = await service.createOrder(ctx, orderInput)
    return Response.json({ data: order }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
