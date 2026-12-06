import { NextRequest, NextResponse } from 'next/server'
import { headers, cookies } from 'next/headers'
import { z } from 'zod'
import { auth } from '@stuvin/auth'
import { platformPrisma as prisma } from '@stuvin/db'
import { getTenantContext } from '@/lib/tenant'

export const dynamic = 'force-dynamic'

const profileUpdateSchema = z.object({
  firstName: z.string().min(1, 'First name is required').max(100),
  lastName: z.string().max(100).optional().default(''),
  timezone: z.string().optional().default('Asia/Bangkok'),
  dateFormat: z.string().optional().default('en'),
  language: z.string().optional().default('en'),
})

export async function GET(_request: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: {
        id: true,
        name: true,
        email: true,
        image: true,
        createdAt: true,
      },
    })

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 })
    }

    // Split name into first and last name
    const parts = user.name.trim().split(/\s+/)
    const lastName = parts.length > 1 ? parts.pop() || '' : ''
    const firstName = parts.join(' ') || user.name

    const tenant = await getTenantContext()
    const cookieStore = await cookies()
    const currentLocale = cookieStore.get('stuvin_locale')?.value || 'en'
    const currentTz = cookieStore.get('stuvin_timezone')?.value || tenant?.timezone || 'Asia/Bangkok'
    const currentDateFormat = cookieStore.get('stuvin_date_format')?.value || (currentLocale === 'vi' ? 'vi' : 'en')

    return NextResponse.json({
      success: true,
      data: {
        id: user.id,
        firstName,
        lastName,
        name: user.name,
        email: user.email,
        image: user.image,
        timezone: currentTz,
        dateFormat: currentDateFormat,
        language: currentLocale,
        createdAt: user.createdAt,
      },
    })
  } catch (error: unknown) {
    console.error('[API Profile] Error getting profile:', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 })
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await request.json()
    const parsed = profileUpdateSchema.safeParse(body)

    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Dữ liệu không hợp lệ', details: parsed.error.format() },
        { status: 400 },
      )
    }

    const { firstName, lastName, timezone, dateFormat, language } = parsed.data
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

    // 2. Synchronize fullName to user's CustomerProfile records across studios
    await prisma.customerProfile.updateMany({
      where: { userId: session.user.id },
      data: { fullName },
    }).catch((err) => {
      console.warn('[API Profile] Could not sync customer profile names:', err)
    })

    const response = NextResponse.json({
      success: true,
      message: 'Profile updated successfully',
      data: {
        ...updatedUser,
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        timezone,
        dateFormat,
        language,
      },
    })

    // 3. Set persistent cookies for locale, timezone, and date format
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

    if (timezone) {
      response.cookies.set('stuvin_timezone', timezone, {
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
    console.error('[API Profile] Error updating profile:', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Internal server error' }, { status: 500 })
  }
}
