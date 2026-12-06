import type { NextRequest } from 'next/server'
import { z } from 'zod'
import { CustomerPackagePurchaseSchema } from '@stuvin/portal'
import { customerPackagePurchases, customerPurchaseAuthority, customerPurchasePaymentDetails, customerPurchaseError } from '@/lib/customer-package-purchase'

const Create = CustomerPackagePurchaseSchema.extend({ organizationId: z.string().trim().min(1).max(200) })
const Lookup = z.object({ organizationId: z.string().trim().min(1).max(200), idempotencyKey: z.string().uuid() }).strict()
const responseHeaders = { 'Cache-Control': 'private, no-store' }
export async function POST(request: NextRequest) {
  try {
    const { organizationId, ...input } = Create.parse(await request.json())
    const ctx = await customerPurchaseAuthority(request, organizationId, true)
    const receipt = await customerPackagePurchases.create(ctx, input)
    return Response.json(await customerPurchasePaymentDetails(ctx, receipt), { status: 201, headers: responseHeaders })
  } catch (error) { return customerPurchaseError(error) }
}
export async function GET(request: NextRequest) {
  try {
    const input = Lookup.parse(Object.fromEntries(new URL(request.url).searchParams))
    const ctx = await customerPurchaseAuthority(request, input.organizationId, false)
    const receipt = await customerPackagePurchases.lookup(ctx, input.idempotencyKey)
    return Response.json({ found: receipt !== null, data: receipt ? await customerPurchasePaymentDetails(ctx, receipt) : null }, { headers: responseHeaders })
  } catch (error) { return customerPurchaseError(error) }
}
