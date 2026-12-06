/**
 * apps/web/app/api/appointments/simple/route.ts
 *
 * STUVIN — Simple Appointments Route DECOMMISSIONED / DISABLED
 * D03-FIND-07: Disconnected legacy model decommissioned to eliminate independent write authority.
 * All appointments must use canonical /api/appointments.
 */
import { type NextRequest } from 'next/server'

export async function GET(_req: NextRequest): Promise<Response> {
  return Response.json(
    { success: false, error: 'Endpoint decommissioned. Use canonical /api/appointments.' },
    { status: 410 },
  )
}

export async function POST(_req: NextRequest): Promise<Response> {
  return Response.json(
    { success: false, error: 'Endpoint decommissioned. Use canonical /api/appointments.' },
    { status: 410 },
  )
}

export async function PATCH(_req: NextRequest): Promise<Response> {
  return Response.json(
    { success: false, error: 'Endpoint decommissioned. Use canonical /api/appointments.' },
    { status: 410 },
  )
}

