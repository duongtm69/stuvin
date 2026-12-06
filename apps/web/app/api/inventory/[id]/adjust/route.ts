import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, stripUndefined } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createInventoryService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'

const AdjustStockSchema = z.object({
  movementType: z.enum([
    'PURCHASE_RECEIPT',
    'SALE',
    'REFUND_RESTOCK',
    'ADJUSTMENT_IN',
    'ADJUSTMENT_OUT',
    'TRANSFER_IN',
    'TRANSFER_OUT',
  ]),
  quantityChange: z.number().int().refine((val) => val !== 0, 'Quantity change cannot be zero'),
  unitCost: z.number().min(0).optional(),
  referenceType: z.string().optional(),
  referenceId: z.string().optional(),
  notes: z.string().optional(),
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

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_pos_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const { id } = await params
    const service = createInventoryService(webCtx.organizationId)

    const body = await req.json()
    const parsed = AdjustStockSchema.parse(body)

    const adjustInput = stripUndefined({
      ...parsed,
      inventoryItemId: id,
    }) as unknown as Parameters<typeof service.adjustStock>[1]

    const result = await service.adjustStock(ctx, adjustInput)
    return Response.json({ data: result }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
