/**
 * GET /api/impersonate?token=...
 * Receiver endpoint in apps/web for Platform Admin impersonation.
 * Verifies JWT token, ensures membership, creates session, sets cookies, redirects to dashboard.
 */
import { NextRequest, NextResponse } from 'next/server'
import { platformPrisma as prisma } from '@stuvin/db'
import { createHmac, randomBytes } from 'crypto'
import { createSignedImpersonationToken, resolvePlatformPermissions } from '@stuvin/auth'

function signSessionToken(token: string): string {
  const secret = process.env.BETTER_AUTH_SECRET || 'dev_secret_replace_in_production'
  const sig = createHmac('sha256', secret).update(token).digest('base64')
  return `${token}.${sig}`
}


interface ImpersonateTokenPayload {
  type: string
  sessionId?: string
  adminId: string
  adminEmail: string
  targetOrgId: string
  targetOrgSlug: string
  mode?: 'OBSERVE' | 'ACT'
  exp?: number
}

function verifyJwt(token: string, secret: string): ImpersonateTokenPayload | null {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const [headerB64, payloadB64, sigB64] = parts

    if (!headerB64 || !payloadB64 || !sigB64) return null

    const data = `${headerB64}.${payloadB64}`
    const expectedSig = createHmac('sha256', secret)
      .update(data)
      .digest('base64url')

    if (sigB64 !== expectedSig) return null

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as ImpersonateTokenPayload
    if (payload.exp && payload.exp < Date.now() / 1000) return null

    return payload
  } catch {
    return null
  }
}

export async function GET(request: NextRequest) {
  try {
    const token = request.nextUrl.searchParams.get('token')
    if (!token) {
      return NextResponse.json({ error: 'Missing token' }, { status: 400 })
    }

  const rawSecret = process.env.IMPERSONATE_SECRET
  if (!rawSecret && process.env.NODE_ENV === 'production') {
    return NextResponse.json(
      { error: 'Impersonation service is not configured in production', code: 'IMPERSONATION_UNAVAILABLE' },
      { status: 503 },
    )
  }
  const secret = rawSecret || 'dev-impersonate-secret-change-in-prod'

  const payload = verifyJwt(token, secret)
  if (!payload || payload.type !== 'impersonate') {
    return NextResponse.json({ error: 'Invalid or expired token' }, { status: 401 })
  }

  const { adminId, targetOrgId } = payload

  // 1. Verify user is super admin or authorized platform admin
  const user = await prisma.user.findUnique({
    where: { id: adminId },
    select: { id: true, isSuperAdmin: true, email: true },
  })

  if (!user) {
    return NextResponse.json({ error: 'User not found' }, { status: 404 })
  }

  if (!user.isSuperAdmin) {
    const authCtx = await resolvePlatformPermissions(adminId)
    const hasPerm =
      authCtx?.permissions.includes('impersonation.start') ||
      authCtx?.permissions.includes('impersonation.observe') ||
      authCtx?.permissions.includes('impersonation.act') ||
      authCtx?.permissions.includes('*')
    if (!hasPerm) {
      return NextResponse.json({ error: 'User is not authorized for Impersonation' }, { status: 403 })
    }
  }

  // 2. Verify target org exists
  const org = await prisma.organization.findUnique({
    where: { id: targetOrgId },
  })

  if (!org) {
    return NextResponse.json({ error: 'Target studio not found' }, { status: 404 })
  }

  // 3. Ensure membership exists for admin in this org (grant ADMIN if not present)
  let membership = await prisma.membership.findFirst({
    where: {
      userId: adminId,
      organizationId: targetOrgId,
      deletedAt: null,
    },
  })

  if (!membership) {
    membership = await prisma.membership.create({
      data: {
        userId: adminId,
        organizationId: targetOrgId,
        role: 'ADMIN',
      },
    })
  }

  // 4. Create Better Auth session
  const sessionToken = randomBytes(32).toString('hex')
  const expiresAt = new Date(Date.now() + 4 * 60 * 60 * 1000) // 4 hours

  await prisma.session.create({
    data: {
      userId: adminId,
      token: sessionToken,
      expiresAt,
      ipAddress: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null,
      userAgent: request.headers.get('user-agent') ?? null,
    },
  })

  // 5. Build response and set cookies (land directly on studio dashboard)
  const returnUrlParam = request.nextUrl.searchParams.get('returnUrl') || request.nextUrl.searchParams.get('redirect') || '/dashboard'
  const port = request.nextUrl.port ? `:${request.nextUrl.port}` : ':4000'
  const proto = request.headers.get('x-forwarded-proto') || (request.nextUrl.protocol ? request.nextUrl.protocol.replace(':', '') : 'http')
  const hostHeader = request.headers.get('host') || request.nextUrl.host || ''

  let redirectUrl: URL
  if (returnUrlParam.startsWith('http://') || returnUrlParam.startsWith('https://')) {
    redirectUrl = new URL(returnUrlParam)
  } else {
    const hostWithoutPort = hostHeader.split(':')[0] ?? ''
    const currentSlug = org.slug
    const baseOrigin = hostWithoutPort.includes(currentSlug)
      ? `${proto}://${hostHeader}`
      : (process.env.NODE_ENV === 'production'
          ? `https://${currentSlug}.${process.env.APP_DOMAIN || 'stuvin.com'}`
          : `http://${currentSlug}.localhost${port}`)

    const cleanPath = returnUrlParam.startsWith('/') ? returnUrlParam : `/${returnUrlParam}`
    redirectUrl = new URL(cleanPath, baseOrigin)
  }

  const response = NextResponse.redirect(redirectUrl)

  // Better Auth session cookie — MUST be signed using HMAC-SHA256 for Better Auth verification
  const signedSessionCookie = signSessionToken(sessionToken)
  response.cookies.set('better-auth.session_token', signedSessionCookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  })

  // Impersonate flag cookie (for UI banner)
  response.cookies.set('x-impersonate-active', 'true', {
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  })

  // Cryptographically signed impersonation token (P0-1 Session Integrity)
  const impersonateMode = payload.mode ?? 'OBSERVE'
  const signedToken = createSignedImpersonationToken(
    {
      sessionId: payload.sessionId ?? `imp_${Date.now()}`,
      actorId: adminId,
      targetOrgId,
      mode: impersonateMode,
      issuedAt: Date.now(),
      expiresAt: expiresAt.getTime(),
    },
    secret,
  )

  response.cookies.set('x-impersonate-token', signedToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  })

  // Impersonate mode cookie (checked against signed token for tamper detection)
  response.cookies.set('x-impersonate-mode', impersonateMode, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  })

  response.cookies.set('x-impersonate-ui-mode', impersonateMode, {
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  })

  response.cookies.set('x-impersonate-admin-email', user.email, {
    httpOnly: false,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: expiresAt,
  })

    return response
  } catch (err: unknown) {
    const error = err as Error
    console.error('[Impersonate Route Error]', error)
    return NextResponse.json(
      {
        error: error.message || 'Internal Server Error',
        stack: error.stack,
      },
      { status: 500 },
    )
  }
}
