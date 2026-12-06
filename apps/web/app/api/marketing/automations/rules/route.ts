/**
 * apps/web/app/api/marketing/automations/rules/route.ts
 *
 * STUVIN P1.7 — Marketing Automation Rules Management API
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth, checkPermission } from '@stuvin/auth'
import { platformPrisma as prisma } from '@stuvin/db'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', rules: [] }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const orgId = searchParams.get('organizationId') || req.headers.get('x-organization-id')

    if (!orgId) {
      return Response.json({ error: 'Missing organizationId', rules: [] }, { status: 400 })
    }

    const hasRead = await checkPermission(session.user.id, orgId, 'marketing.read')
    const hasManage = await checkPermission(session.user.id, orgId, 'marketing.manage')
    if (!hasRead && !hasManage) {
      return Response.json(
        { error: 'Forbidden', message: 'You do not have permission to view marketing automation rules for this studio', rules: [] },
        { status: 403 },
      )
    }

    const rules = await prisma.marketingAutomationRule.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: 'asc' },
    })

    return Response.json({
      success: true,
      rules,
    })
  } catch (err) {
    console.error('[API /api/marketing/automations/rules GET] Error:', err)
    return Response.json({ error: 'Internal server error', rules: [] }, { status: 500 })
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json()
    const { ruleId, isActive, templateTitle, templateBody, channel } = body

    if (!ruleId) {
      return Response.json({ error: 'Missing ruleId' }, { status: 400 })
    }

    const rule = await prisma.marketingAutomationRule.findUnique({
      where: { id: ruleId },
    })

    if (!rule) {
      return Response.json({ error: 'Rule not found' }, { status: 404 })
    }

    const hasManage = await checkPermission(session.user.id, rule.organizationId, 'marketing.manage')
    const hasWrite = await checkPermission(session.user.id, rule.organizationId, 'marketing.write')
    if (!hasManage && !hasWrite) {
      return Response.json(
        { error: 'Forbidden', message: 'You do not have permission to update marketing automation rules for this studio' },
        { status: 403 },
      )
    }

    const updated = await prisma.marketingAutomationRule.update({
      where: { id: ruleId },
      data: {
        ...(typeof isActive === 'boolean' ? { isActive } : {}),
        ...(templateTitle ? { templateTitle } : {}),
        ...(templateBody ? { templateBody } : {}),
        ...(channel ? { channel } : {}),
      },
    })

    return Response.json({
      success: true,
      message: 'Đã cập nhật quy tắc tự động hóa thành công!',
      rule: updated,
    })
  } catch (err) {
    console.error('[API /api/marketing/automations/rules POST] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}

