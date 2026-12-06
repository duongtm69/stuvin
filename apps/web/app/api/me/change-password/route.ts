import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth, verifyPassword, hashPassword } from '@stuvin/auth'
import { prisma } from '@stuvin/db'

export const dynamic = 'force-dynamic'

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Old password is required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters'),
})

export async function POST(request: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json()
    const parsed = changePasswordSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Dữ liệu không hợp lệ', details: parsed.error.format() },
        { status: 400 },
      )
    }

    const { currentPassword, newPassword } = parsed.data

    // Try Better Auth first
    try {
      await auth.api.changePassword({
        body: {
          currentPassword,
          newPassword,
          revokeOtherSessions: false,
        },
        headers: await headers(),
      })

      return NextResponse.json({
        success: true,
        message: 'Đổi mật khẩu thành công',
      })
    } catch {
      // Fallback to direct DB account verification and update
      const account = await prisma.account.findFirst({
        where: { userId: session.user.id },
      })

      if (!account || !account.password) {
        return NextResponse.json(
          { error: 'Tài khoản chưa được thiết lập mật khẩu (đăng nhập qua mạng xã hội).' },
          { status: 400 },
        )
      }

      const match = await verifyPassword(currentPassword, account.password)
      if (!match) {
        return NextResponse.json(
          { error: 'Mật khẩu hiện tại không chính xác' },
          { status: 400 },
        )
      }

      const hashed = await hashPassword(newPassword)
      await prisma.account.update({
        where: { id: account.id },
        data: { password: hashed },
      })

      return NextResponse.json({
        success: true,
        message: 'Đổi mật khẩu thành công',
      })
    }
  } catch (error: unknown) {
    console.error('[API Change Password] Error:', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 })
  }
}
