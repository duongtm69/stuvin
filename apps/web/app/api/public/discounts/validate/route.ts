/**
 * apps/web/app/api/public/discounts/validate/route.ts
 *
 * Public Promo Code Validation Endpoint for Online Checkout.
 * Validates discount codes against live database under tenant isolation.
 */

import { NextRequest, NextResponse } from 'next/server'
import { platformPrisma } from '@stuvin/db'
import { getTenantContext } from '@/lib/tenant'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const validateSchema = z.object({
  orgId: z.string().min(1),
  code: z.string().min(1),
  subtotal: z.number().nonnegative(),
})

export async function POST(request: NextRequest) {
  try {
    const body = await request.json()
    const parsed = validateSchema.safeParse(body)
    if (!parsed.success) {
      return NextResponse.json(
        { valid: false, error: 'Thông tin kiểm tra mã giảm giá không hợp lệ' },
        { status: 400 },
      )
    }

    const { orgId, code, subtotal } = parsed.data
    const cleanCode = code.trim()

    // Validate tenant isolation if requested under a subdomain
    const tenantCtx = await getTenantContext()
    if (tenantCtx?.organizationId && tenantCtx.organizationId !== orgId) {
      return NextResponse.json(
        { valid: false, error: 'Mã giảm giá không thuộc studio này' },
        { status: 403 },
      )
    }

    const now = new Date()
    const discountWhere = {
      organizationId: orgId,
      isActive: true,
      deletedAt: null,
      OR: [{ validFrom: null }, { validFrom: { lte: now } }],
      AND: [{ OR: [{ validUntil: null }, { validUntil: { gte: now } }] }],
    }
    const discount = await platformPrisma.discount.findFirst({
      where: { ...discountWhere, code: cleanCode },
    }) || (cleanCode !== cleanCode.toUpperCase()
      ? await platformPrisma.discount.findFirst({ where: { ...discountWhere, code: cleanCode.toUpperCase() } })
      : null)

    if (!discount) {
      return NextResponse.json(
        { valid: false, error: 'Mã giảm giá không tồn tại hoặc đã hết hạn' },
        { status: 404 },
      )
    }

    // Check usage limits if configured
    if (discount.maxUses !== null && discount.uses >= discount.maxUses) {
      return NextResponse.json(
        { valid: false, error: 'Mã giảm giá đã đạt giới hạn số lần sử dụng' },
        { status: 400 },
      )
    }

    let discountAmount = 0
    if (discount.type === 'PERCENTAGE') {
      discountAmount = Math.round((subtotal * Number(discount.value)) / 100)
    } else {
      discountAmount = Math.min(subtotal, Number(discount.value))
    }

    const finalTotal = Math.max(0, subtotal - discountAmount)

    return NextResponse.json({
      valid: true,
      code: discount.code,
      type: discount.type,
      value: Number(discount.value),
      discountAmount,
      finalTotal,
    })
  } catch (error: unknown) {
    console.error('[Public Discount Validation Error]:', error)
    return NextResponse.json(
      { valid: false, error: 'Không thể xác thực mã giảm giá. Vui lòng thử lại.' },
      { status: 500 },
    )
  }
}
