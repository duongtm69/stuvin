import { type NextRequest } from 'next/server'
import { MarketingDeliveryWebhookService } from '@stuvin/marketing'
import { handleApiError } from '@/lib/api-response'

export async function POST(req: NextRequest): Promise<Response> {
  try {
    if (Number(req.headers.get('content-length')) > 262144) return Response.json({ error: 'Payload too large' }, { status: 413 })
    const reader = req.body?.getReader()
    const chunks: Uint8Array[] = []
    let size = 0
    if (reader) {
      try {
        while (true) {
          const part = await reader.read()
          if (part.done) break
          size += part.value.byteLength
          if (size > 262144) { await reader.cancel(); return Response.json({ error: 'Payload too large' }, { status: 413 }) }
          chunks.push(part.value)
        }
      } finally { reader.releaseLock() }
    }
    const rawBody = Buffer.concat(chunks).toString('utf8')
    const result = await new MarketingDeliveryWebhookService().handle(rawBody, {
      id: req.headers.get('svix-id') ?? '', signature: req.headers.get('svix-signature') ?? '', timestamp: req.headers.get('svix-timestamp') ?? '',
    })
    return Response.json({ success: true, data: result })
  } catch (err) {
    return handleApiError(err)
  }
}
