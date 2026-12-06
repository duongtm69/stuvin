import {
  MemberProviderWebhookService,
  MemberSubscriptionDomainError,
  MEMBER_PROVIDER_WEBHOOK_BODY_LIMIT,
} from '@stuvin/finance'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    if (
      req.headers.get('content-encoding') &&
      req.headers.get('content-encoding') !== 'identity'
    )
      return Response.json(
        { error: 'Compressed webhooks are not supported' },
        { status: 415 },
      )
    if (
      !req.headers
        .get('content-type')
        ?.toLowerCase()
        .startsWith('application/json')
    )
      return Response.json({ error: 'JSON webhook required' }, { status: 415 })
    const length = req.headers.get('content-length')
    if (
      length &&
      (!/^\d+$/.test(length) ||
        Number(length) > MEMBER_PROVIDER_WEBHOOK_BODY_LIMIT)
    )
      return Response.json(
        { error: 'Webhook payload is too large' },
        { status: 413 },
      )
    const reader = req.body?.getReader()
    if (!reader)
      return Response.json(
        { error: 'Webhook body is required' },
        { status: 400 },
      )
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        size += value.byteLength
        if (size > MEMBER_PROVIDER_WEBHOOK_BODY_LIMIT) {
          await reader.cancel()
          return Response.json(
            { error: 'Webhook payload is too large' },
            { status: 413 },
          )
        }
        chunks.push(value)
      }
    } finally {
      reader.releaseLock()
    }
    let raw: string
    try {
      raw = new TextDecoder('utf-8', { fatal: true }).decode(
        Buffer.concat(chunks),
      )
    } catch {
      return Response.json({ error: 'Invalid UTF-8 body' }, { status: 400 })
    }
    const received = await new MemberProviderWebhookService().receive(
      raw,
      req.headers.get('stripe-signature'),
    )
    return Response.json(
      {
        received: true,
        eventId: received.eventId,
        status: received.status,
        duplicate: received.duplicate,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (error) {
    if (error instanceof MemberSubscriptionDomainError)
      return Response.json({ error: error.code }, { status: error.statusCode })
    // Provider retries persistence failures. No payload or secret is logged.
    return Response.json(
      { error: 'MEMBER_WEBHOOK_PERSISTENCE_UNAVAILABLE' },
      { status: 503 },
    )
  }
}
