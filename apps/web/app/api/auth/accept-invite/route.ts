/**
 * apps/web/app/api/auth/accept-invite/route.ts
 * GET /api/auth/accept-invite?token=xxx — Accept invitation
 *
 * Sau khi accept thành công → redirect vào dashboard của org đó.
 * userId lấy từ session hiện tại (user phải đăng nhập trước).
 */
import { NextRequest, NextResponse } from 'next/server'
import { acceptInvitation } from '@stuvin/auth'
import { auth } from '@stuvin/auth'
import { headers } from 'next/headers'

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get('token')
  if (!token) {
    return NextResponse.json({ error: 'Token là bắt buộc' }, { status: 400 })
  }

  // Lấy session để biết userId
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) {
    // Chưa đăng nhập → redirect tới login, giữ token trong redirect_url
    const loginUrl = new URL('/login', request.url)
    loginUrl.searchParams.set('redirect', request.url)
    return NextResponse.redirect(loginUrl)
  }

  try {
    const { membershipId } = await acceptInvitation(token, session.user.id, session.user.email)

    // Redirect về dashboard của org (lấy slug từ invitation trong DB nếu cần)
    // Tạm thời redirect về root
    const successUrl = new URL('/', request.url)
    successUrl.searchParams.set('joined', membershipId)
    return NextResponse.redirect(successUrl)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi không xác định'
    if (message.includes('Identity mismatch')) {
      return NextResponse.json(
        { error: message, code: 'IDENTITY_MISMATCH' },
        { status: 403 },
      )
    }
    if (message.includes('expired')) {
      return NextResponse.json({ error: message, code: 'EXPIRED' }, { status: 400 })
    }
    if (message.includes('revoked')) {
      return NextResponse.json({ error: message, code: 'REVOKED' }, { status: 400 })
    }
    if (message.includes('already been accepted')) {
      return NextResponse.json({ error: message, code: 'ALREADY_ACCEPTED' }, { status: 400 })
    }
    return NextResponse.json({ error: message, code: 'INVALID_TOKEN' }, { status: 400 })
  }
}
