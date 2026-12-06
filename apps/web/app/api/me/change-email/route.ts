import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth, verifyPassword } from '@stuvin/auth'
import { prisma } from '@stuvin/db'

export const dynamic = 'force-dynamic'

const changeEmailSchema = z.object({
  newEmail: z.string().email('Email không đúng định dạng'),
  password: z.string().min(1, 'Vui lòng nhập mật khẩu xác nhận'),
})

export async function POST(request: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json()
    const parsed = changeEmailSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Dữ liệu không hợp lệ', details: parsed.error.format() },
        { status: 400 },
      )
    }

    const { newEmail, password } = parsed.data
    const normalizedEmail = newEmail.toLowerCase().trim()

    // 1. Check if email already in use
    const existing = await prisma.user.findFirst({
      where: {
        email: normalizedEmail,
        id: { not: session.user.id },
      },
    })

    if (existing) {
      return NextResponse.json(
        { error: 'Địa chỉ email này đã được sử dụng bởi một tài khoản khác.' },
        { status: 400 },
      )
    }

    // 2. Verify current user password
    const account = await prisma.account.findFirst({
      where: { userId: session.user.id },
    })

    if (account?.password) {
      const passwordMatch = await verifyPassword(password, account.password)
      if (!passwordMatch) {
        return NextResponse.json(
          { error: 'Mật khẩu xác nhận không chính xác.' },
          { status: 400 },
        )
      }
    }

    // 3. Update User email
    const updatedUser = await prisma.user.update({
      where: { id: session.user.id },
      data: {
        email: normalizedEmail,
      },
      select: {
        id: true,
        name: true,
        email: true,
      },
    })

    // Keep credential accountId aligned with user.id as required by Better Auth
    if (account && account.providerId === 'credential' && account.accountId !== session.user.id) {
      await prisma.account.update({
        where: { id: account.id },
        data: { accountId: session.user.id },
      })
    }

    return NextResponse.json({
      success: true,
      message: 'Email đã được cập nhật thành công.',
      data: updatedUser,
    })
  } catch (error: unknown) {
    console.error('[API Change Email] Error:', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 })
  }
}
