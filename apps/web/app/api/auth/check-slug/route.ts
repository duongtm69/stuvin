import { type NextRequest } from 'next/server'
import { prisma } from '@stuvin/db'

const RESERVED_SLUGS = new Set([
  'www',
  'api',
  'app',
  'admin',
  'login',
  'register',
  'signup',
  'signin',
  'auth',
  'support',
  'billing',
  'help',
  'mail',
  'blog',
  'docs',
  'community',
  'open-source',
  'security',
  'developers',
  'stuvin',
  'status',
  'portal',
  'dashboard',
  'customer',
  'host',
  'studio',
  'system',
])

export async function GET(req: NextRequest): Promise<Response> {
  const { searchParams } = new URL(req.url)
  const slug = (searchParams.get('slug') || '').trim().toLowerCase()

  if (!slug) {
    return Response.json({ available: false, reason: 'empty' }, { status: 200 })
  }

  if (slug.length < 3) {
    return Response.json({ available: false, reason: 'too_short' }, { status: 200 })
  }

  if (slug.length > 50) {
    return Response.json({ available: false, reason: 'too_long' }, { status: 200 })
  }

  const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
  if (!slugRegex.test(slug)) {
    return Response.json({ available: false, reason: 'invalid_format' }, { status: 200 })
  }

  if (RESERVED_SLUGS.has(slug)) {
    return Response.json({ available: false, reason: 'reserved' }, { status: 200 })
  }

  const existingOrg = await prisma.organization.findUnique({
    where: { slug },
    select: { id: true },
  })

  if (existingOrg) {
    return Response.json({ available: false, reason: 'already_taken' }, { status: 200 })
  }

  return Response.json({ available: true }, { status: 200 })
}
