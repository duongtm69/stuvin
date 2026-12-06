import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, stripUndefined } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createGiftCardService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'

const CreateGiftCardSchema = z.object({
  code: z.string().optional(),
  initialBalance: z.number().min(1, 'Initial balance must be greater than 0'),
  currency: z.string().optional(),
  recipientName: z.string().optional(),
  recipientEmail: z.string().email().optional(),
  purchaserCustomerId: z.string().optional(),
  expiresAt: z.string().datetime().optional(),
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

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_pos_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createGiftCardService(webCtx.organizationId)

    const url = new URL(req.url)
    const search = url.searchParams.get('search') || undefined
    const status = url.searchParams.get('status') || undefined
    const purchaserCustomerId = url.searchParams.get('purchaserCustomerId') || undefined

    const filter: Record<string, unknown> = {}
    if (search) filter.search = search
    if (status) filter.status = status
    if (purchaserCustomerId) filter.purchaserCustomerId = purchaserCustomerId

    const cards = await service.listGiftCards(ctx, filter)
    return Response.json({ data: cards }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_pos_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const service = createGiftCardService(webCtx.organizationId)

    const body = await req.json()
    const parsed = CreateGiftCardSchema.parse(body)

    const itemInput = stripUndefined(parsed) as unknown as Parameters<typeof service.createGiftCard>[1]
    const card = await service.createGiftCard(ctx, itemInput)
    return Response.json({ data: card }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}
