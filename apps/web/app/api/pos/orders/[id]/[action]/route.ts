import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { handleApiError, stripUndefined } from '@/lib/api-response'
import { auth, getUserPermissions } from '@stuvin/auth'
import { createPosOrderService } from '@/lib/service-factory'
import { requireFeatureFlag } from '@/lib/feature-flags'

const CheckoutSchema = z.object({
  expectedVersion: z.number().int(),
  tenders: z.array(
    z.object({
      provider: z.enum(['CASH', 'CARD', 'GIFT_CARD', 'SEPAY', 'MANUAL']),
      amount: z.number().min(1, 'Tender amount must be greater than 0'),
      giftCardCode: z.string().optional(),
      externalTransactionId: z.string().optional(),
      referenceCode: z.string().optional(),
      notes: z.string().optional(),
    }),
  ).min(1, 'At least one tender required'),
  receiptNotes: z.string().optional(),
  idempotencyKey: z.string().optional(),
})

const RefundSchema = z.object({
  expectedVersion: z.number().int(),
  refundLines: z.array(
    z.object({
      orderLineId: z.string().min(1),
      quantity: z.number().int().min(1),
      restockToInventory: z.boolean().optional(),
    }),
  ).min(1, 'At least one line item required for refund'),
  refundTenders: z.array(
    z.object({
      provider: z.enum(['CASH', 'CARD', 'GIFT_CARD', 'SEPAY', 'MANUAL']),
      amount: z.number().min(1),
      giftCardId: z.string().optional(),
      notes: z.string().optional(),
    }),
  ).min(1, 'At least one refund tender required'),
  reason: z.string().min(1, 'Refund reason is required'),
  idempotencyKey: z.string().optional(),
})

const VoidSchema = z.object({
  expectedVersion: z.number().int(),
  reason: z.string().min(1, 'Void reason is required'),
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
  { params }: { params: Promise<{ id: string; action: string }> },
): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_pos_enabled')
    const ctx = await buildCtx(webCtx.organizationId)
    const { id, action } = await params
    const service = createPosOrderService(webCtx.organizationId)
    const body = await req.json().catch(() => ({}))

    switch (action) {
      case 'checkout': {
        const parsed = CheckoutSchema.parse(body)
        const checkoutInput = stripUndefined({
          ...parsed,
          orderId: id,
        }) as unknown as Parameters<typeof service.checkoutOrder>[1]
        const order = await service.checkoutOrder(ctx, checkoutInput)
        return Response.json({ data: order }, { status: 200 })
      }

      case 'refund': {
        const parsed = RefundSchema.parse(body)
        const refundInput = stripUndefined({
          ...parsed,
          orderId: id,
        }) as unknown as Parameters<typeof service.refundOrder>[1]
        const order = await service.refundOrder(ctx, refundInput)
        return Response.json({ data: order }, { status: 200 })
      }

      case 'void': {
        const parsed = VoidSchema.parse(body)
        const voidInput = stripUndefined({
          ...parsed,
          orderId: id,
        }) as unknown as Parameters<typeof service.voidOrder>[1]
        const order = await service.voidOrder(ctx, voidInput)
        return Response.json({ data: order }, { status: 200 })
      }

      default:
        return Response.json({ error: `Unknown action: ${action}`, code: 'INVALID_ACTION' }, { status: 400 })
    }
  } catch (err) {
    return handleApiError(err)
  }
}
