import { type NextRequest } from 'next/server'
import { prisma } from '@stuvin/db'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest): Promise<Response> {
  const { searchParams } = new URL(req.url)
  const email = (searchParams.get('email') || '').trim().toLowerCase()

  if (!email || !email.includes('@') || email.length < 5) {
    return Response.json({ exists: false, valid: false }, { status: 200 })
  }

  try {
    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true },
    })

    return Response.json({
      exists: Boolean(user),
      valid: true,
    })
  } catch (error) {
    console.error('[API /api/auth/check-email] Error:', error)
    return Response.json({ exists: false, valid: true }, { status: 200 })
  }
}
