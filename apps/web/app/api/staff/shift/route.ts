import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { requireTenant } from '@/lib/tenant'
import { auth, requirePermission } from '@stuvin/auth'
import { StaffShiftService } from '@stuvin/team'
import { handleApiError } from '@/lib/api-response'

export const dynamic = 'force-dynamic'

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })

    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'team.read')

    const overview = await StaffShiftService.getShiftOverview(tenantCtx.organizationId, session.user.id)

    return NextResponse.json(overview, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const tenantCtx = await requireTenant()
    const reqHeaders = await headers()
    const session = await auth.api.getSession({ headers: reqHeaders })

    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, { status: 401 })
    }

    await requirePermission(session.user.id, tenantCtx.organizationId, 'team.write')

    const body = await req.json()
    const { action, notes } = body // 'clock_in' | 'clock_out'

    if (action !== 'clock_in' && action !== 'clock_out') {
      return NextResponse.json({ error: 'Invalid action. Must be clock_in or clock_out', code: 'INVALID_REQUEST' }, { status: 400 })
    }

    if (action === 'clock_in') {
      const result = await StaffShiftService.clockIn(
        tenantCtx.organizationId,
        { id: session.user.id, name: session.user.name },
        { notes, timezone: tenantCtx.timezone },
      )

      if (result.alreadyClockedIn) {
        return NextResponse.json({
          activeShift: result.shift,
          message: 'Already clocked in',
        }, { status: 200 })
      }

      return NextResponse.json(
        {
          activeShift: result.shift,
          message: 'Clocked in successfully',
        },
        { status: 201 },
      )
    } else if (action === 'clock_out') {
      const completedShift = await StaffShiftService.clockOut(
        tenantCtx.organizationId,
        session.user.id,
        { notes },
      )

      if (!completedShift) {
        return NextResponse.json(
          { error: 'No active clock-in shift found to clock out from', code: 'NO_ACTIVE_SHIFT' },
          { status: 400 },
        )
      }

      return NextResponse.json({
        completedShift,
        message: 'Clocked out successfully',
      }, { status: 200 })
    }

    return NextResponse.json({ error: 'Invalid action. Must be clock_in or clock_out', code: 'INVALID_REQUEST' }, { status: 400 })
  } catch (err) {
    return handleApiError(err)
  }
}

