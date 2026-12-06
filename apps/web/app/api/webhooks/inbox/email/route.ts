import { type NextRequest } from 'next/server'
import { handleApiError } from '@/lib/api-response'
import { createInboxInboundService } from '@/lib/service-factory'
import { InboundEmailWebhookSchema } from '@stuvin/inbox'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    const webhookSecret = process.env.INBOX_WEBHOOK_SECRET
    if (!webhookSecret) {
      return Response.json(
        { error: 'Webhook secret is not configured on this server', code: 'WEBHOOK_SECRET_UNAVAILABLE' },
        { status: 503 },
      )
    }

    const rawBody = await req.text()
    const signature = req.headers.get('x-webhook-signature') ?? ''

    const service = createInboxInboundService()

    // 1. Verify signature
    const isValid = service.verifyWebhookSignature(rawBody, signature, webhookSecret)
    if (!isValid) {
      return Response.json(
        { error: 'Invalid webhook signature', code: 'WEBHOOK_SIGNATURE_INVALID' },
        { status: 401 },
      )
    }

    // 2. Parse payload
    const body = JSON.parse(rawBody)
    const dto = InboundEmailWebhookSchema.parse(body)

    // 3. Resolve Organization deterministically ONLY from verified destination mailbox (dto.to)
    const organizationId = await service.resolveOrganizationFromMailbox(dto.to)

    const ctx = {
      organizationId,
      userId: 'system-inbound-webhook',
    }

    const message = await service.processInboundEmail(ctx, dto)

    return Response.json({ success: true, messageId: message.id }, { status: 200 })
  } catch (err) {
    return handleApiError(err)
  }
}
