import { NextResponse } from 'next/server'
import { getTenantContext } from '@/lib/tenant'
import { withTenantContext } from '@stuvin/db'
import { handleApiError } from '@/lib/api-response'
import { CANONICAL_PLAN_CATALOG_V1, resolveEffectivePlanTier } from '@stuvin/auth'

export const dynamic = 'force-dynamic'

/**
 * GET /api/portal/branding
 *
 * Public/Portal endpoint to get studio branding and white-label status.
 */
export async function GET() {
  try {
    const tenant = await getTenantContext()
    if (!tenant) {
      return NextResponse.json({
        name: 'STUVIN',
        logo: null,
        canRemoveBranding: false,
        hideBranding: false,
        primaryColor: null,
        welcomeMessage: '',
      })
    }

    const [platformSub, org] = await withTenantContext(tenant.organizationId, (tx) => Promise.all([
      tx.platformSubscription.findUnique({
        where: { organizationId: tenant.organizationId },
        select: { planTier: true, status: true, currentPeriodEnd: true },
      }),
      tx.organization.findUnique({
        where: { id: tenant.organizationId },
        select: { name: true, logo: true, planTier: true, settings: true },
      }),
    ]))

    if (!org) return NextResponse.json({ error: 'Organization not found' }, { status: 404 })

    const planTier = resolveEffectivePlanTier({
      planTier: org?.planTier,
      platformSubscription: platformSub,
    })

    const planDef = CANONICAL_PLAN_CATALOG_V1[planTier] || CANONICAL_PLAN_CATALOG_V1.FREE
    const canRemoveBranding = Boolean(planDef.brandingBehavior?.canRemoveBranding)

    const orgSettings = (org?.settings && typeof org.settings === 'object') ? (org.settings as Record<string, unknown>) : {}
    const brandSettings = (orgSettings.brand && typeof orgSettings.brand === 'object') ? (orgSettings.brand as Record<string, unknown>) : {}
    const portalSettings = (orgSettings.portal && typeof orgSettings.portal === 'object') ? (orgSettings.portal as Record<string, unknown>) : {}
    const removeBrandingConfigured = brandSettings.removeBranding === true

    const hideBranding = canRemoveBranding && removeBrandingConfigured

    return NextResponse.json({
      name: org?.name || tenant.name,
      logo: org?.logo || null,
      canRemoveBranding,
      hideBranding,
      primaryColor: typeof brandSettings.primaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(brandSettings.primaryColor)
        ? brandSettings.primaryColor : null,
      welcomeMessage: typeof portalSettings.welcomeMessage === 'string' ? portalSettings.welcomeMessage : '',
    })
  } catch (err) {
    return handleApiError(err)
  }
}
