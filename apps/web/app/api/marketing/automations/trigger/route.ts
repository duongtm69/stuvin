/**
 * apps/web/app/api/marketing/automations/trigger/route.ts
 *
 * STUVIN P1.7 — Trigger Automation Engine Execution API
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth, checkPermission } from '@stuvin/auth'
import { platformPrisma as prisma } from '@stuvin/db'
import { processMarketingAutomationTriggers } from '@/lib/marketing-automation-engine'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json().catch(() => ({}))
    const orgId = body.organizationId || req.headers.get('x-organization-id')

    if (!orgId) {
      return Response.json({ error: 'Missing organizationId' }, { status: 400 })
    }

    const organization = await prisma.organization.findFirst({
      where: { id: orgId, deletedAt: null },
    })

    if (!organization) {
      return Response.json({ error: 'Organization not found' }, { status: 404 })
    }

    const hasManage = await checkPermission(session.user.id, organization.id, 'marketing.manage')
    if (!hasManage) {
      return Response.json(
        { error: 'Forbidden', message: 'You do not have permission to trigger marketing automations for this studio' },
        { status: 403 },
      )
    }

    const report = await processMarketingAutomationTriggers(organization.id)

    return Response.json({
      success: true,
      message: `Đã kích hoạt và xử lý chiến dịch tự động hóa thành công (${report.campaignsDispatched} thông điệp đã gửi).`,
      report,
    })
  } catch (err) {
    console.error('[API /api/marketing/automations/trigger] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}

