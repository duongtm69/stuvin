/**
 * apps/web/app/api/auth/workspaces/context/route.ts
 *
 * STUVIN P1.5 — Workspace Context Persistence API
 * Saves lastWorkspaceId and lastExperience on the authenticated User record.
 */
import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { auth } from '@stuvin/auth'
import { prisma } from '@stuvin/db'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session?.user) {
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    const body = await req.json()
    const { workspaceId, experience } = body

    if (!workspaceId && !experience) {
      return Response.json({ error: 'Missing workspaceId or experience' }, { status: 400 })
    }

    await prisma.user.update({
      where: { id: session.user.id },
      data: {
        ...(workspaceId ? { lastWorkspaceId: workspaceId } : {}),
        ...(experience ? { lastExperience: experience } : {}),
      },
    })

    return Response.json({
      success: true,
      lastWorkspaceId: workspaceId,
      lastExperience: experience,
    })
  } catch (err) {
    console.error('[API /api/auth/workspaces/context] Error:', err)
    return Response.json({ error: 'Internal server error' }, { status: 500 })
  }
}
