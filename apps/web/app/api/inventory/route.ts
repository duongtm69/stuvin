import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, stripUndefined } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createInventoryService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'

const CreateInventoryItemSchema = z.object({
  locationId: z.string().min(1, 'Location ID is required'),
  sku: z.string().min(1, 'SKU is required'),
  name: z.string().min(1, 'Item name is required'),
  offeringId: z.string().optional(),
  description: z.string().optional(),
  barcode: z.string().optional(),
  unit: z.string().optional(),
  costPrice: z.number().min(0).optional(),
  retailPrice: z.number().min(0).optional(),
  initialStock: z.number().int().optional(),
  reorderPoint: z.number().int().min(0).optional(),
  allowBackorder: z.boolean().optional(),
  imageUrl: z.string().optional(),
  category: z.string().optional(),
  displayInOnlineStore: z.boolean().optional(),
  allowShipping: z.boolean().optional(),
  taxRate: z.number().optional(),
  manageInventoryPerLocation: z.boolean().optional(),
  supplier: z.string().optional(),
  tags: z.array(z.string()).optional(),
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
    const service = createInventoryService(webCtx.organizationId)

    const url = new URL(req.url)
    const locationId = url.searchParams.get('locationId') || undefined
    const search = url.searchParams.get('search') || undefined
    const status = url.searchParams.get('status') || undefined
    const lowStockOnly = url.searchParams.get('lowStockOnly') === 'true'

    const filter: Record<string, unknown> = { lowStockOnly }
    if (locationId) filter.locationId = locationId
    if (search) filter.search = search
    if (status) filter.status = status

    const items = await service.listInventoryItems(ctx, filter)
    return Response.json({ data: items }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_pos_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createInventoryService(webCtx.organizationId)

    const body = await req.json()
    const parsed = CreateInventoryItemSchema.parse(body)

    const itemInput = stripUndefined(parsed) as unknown as Parameters<typeof service.createInventoryItem>[1]
    const item = await service.createInventoryItem(ctx, itemInput)
    return Response.json({ data: item }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
