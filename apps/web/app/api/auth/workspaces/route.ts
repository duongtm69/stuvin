/**
 * apps/web/app/api/auth/workspaces/route.ts
 *
 * Returns all active workspaces & roles plus persisted context for the current authenticated user.
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth, getUserWorkspaceContext } from '@stuvin/auth'

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized', workspaces: [] }, { status: 401 })
    }

    const { lastWorkspaceId, lastExperience, workspaces } = await getUserWorkspaceContext(session.user.id)

    return Response.json({
      userId: session.user.id,
      userEmail: session.user.email,
      userName: session.user.name,
      sessionToken: session.session.token,
      totalCount: workspaces.length,
      lastWorkspaceId,
      lastExperience,
      workspaces,
    })
  } catch (err) {
    console.error('[API /api/auth/workspaces] Error resolving workspaces:', err)
    return Response.json({ error: 'Internal server error', workspaces: [] }, { status: 500 })
  }
}
