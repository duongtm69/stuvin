import { type NextRequest } from 'next/server'

/**
 * /api/students/[id] is deprecated in favour of /api/customers/[id].
 * Redirect all requests permanently preserving tenant host header.
 * NOTE: /api/students/[id]/enrollments is kept intact (enrollment domain, not redirected).
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || req.nextUrl.host
  const proto = req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '')
  return Response.redirect(`${proto}://${host}/api/customers/${id}`, 308)
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || req.nextUrl.host
  const proto = req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '')
  return Response.redirect(`${proto}://${host}/api/customers/${id}`, 308)
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await params
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || req.nextUrl.host
  const proto = req.headers.get('x-forwarded-proto') || req.nextUrl.protocol.replace(':', '')
  return Response.redirect(`${proto}://${host}/api/customers/${id}`, 308)
}
