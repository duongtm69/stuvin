import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, requirePermission } from '@stuvin/auth'
import { Prisma, withTenantContext } from '@stuvin/db'
import { z } from 'zod'

const applySchema = z.object({
  invoiceId: z.string().min(1),
  code: z.string().trim().min(1).max(50),
})

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    await requirePermission(session.user.id, webCtx.organizationId, 'finance.write')
    const parsed = applySchema.parse(await req.json())

    const result = await withTenantContext(webCtx.organizationId, async (tx) => {
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "invoices"
        WHERE id = ${parsed.invoiceId} AND "organizationId" = ${webCtx.organizationId}
        FOR UPDATE
      `
      if (locked.length !== 1) return { status: 404, error: 'Invoice not found' } as const

      const invoice = await tx.invoice.findFirst({
        where: { id: parsed.invoiceId, organizationId: webCtx.organizationId },
      })
      if (!invoice) return { status: 404, error: 'Invoice not found' } as const
      if (invoice.status !== 'PENDING') return { status: 409, error: 'Only pending invoices can receive a discount' } as const
      if (invoice.sourceType !== 'MANUAL') {
        return { status: 409, error: 'Apply discounts for bookings and sales in their checkout flow' } as const
      }

      if (invoice.discountId) {
        const existingDiscount = await tx.discount.findFirst({
          where: { id: invoice.discountId, organizationId: webCtx.organizationId },
          select: { code: true },
        })
        if (existingDiscount?.code.toUpperCase() !== parsed.code.toUpperCase()) {
          return { status: 409, error: 'Invoice already has a different discount' } as const
        }
        return { status: 200, data: {
          invoiceId: invoice.id,
          discountId: invoice.discountId,
          discountAmount: invoice.discountAmount?.toString() ?? '0',
          finalTotal: invoice.amount.toString(),
          applied: false,
        } } as const
      }

      const existingCheckout = await tx.onlineCheckoutSession.findFirst({
        where: { organizationId: webCtx.organizationId, invoiceId: invoice.id },
        select: { id: true },
      })
      const [payments, transfers, allocations, paymentPlan] = await Promise.all([
        tx.payment.count({ where: { organizationId: webCtx.organizationId, invoiceId: invoice.id } }),
        tx.paymentTransaction.count({ where: { organizationId: webCtx.organizationId, invoiceId: invoice.id } }),
        tx.paymentAllocation.count({ where: { organizationId: webCtx.organizationId, invoiceId: invoice.id } }),
        tx.paymentPlan.findFirst({ where: { organizationId: webCtx.organizationId, invoiceId: invoice.id }, select: { id: true } }),
      ])
      if (existingCheckout || payments > 0 || transfers > 0 || allocations > 0 || paymentPlan) {
        return { status: 409, error: 'Invoice already entered checkout or payment processing' } as const
      }

      const now = new Date()
      const exactCode = parsed.code
      const discount = await tx.discount.findFirst({
        where: { organizationId: webCtx.organizationId, code: exactCode, isActive: true, deletedAt: null },
      }) || (exactCode !== exactCode.toUpperCase()
        ? await tx.discount.findFirst({ where: { organizationId: webCtx.organizationId, code: exactCode.toUpperCase(), isActive: true, deletedAt: null } })
        : null)
      if (!discount || (discount.validFrom && discount.validFrom > now) || (discount.validUntil && discount.validUntil < now)) {
        return { status: 400, error: 'Discount code is invalid or expired' } as const
      }
      if (discount.maxUses !== null && discount.uses >= discount.maxUses) {
        return { status: 400, error: 'Discount usage limit reached' } as const
      }
      if (discount.eligibleCustomerIds.length > 0 && (!invoice.customerProfileId || !discount.eligibleCustomerIds.includes(invoice.customerProfileId))) {
        return { status: 400, error: 'Customer is not eligible for this discount' } as const
      }

      let offeringId: string | null = null
      let locationId: string | null = null
      if (invoice.pricingSourceType === 'CLASS_SCHEDULE') {
        const schedule = await tx.classSchedule.findFirst({
          where: { id: invoice.pricingSourceId, organizationId: webCtx.organizationId },
          select: { offeringId: true, locationId: true },
        })
        offeringId = schedule?.offeringId ?? null
        locationId = schedule?.locationId ?? null
      } else if (invoice.pricingSourceType === 'OFFERING') {
        offeringId = invoice.pricingSourceId
      } else if (invoice.pricingSourceType === 'OFFERING_PRICE') {
        const price = await tx.offeringPrice.findFirst({
          where: { id: invoice.pricingSourceId, organizationId: webCtx.organizationId },
          select: { offeringId: true },
        })
        offeringId = price?.offeringId ?? null
      } else if (invoice.pricingSourceType === 'APPOINTMENT') {
        const appointment = await tx.appointment.findFirst({
          where: { id: invoice.pricingSourceId, organizationId: webCtx.organizationId },
          select: { offeringId: true, locationId: true },
        })
        offeringId = appointment?.offeringId ?? null
        locationId = appointment?.locationId ?? null
      }
      if (discount.eligibleOfferingIds.length > 0 && (!offeringId || !discount.eligibleOfferingIds.includes(offeringId))) {
        return { status: 400, error: 'Offering is not eligible for this discount' } as const
      }
      if (discount.eligibleLocationIds.length > 0 && (!locationId || !discount.eligibleLocationIds.includes(locationId))) {
        return { status: 400, error: 'Location is not eligible for this discount' } as const
      }
      if (discount.maxUsesPerCustomer !== null) {
        if (!invoice.customerProfileId) return { status: 400, error: 'Customer identity is required for this discount' } as const
        const usedByCustomer = await tx.invoice.count({ where: {
          organizationId: webCtx.organizationId,
          customerProfileId: invoice.customerProfileId,
          discountId: discount.id,
          status: { in: ['PENDING', 'PAID'] },
        } })
        if (usedByCustomer >= discount.maxUsesPerCustomer) {
          return { status: 400, error: 'Customer discount usage limit reached' } as const
        }
      }

      const discountAmount = discount.type === 'PERCENTAGE'
        ? invoice.amount.mul(discount.value).div(100).toDecimalPlaces(4)
        : new Prisma.Decimal(discount.value)
      const cappedAmount = Prisma.Decimal.min(discountAmount, invoice.amount)
      const finalTotal = invoice.amount.sub(cappedAmount)
      if (finalTotal.lte(0)) {
        return { status: 400, error: 'Use a checkout flow that supports zero-value settlement' } as const
      }
      const reserved = await tx.discount.updateMany({
        where: {
          id: discount.id,
          organizationId: webCtx.organizationId,
          version: discount.version,
          ...(discount.maxUses !== null ? { uses: { lt: discount.maxUses } } : {}),
        },
        data: { uses: { increment: 1 }, version: { increment: 1 } },
      })
      if (reserved.count !== 1) throw new Error('DISCOUNT_CONFLICT: Discount usage changed during application')
      const updatedInvoice = await tx.invoice.updateMany({
        where: { id: invoice.id, organizationId: webCtx.organizationId, status: 'PENDING', discountId: null },
        data: { discountId: discount.id, discountAmount: cappedAmount, amount: finalTotal },
      })
      if (updatedInvoice.count !== 1) throw new Error('DISCOUNT_CONFLICT: Invoice changed during discount application')
      return { status: 200, data: {
        invoiceId: invoice.id,
        discountId: discount.id,
        discountAmount: cappedAmount.toString(),
        finalTotal: finalTotal.toString(),
        applied: true,
      } } as const
    })

    if ('error' in result) return Response.json({ error: result.error }, { status: result.status })
    return Response.json({ data: result.data }, { status: result.status })
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('DISCOUNT_CONFLICT:')) {
      return Response.json({ error: err.message.slice('DISCOUNT_CONFLICT: '.length) }, { status: 409 })
    }
    return handleApiError(err)
  }
}
