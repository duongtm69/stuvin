/**
 * apps/web/app/api/analytics/franchise/route.ts
 *
 * STUVIN Parity — Multi-Branch Franchise Rollup API
 *
 * Provides studio owners with consolidated metrics across all their branches:
 * - Consolidated Revenue
 * - Consolidated Active Memberships
 * - Consolidated Attendance Count
 * - Branch-by-branch performance breakdown
 */

import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth, requirePermission } from '@stuvin/auth'
import { FranchiseRollupService } from '@stuvin/analytics'
import { handleApiError } from '@/lib/api-response'

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const { searchParams } = new URL(req.url)
    const days = Number(searchParams.get('days') ?? '30')
    if (!Number.isInteger(days) || days < 1 || days > 365) return Response.json({ error: 'days phải từ 1 đến 365' }, { status: 400 })
    const endDate = new Date()
    const startDate = new Date(endDate.getTime() - days * 24 * 60 * 60 * 1000)

    const service = new FranchiseRollupService((userId, organizationId, tx) => requirePermission(userId, organizationId, 'analytics.read', tx))
    const rollup = await service.getFranchiseRollup(session.user.id, {
      startDate,
      endDate,
    })

    return Response.json({
      success: true,
      rollup,
    }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (err) {
    return handleApiError(err)
  }
}
