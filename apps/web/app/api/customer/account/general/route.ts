import { NextRequest, NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth } from '@stuvin/auth'
import { platformPrisma as prisma } from '@stuvin/db'

export const dynamic = 'force-dynamic'

const generalUpdateSchema = z.object({
  firstName: z.string().min(1, 'First name is required').max(100),
  lastName: z.string().max(100).optional().default(''),
  dateFormat: z.string().optional().default('en'),
  language: z.string().optional().default('en'),
})

export async function PATCH(request: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json()
    const parsed = generalUpdateSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Dữ liệu không hợp lệ', details: parsed.error.format() },
        { status: 400 },
      )
    }

    const { firstName, lastName, dateFormat, language } = parsed.data
    const fullName = `${firstName.trim()} ${lastName.trim()}`.trim()

    // 1. Update User table
    const updatedUser = await prisma.user.update({
      where: { id: session.user.id },
      data: {
        name: fullName,
      },
      select: {
        id: true,
        name: true,
        email: true,
        image: true,
      },
    })

    // 2. Synchronize fullName across CustomerProfile records of this user
    await prisma.customerProfile.updateMany({
      where: { userId: session.user.id },
      data: { fullName },
    }).catch((err) => {
      console.warn('[API Account General] Could not sync customer profile names:', err)
    })

    const response = NextResponse.json({
      success: true,
      message: 'General info updated successfully',
      data: {
        ...updatedUser,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        dateFormat,
        language,
      },
    })

    // 3. Set persistent cookies for locale and date format
    if (language === 'vi' || language === 'en') {
      response.cookies.set('stuvin_locale', language, {
        path: '/',
        maxAge: 31536000,
        sameSite: 'lax',
      })
      response.cookies.set('NEXT_LOCALE', language, {
        path: '/',
        maxAge: 31536000,
        sameSite: 'lax',
      })
    }

    if (dateFormat) {
      response.cookies.set('stuvin_date_format', dateFormat, {
        path: '/',
        maxAge: 31536000,
        sameSite: 'lax',
      })
    }

    return response
  } catch (error: unknown) {
    console.error('[API Account General] Error updating general info:', error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Internal server error' },
      { status: 500 },
    )
  }
}
