import { hasSameRequestOrigin } from './request-origin'
import { type NextRequest } from 'next/server'
import { auth, requirePermission } from '@stuvin/auth'
import { ManualInvoiceService, ManualInvoiceError, manualInvoiceInputSchema } from '@stuvin/finance'
import { z } from 'zod'
import type { Prisma } from '@stuvin/db'
import { requireTenant } from './tenant'
import { handleApiError } from './api-response'
const privateHeaders = { 'Cache-Control': 'private, no-store' }
async function identity(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers })
  if (!session?.user) throw new Error('Unauthorized')
  const tenant = await requireTenant()
  return { actorId: session.user.id, organizationId: tenant.organizationId }
}
function failure(error: unknown) {
  if (error instanceof ManualInvoiceError) return Response.json({ error: error.message, code: error.code }, { status: error.status, headers: privateHeaders })
  const response = handleApiError(error); response.headers.set('Cache-Control', 'private, no-store'); return response
}
const querySchema = z.object({ customerProfileId: z.string().min(1).max(200).optional(), currency: z.string().regex(/^[A-Z]{3}$/).optional(), search: z.string().max(100).default('') }).strict()
export async function manualInvoiceContext(req: NextRequest) {
  try {
    const { actorId, organizationId } = await identity(req)
    const query = querySchema.parse(Object.fromEntries(req.nextUrl.searchParams))
    const authorize = (tx: Prisma.TransactionClient) => requirePermission(actorId, organizationId, 'finance.write', tx)
    const service = new ManualInvoiceService()
    if (query.customerProfileId) {
      if (!query.currency) return Response.json({ error: 'Thiếu tiền tệ của hóa đơn.' }, { status: 400, headers: privateHeaders })
      return Response.json(await service.quote(organizationId, actorId, query.customerProfileId, query.currency, authorize), { headers: privateHeaders })
    }
    return Response.json(await service.options(organizationId, actorId, query.search, authorize), { headers: privateHeaders })
  } catch (error) { return failure(error) }
}
export async function createManualInvoice(req: NextRequest) {
  try {
    const { actorId, organizationId } = await identity(req)
    if (!hasSameRequestOrigin(req)) return Response.json({ error: 'Yêu cầu không hợp lệ.', code: 'ORIGIN_FORBIDDEN' }, { status: 403, headers: privateHeaders })
    await requirePermission(actorId, organizationId, 'finance.write')
    const reader = req.body?.getReader()
    if (!reader) return Response.json({ error: 'Thiếu thông tin tạo hóa đơn.' }, { status: 400, headers: privateHeaders })
    const chunks: Uint8Array[] = []; let size = 0
    try { while (true) { const part = await reader.read(); if (part.done) break; size += part.value.byteLength
      if (size > 8192) { await reader.cancel(); return Response.json({ error: 'Yêu cầu quá lớn.' }, { status: 413, headers: privateHeaders }) } chunks.push(part.value)
    } } finally { reader.releaseLock() }
    let body: unknown
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) } catch { return Response.json({ error: 'Thông tin tạo hóa đơn không hợp lệ.' }, { status: 400, headers: privateHeaders }) }
    const input = manualInvoiceInputSchema.parse(body)
    if (req.headers.get('idempotency-key') !== input.commandKey) return Response.json({ error: 'Mã tạo hóa đơn không khớp.', code: 'INVOICE_COMMAND_MISMATCH' }, { status: 400, headers: privateHeaders })
    const result = await new ManualInvoiceService().create(organizationId, actorId, input, tx => requirePermission(actorId, organizationId, 'finance.write', tx))
    return Response.json(result, { status: result.replayed ? 200 : 201, headers: privateHeaders })
  } catch (error) { return failure(error) }
}
