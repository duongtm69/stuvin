import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, stripUndefined } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createInventoryService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'

const UpdateInventoryItemSchema = z.object({
  name: z.string().optional(),
  description: z.string().optional(),
  barcode: z.string().optional(),
  unit: z.string().optional(),
  costPrice: z.number().min(0).optional(),
  retailPrice: z.number().min(0).optional(),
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
  status: z.enum(['ACTIVE', 'ARCHIVED']).optional(),
  expectedVersion: z.number().int().optional(),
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

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_pos_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const { id } = await params
    const service = createInventoryService(webCtx.organizationId)

    const item = await service.getInventoryItem(ctx, id)
    return Response.json({ data: item }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function PATCH(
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
    const parsed = UpdateInventoryItemSchema.parse(body)

    const updateInput = stripUndefined(parsed) as unknown as Parameters<typeof service.updateInventoryItem>[2]
    const item = await service.updateInventoryItem(ctx, id, updateInput)
    return Response.json({ data: item }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
