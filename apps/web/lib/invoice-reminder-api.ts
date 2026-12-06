import { hasSameRequestOrigin } from './request-origin'
import { type NextRequest } from 'next/server'
import { auth } from '@stuvin/auth'
import { InvoiceReminderError } from '@stuvin/finance'
import { EmailJournalError } from '@stuvin/notification'
import { z } from 'zod'
import { requireTenant } from './tenant'
import { handleApiError } from './api-response'
import { queueInvoiceReminder } from './invoice-reminder-service'
import { type EmailDeliveryRuntime, createEmailDeliveryRuntime } from './email-delivery-service'
const headers = { 'Cache-Control': 'private, no-store' }
const inputSchema = z.object({ invoiceId: z.string().min(1).max(200), action: z.literal('SEND_REMINDER'), commandKey: z.string().uuid(), confirmed: z.literal(true) }).strict()
export function createInvoiceReminderRoute(runtimeFactory: () => EmailDeliveryRuntime = createEmailDeliveryRuntime) {
  return async function POST(req: NextRequest) {
    try {
      const session = await auth.api.getSession({ headers: req.headers })
      if (!session?.user) return Response.json({ error: 'Unauthorized' }, { status: 401, headers })
      const { organizationId } = await requireTenant()
      if (!hasSameRequestOrigin(req)) return Response.json({ error: 'Yêu cầu không hợp lệ.' }, { status: 403, headers })
      const reader = req.body?.getReader(); if (!reader) return Response.json({ error: 'Thiếu thông tin nhắc nợ.' }, { status: 400, headers })
      const chunks: Uint8Array[] = []; let size = 0
      try { while (true) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength
        if (size > 4096) { await reader.cancel(); return Response.json({ error: 'Yêu cầu quá lớn.' }, { status: 413, headers }) } chunks.push(part.value)
      } } finally { reader.releaseLock() }
      let body: unknown
      try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return Response.json({ error: 'Dữ liệu không hợp lệ.' }, { status: 400, headers }) }
      const input = inputSchema.parse(body)
      if (req.headers.get('idempotency-key') !== input.commandKey) return Response.json({ error: 'Mã nhắc nợ không khớp.' }, { status: 400, headers })
      const result = await queueInvoiceReminder(organizationId, session.user.id, input.invoiceId, input.commandKey, runtimeFactory)
      return Response.json(result, { status: ['PENDING', 'PROCESSING'].includes(result.status) ? 202 : 200, headers })
    } catch (error) {
      if (error instanceof InvoiceReminderError) return Response.json({ error: error.message, code: error.code }, { status: error.status, headers })
      if (error instanceof EmailJournalError) return Response.json({ error: 'Chưa thể lưu yêu cầu email. Cần kiểm tra cấu hình hoặc đối soát.', code: error.code }, { status: error.code === 'EMAIL_COMMAND_CONFLICT' ? 409 : 503, headers })
      const response = handleApiError(error); response.headers.set('Cache-Control', 'private, no-store'); return response
    }
  }
}
