import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@stuvin/db'
import crypto from 'crypto'

export const dynamic = 'force-dynamic'

/**
 * GET /api/auth/session-handoff?token=...&redirect=...
 *
 * Secure cross-subdomain session handoff for local development & multi-tenant environments.
 * When a user authenticates on root localhost:4000 and is redirected to a studio subdomain
 * (e.g. pilot-studio.localhost:4000), this endpoint sets the host-specific better-auth cookie
 * on the destination origin and redirects cleanly to the desired dashboard without session loss.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url)
  const token = searchParams.get('token')
  const redirectPath = searchParams.get('redirect') || '/dashboard'

  // Validate redirect is a relative path to prevent open redirect vulnerabilities
  const safeRedirect = redirectPath.startsWith('/') && !redirectPath.startsWith('//')
    ? redirectPath
    : '/dashboard'

  if (!token) {
    return NextResponse.redirect(new URL('/login', request.url))
  }

  try {
    const session = await prisma.session.findUnique({
      where: { token },
      include: { user: true },
    })

    if (!session || session.expiresAt < new Date()) {
      return NextResponse.redirect(new URL('/login?error=session_expired', request.url))
    }

    const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || request.nextUrl.host
    const proto = request.headers.get('x-forwarded-proto') || (request.nextUrl.protocol ? request.nextUrl.protocol.replace(':', '') : 'http')
    const redirectUrl = new URL(safeRedirect, `${proto}://${host}`)

    const response = NextResponse.redirect(redirectUrl)

    const secret = process.env.BETTER_AUTH_SECRET
    if (!secret && process.env.NODE_ENV === 'production') {
      throw new Error('BETTER_AUTH_SECRET is required in production')
    }
    const resolvedSecret = secret || 'dev_secret_replace_in_production'
    const signature = crypto.createHmac('sha256', resolvedSecret).update(session.token).digest('base64')
    const signedCookieValue = `${session.token}.${signature}`

    response.cookies.set('better-auth.session_token', signedCookieValue, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      expires: session.expiresAt,
    })

    return response
  } catch (error) {
    console.error('[Session Handoff API] Error transferring session:', error)
    return NextResponse.redirect(new URL('/login', request.url))
  }
}
