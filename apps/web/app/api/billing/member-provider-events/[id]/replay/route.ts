import { type NextRequest } from 'next/server'
import { headers } from 'next/headers'
import { z } from 'zod'
import { auth, requirePermission } from '@stuvin/auth'
import {
  MemberProviderWebhookService,
  MemberSubscriptionDomainError,
} from '@stuvin/finance'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'
import { checkRateLimit } from '@stuvin/redis'

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await auth.api.getSession({ headers: await headers() })
    if (!session)
      return Response.json({ error: 'Unauthorized' }, { status: 401 })
    const ctx = await requireTenant()
    await requirePermission(
      session.user.id,
      ctx.organizationId,
      'finance.write',
    )
    await requirePermission(
      session.user.id,
      ctx.organizationId,
      'org.settings.write',
    )
    const allowed = await checkRateLimit({
      ip: `${ctx.organizationId}:${session.user.id}`,
      endpoint: 'member-webhook-replay',
      limit: 10,
      windowMs: 60_000,
    })
    if (!allowed)
      return Response.json(
        { error: 'Too many replay requests' },
        { status: 429 },
      )
    const { id } = z
      .object({ id: z.string().min(1).max(200) })
      .parse(await context.params)
    const reader = req.body?.getReader()
    if (!reader)
      return Response.json(
        { error: 'A replay reason is required' },
        { status: 400 },
      )
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > 2048) {
          await reader.cancel()
          return Response.json(
            { error: 'Replay request is too large' },
            { status: 413 },
          )
        }
        chunks.push(value)
      }
    } finally {
      reader.releaseLock()
    }
    let json: unknown
    try {
      json = JSON.parse(
        new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
      )
    } catch {
      return Response.json({ error: 'Invalid JSON' }, { status: 400 })
    }
    const input = z
      .object({ reason: z.string().trim().min(1).max(500) })
      .strict()
      .parse(json)
    const result = await new MemberProviderWebhookService().replay(
      ctx.organizationId,
      id,
      session.user.id,
      input.reason,
    )
    return Response.json(result, { status: 202 })
  } catch (error) {
    if (error instanceof MemberSubscriptionDomainError)
      return Response.json({ error: error.code }, { status: error.statusCode })
    return handleApiError(error)
  }
}
