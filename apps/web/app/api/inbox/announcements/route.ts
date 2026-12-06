import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { auth } from '@stuvin/auth'
import { prisma } from '@stuvin/db'

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    const webCtx = await requireTenant()
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })

    // Fetch published announcements targeting ALL studios or this organization
    let announcements: Array<{
      id: string
      title: string
      summary: string | null
      body: string
      actionUrl: string | null
      actionLabel: string | null
      targetAudience: string
      status: string
      publishedAt: Date
      authorName: string
    }> = []

    try {
      announcements = await prisma.$queryRaw<typeof announcements>`
        SELECT id, title, summary, body, "actionUrl", "actionLabel",
               "targetAudience", status, "publishedAt", "authorName"
        FROM system_announcements
        WHERE "status" = 'PUBLISHED'
          AND ("targetAudience" = 'ALL' OR ${webCtx.organizationId} = ANY("targetOrgIds"))
        ORDER BY "publishedAt" DESC
        LIMIT 20
      `
    } catch {
      // Table may not exist in all environments — return empty list gracefully
      announcements = []
    }

    return Response.json({ announcements })
  } catch (err) {
    return handleApiError(err)
  }
}
