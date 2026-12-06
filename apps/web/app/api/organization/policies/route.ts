import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { createOrganizationService } from '@/lib/service-factory'
import { handleApiError } from '@/lib/api-response'

export const dynamic = 'force-dynamic'

const nonNegativeAmount = z.number().finite().min(0).max(1_000_000_000_000)
const policyUpdateSchema = z.object({
  freezePolicy: z.object({
    enabled: z.boolean().optional(),
    maxPauseMonths: z.number().int().min(0).max(120).optional(),
    allowedPerYear: z.number().int().min(0).max(52).optional(),
    freezeFee: nonNegativeAmount.optional(),
    eligibleMemberships: z.string().trim().min(1).max(100).optional(),
  }).strict().optional(),
  cancellationPolicy: z.object({
    lateCancelCutoffHours: z.number().int().min(0).max(720).optional(),
    lateCancelFee: nonNegativeAmount.optional(),
    noShowFee: nonNegativeAmount.optional(),
    allowSelfCancel: z.boolean().optional(),
  }).strict().optional(),
  waivers: z.object({
    required: z.boolean().optional(),
    title: z.string().trim().max(300).optional(),
    waiverText: z.string().max(100_000).optional(),
    version: z.string().trim().max(50).optional(),
    requireSignatureOnRegistration: z.boolean().optional(),
    requireSignatureOnFirstBooking: z.boolean().optional(),
  }).strict().optional(),
  taxAndTipping: z.object({
    salesTaxIncluded: z.boolean().optional(),
    defaultTaxRatePercent: z.number().finite().min(0).max(100).optional(),
    applyTaxToCredits: z.boolean().optional(),
    tippingEnabled: z.boolean().optional(),
    tipPresets: z.array(nonNegativeAmount).max(20).optional(),
  }).strict().optional(),
}).strict().refine((value) => Object.keys(value).length > 0)

export async function GET(): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'org.settings.read')

    const service = createOrganizationService()
    const policies = await service.getPolicies(tenantCtx.organizationId)

    if (!policies) {
      return NextResponse.json({ error: 'Organization not found', code: 'ORGANIZATION_NOT_FOUND' }, { status: 404 })
    }

    return NextResponse.json(policies, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function PUT(req: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'org.settings.write')

    const body = policyUpdateSchema.parse(await req.json().catch(() => null))
    const service = createOrganizationService()
    const updatedSettings = await service.updatePolicies(tenantCtx.organizationId, body)

    if (!updatedSettings) {
      return NextResponse.json({ error: 'Organization not found', code: 'ORGANIZATION_NOT_FOUND' }, { status: 404 })
    }

    return NextResponse.json({
      settings: updatedSettings,
      message: 'Studio policies and preferences updated successfully',
    }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

