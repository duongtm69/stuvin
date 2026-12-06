/**
 * POST /api/impersonate/end
 * End impersonation session in apps/web.
 * Destroys session, deletes cookies, and redirects to login or admin.
 */
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@stuvin/db'

export async function POST(request: NextRequest) {
  const rawCookie = request.cookies.get('better-auth.session_token')?.value
  const sessionToken = rawCookie?.split('.')[0]

  if (sessionToken) {
    await prisma.session.deleteMany({
      where: { token: sessionToken },
    }).catch(() => {})
  }

  const response = NextResponse.json({ success: true })

  response.cookies.delete('better-auth.session_token')
  response.cookies.delete('x-impersonate-token')
  response.cookies.delete('x-impersonate-active')
  response.cookies.delete('x-impersonate-mode')
  response.cookies.delete('x-impersonate-ui-mode')
  response.cookies.delete('x-impersonate-admin-email')

  return response
}
