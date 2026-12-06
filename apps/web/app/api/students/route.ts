import { type NextRequest } from 'next/server'

/**
 * /api/students is deprecated in favour of /api/customers.
 * Redirect all requests permanently preserving tenant host header.
 */
export async function GET(req: NextRequest): Promise<Response> {
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || req.nextUrl.host
  const proto = req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '')
  const redirectUrl = `${proto}://${host}/api/customers${req.nextUrl.search}`
  return Response.redirect(redirectUrl, 308)
}

export async function POST(req: NextRequest): Promise<Response> {
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || req.nextUrl.host
  const proto = req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '')
  const redirectUrl = `${proto}://${host}/api/customers`
  return Response.redirect(redirectUrl, 308)
}
