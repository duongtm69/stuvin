/**
 * apps/web/app/api/organization/team/accept/route.ts
 *
 * STUVIN P1.3-D — Accept Team Invitation
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { acceptInvitation, auth, InvitationError } from '@stuvin/auth'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized. Please sign in to accept invitation.' }, { status: 401 })
    }

    const body = await req.json()
    const { token } = body

    if (!token) {
      return Response.json({ error: 'Missing invitation token' }, { status: 400 })
    }

    const result = await acceptInvitation(token, session.user.id, session.user.email)

    return Response.json({
      success: true,
      message: 'Tham gia workspace thành công!',
      organizationId: result.organizationId,
      membershipId: result.membershipId,
    })
  } catch (err) {
    if (err instanceof InvitationError) {
      const message = err.message
      const status = message.includes('Identity mismatch')
        ? 403
        : message.includes('Invalid invitation token')
          ? 404
          : 400
      return Response.json(
        {
          error: message,
          code: message.includes('Identity mismatch') ? 'IDENTITY_MISMATCH' : 'INVALID_INVITATION',
        },
        { status },
      )
    }
    console.error('[API /api/organization/team/accept POST] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}
