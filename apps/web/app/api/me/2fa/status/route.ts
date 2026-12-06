import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@stuvin/auth'
import { prisma } from '@stuvin/db'

export const dynamic = 'force-dynamic'
export async function GET(request: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: request.headers })
    if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    const user = await prisma.user.findUnique({ where: { id: session.user.id }, select: { studioTwoFactorEnabled: true } })
    const enabled = user?.studioTwoFactorEnabled === true
    return NextResponse.json({ success: true, enabled, method: enabled ? 'AUTHENTICATOR_APP' : 'NONE' }, { headers: { 'cache-control': 'no-store' } })
  } catch {
    return NextResponse.json({ error: 'Unable to load two-step verification.' }, { status: 500 })
  }
}
