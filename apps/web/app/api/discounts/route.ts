import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth, checkPermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { z } from 'zod'

const createSchema = z.object({
  code: z.string().trim().min(1).max(50),
  type: z.enum(['PERCENTAGE', 'FIXED_AMOUNT']),
  value: z.number().positive(),
  maxUses: z.number().int().positive().nullable().optional(),
  maxUsesPerCustomer: z.number().int().positive().nullable().optional(),
  validFrom: z.string().datetime().nullable().optional(),
  validUntil: z.string().datetime().nullable().optional(),
  eligibleCustomerIds: z.array(z.string().min(1)).default([]),
  eligibleOfferingIds: z.array(z.string().min(1)).default([]),
  eligibleLocationIds: z.array(z.string().min(1)).default([]),
  stackable: z.boolean().default(false),
}).refine((value) => value.type !== 'PERCENTAGE' || value.value <= 100, {
  message: 'Percentage cannot exceed 100', path: ['value'],
}).refine((value) => !value.validFrom || !value.validUntil || new Date(value.validUntil) > new Date(value.validFrom), {
  message: 'End date must follow start date', path: ['validUntil'],
})

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const [financeWrite, marketingWrite] = await Promise.all([
      checkPermission(session.user.id, webCtx.organizationId, 'finance.write'),
      checkPermission(session.user.id, webCtx.organizationId, 'marketing.write'),
    ])
    if (!financeWrite && !marketingWrite) return Response.json({ error: 'Forbidden' }, { status: 403 })

    const parsed = createSchema.parse(await req.json())
    const result = await withTenantContext(webCtx.organizationId, (tx) => tx.discount.create({ data: {
      organizationId: webCtx.organizationId,
      code: parsed.code.toUpperCase(),
      type: parsed.type,
      value: parsed.value,
      maxUses: parsed.maxUses ?? null,
      maxUsesPerCustomer: parsed.maxUsesPerCustomer ?? null,
      validFrom: parsed.validFrom ? new Date(parsed.validFrom) : null,
      validUntil: parsed.validUntil ? new Date(parsed.validUntil) : null,
      eligibleCustomerIds: parsed.eligibleCustomerIds,
      eligibleOfferingIds: parsed.eligibleOfferingIds,
      eligibleLocationIds: parsed.eligibleLocationIds,
      stackingPolicy: parsed.stackable ? 'STACKABLE' : 'EXCLUSIVE',
    } }))
    return Response.json({ data: result }, { status: 201 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function GET(): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const permissions = await Promise.all([
      'finance.read', 'marketing.read', 'pos.write',
    ].map((permission) => checkPermission(session.user.id, webCtx.organizationId, permission)))
    if (!permissions.some(Boolean)) return Response.json({ error: 'Forbidden' }, { status: 403 })

    const discounts = await withTenantContext(webCtx.organizationId, (tx) => tx.discount.findMany({
      where: { organizationId: webCtx.organizationId, isActive: true, deletedAt: null },
      orderBy: { createdAt: 'desc' },
    }))
    return Response.json({ data: discounts })
  } catch (err) {
    return handleApiError(err)
  }
}
