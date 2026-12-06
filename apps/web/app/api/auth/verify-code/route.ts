import { timingSafeEqual } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@stuvin/db'
import { checkRateLimit } from '@stuvin/redis'
import { z } from 'zod'

export const dynamic = 'force-dynamic'

const schema = z.object({
  email: z.string().trim().email().max(254),
  code: z.string().trim().min(5).max(10),
})

export async function POST(req: NextRequest) {
  try {
    const raw = await req.json().catch(() => ({}))
    const parsed = schema.safeParse(raw)
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: 'Thông tin xác thực không hợp lệ.' },
        { status: 400 },
      )
    }

    const email = parsed.data.email.toLowerCase()
    const inputCode = parsed.data.code.trim()
    const identifier = `signup-otp:${email}`

    const isAllowed = await checkRateLimit({
      ip: `otp-verify:${email}`,
      endpoint: '/api/auth/verify-code',
      limit: 8,
      windowMs: 10 * 60_000,
    })
    if (!isAllowed) {
      return NextResponse.json(
        { success: false, error: 'Quá nhiều lần thử mã xác thực. Vui lòng thử lại sau ít phút.' },
        { status: 429 },
      )
    }

    const record = await prisma.verification.findFirst({
      where: {
        identifier,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    })

    if (!record) {
      return NextResponse.json(
        { success: false, error: 'Mã xác thực không hợp lệ hoặc đã hết hạn.' },
        { status: 400 },
      )
    }

    const expectedBuf = Buffer.from(record.value, 'utf8')
    const providedBuf = Buffer.from(inputCode, 'utf8')
    if (expectedBuf.length !== providedBuf.length || !timingSafeEqual(expectedBuf, providedBuf)) {
      return NextResponse.json(
        { success: false, error: 'Mã xác thực không chính xác.' },
        { status: 400 },
      )
    }

    // Code matches and is valid -> delete OTP so it cannot be reused
    await prisma.verification.delete({ where: { id: record.id } })

    return NextResponse.json({
      success: true,
      verified: true,
      message: 'Xác thực email thành công.',
    })
  } catch (error) {
    console.error('[verify-code] Internal error:', error)
    return NextResponse.json(
      { success: false, error: 'Xác thực thất bại. Vui lòng thử lại.' },
      { status: 500 },
    )
  }
}
