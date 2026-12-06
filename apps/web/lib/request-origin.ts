import type { NextRequest } from 'next/server'

/** The tenant proxy resolves Host; Next.js may expose its internal loopback address in nextUrl. */
export function hasSameRequestOrigin(req: NextRequest): boolean {
  const host = req.headers.get('host') ?? req.nextUrl.host
  if (!host || /[\s,/@\\?#]/.test(host)) return false
  try { return req.headers.get('origin') === new URL(`${req.nextUrl.protocol}//${host}`).origin }
  catch { return false }
}
