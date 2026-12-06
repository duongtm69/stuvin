/**
 * POST /api/pos/checkout
 *
 * Point of Sale (POS) Checkout Engine theo chuẩn STUVIN
 * Xử lý đơn hàng, hóa đơn, thanh toán và cấp phát dịch vụ (Offering / Inventory / GiftCard) trong 1 Transaction.
 */

import { NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { requireFeatureFlag } from '@/lib/feature-flags'
import { handleApiError } from '@/lib/api-response'
import { requirePermission, auth } from '@stuvin/auth'
import { createPosOrderService } from '@/lib/service-factory'
import type { PosCheckoutPayload, PosPaymentMethod } from '@stuvin/pos'

const posCheckoutBodySchema = z.object({
  customerId: z.string().nullable().optional(),
  cartItems: z
    .array(
      z.object({
        itemId: z.string().min(1, 'itemId is required'),
        itemType: z.enum(['OFFERING', 'PRODUCT', 'GIFT_CARD']),
        itemName: z.string().optional(),
        giftCardCode: z.string().trim().max(50).optional(),
        giftCardExpiresAt: z.string().datetime({ offset: true }).optional(),
        quantity: z.number().int().positive('Số lượng phải lớn hơn 0'),
        unitPrice: z.number().nonnegative('Đơn giá không được âm'),
        discountAmount: z.number().nonnegative().optional(),
      }),
    )
    .optional(),
  items: z
    .array(
      z.object({
        productId: z.string().optional(),
        itemId: z.string().optional(),
        name: z.string().optional(),
        itemName: z.string().optional(),
        giftCardCode: z.string().trim().max(50).optional(),
        giftCardExpiresAt: z.string().datetime({ offset: true }).optional(),
        itemType: z.enum(['OFFERING', 'PRODUCT', 'GIFT_CARD']),
        quantity: z.number().int().positive('Số lượng phải lớn hơn 0'),
        unitPrice: z.number().nonnegative('Đơn giá không được âm'),
        discountAmount: z.number().nonnegative().optional(),
      }),
    )
    .optional(),
  discountAmount: z.number().nonnegative().optional().default(0),
  discountCode: z.string().trim().min(1).max(50).optional(),
  paymentMethod: z.enum(['CASH', 'CREDIT_CARD', 'CARD', 'VIETQR', 'SEPAY', 'PAY_LATER', 'MANUAL']),
  amountPaid: z.number().nonnegative().optional(),
  cashGiven: z.number().nonnegative().optional(),
  notes: z.string().optional(),
  idempotencyKey: z.string().optional(),
}).refine((body) => !body.discountAmount || Boolean(body.discountCode), {
  message: 'A configured discount code is required',
  path: ['discountAmount'],
})

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    await requireFeatureFlag(webCtx.organizationId, 'feature_pos_enabled')
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })

    const ctx = {
      organizationId: webCtx.organizationId,
      userId: session.user.id,
      roles: [(session.user as { role?: string }).role ?? 'MEMBER'],
      permissions: ['pos.write'],
    }

    await requirePermission(ctx.userId, ctx.organizationId, 'pos.write')

    const json = await req.json()
    const body = posCheckoutBodySchema.parse(json)

    const rawCart = body.cartItems ?? body.items ?? []
    if (rawCart.length === 0) {
      return Response.json({ error: 'Giỏ hàng không được để trống' }, { status: 400 })
    }

    const normalizedCartItems = rawCart.map((item) => ({
      itemId: item.itemId || (item as { productId?: string }).productId || '',
      itemType: item.itemType,
      itemName: item.itemName || (item as { name?: string }).name || 'Sản phẩm',
      ...(item.giftCardCode ? { giftCardCode: item.giftCardCode } : {}),
      ...(item.giftCardExpiresAt ? { giftCardExpiresAt: item.giftCardExpiresAt } : {}),
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      discountAmount: item.discountAmount ?? 0,
    }))
    if (normalizedCartItems.some((item) => !item.itemId)) {
      return Response.json({ error: 'Sản phẩm chưa có ID hợp lệ trong catalog' }, { status: 400 })
    }
    const amountPaid = body.amountPaid ?? body.cashGiven ?? 0

    const rawMethod = body.paymentMethod || 'CASH'
    const paymentMethod: PosPaymentMethod =
      rawMethod === 'CARD' ? 'CREDIT_CARD' : (rawMethod as PosPaymentMethod)

    const payload: PosCheckoutPayload = {
      customerId: body.customerId || '',
      cartItems: normalizedCartItems,
      discountAmount: body.discountAmount,
      ...(body.discountCode ? { discountCode: body.discountCode } : {}),
      paymentMethod,
      amountPaid,
      ...(body.notes ? { notes: body.notes } : {}),
      ...(body.idempotencyKey ? { idempotencyKey: body.idempotencyKey } : {}),
    }

    const service = createPosOrderService(webCtx.organizationId)
    const result = await service.processPosCheckout(ctx, payload)

    return Response.json({ success: true, data: result }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
