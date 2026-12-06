import { hasSameRequestOrigin } from '@/lib/request-origin'
import { type NextRequest } from 'next/server'
import { z } from 'zod'
import { auth, requirePermission } from '@stuvin/auth'
import { InvoiceCollectionService, InvoiceCollectionError, TuitionCollectionError } from '@stuvin/finance'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'

const schema = z.object({
  amount: z.string().regex(/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/),
  currency: z.string().regex(/^[A-Z]{3}$/),
  paymentMethod: z.enum(['CASH', 'BANK_TRANSFER_MANUAL']),
  quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
  commandKey: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
  confirmed: z.literal(true),
  note: z.string().max(1000).optional(),
}).strict()
const privateHeaders = { 'Cache-Control': 'private, no-store' }
type Params = { params: Promise<{ id: string }> }
async function authority(req: NextRequest) {
  const session = await auth.api.getSession({ headers: req.headers })
  if (!session?.user) throw new Error('Unauthorized')
  const tenant = await requireTenant()
  return { actorId: session.user.id, organizationId: tenant.organizationId }
}
function failure(error: unknown) {
  if (error instanceof InvoiceCollectionError || error instanceof TuitionCollectionError)
    return Response.json({ error: error.message, code: error.code }, { status: error.status, headers: privateHeaders })
  const response = handleApiError(error)
  response.headers.set('Cache-Control', 'private, no-store')
  return response
}
export async function GET(req: NextRequest, { params }: Params) {
  try {
    const { actorId, organizationId } = await authority(req), { id } = await params
    return Response.json(await new InvoiceCollectionService().quote(organizationId, actorId, id,
      tx => requirePermission(actorId, organizationId, 'finance.write', tx)), { headers: privateHeaders })
  } catch (error) { return failure(error) }
}
export async function POST(req: NextRequest, { params }: Params) {
  try {
    const { actorId, organizationId } = await authority(req), { id } = await params
    if (!hasSameRequestOrigin(req))
      return Response.json({ error: 'Yêu cầu không hợp lệ.', code: 'ORIGIN_FORBIDDEN' }, { status: 403, headers: privateHeaders })
    await requirePermission(actorId, organizationId, 'finance.write')
    const reader = req.body?.getReader()
    if (!reader) return Response.json({ error: 'Thiếu thông tin xác nhận thu tiền.' }, { status: 400, headers: privateHeaders })
    const chunks: Uint8Array[] = []
    let size = 0
    try {
      while (true) {
        const part = await reader.read()
        if (part.done) break
        size += part.value.byteLength
        if (size > 8192) {
          await reader.cancel()
          return Response.json({ error: 'Yêu cầu quá lớn.' }, { status: 413, headers: privateHeaders })
        }
        chunks.push(part.value)
      }
    } finally { reader.releaseLock() }
    let body: unknown
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')) }
    catch { return Response.json({ error: 'Thông tin thu tiền không hợp lệ.' }, { status: 400, headers: privateHeaders }) }
    const input = schema.parse(body)
    if (req.headers.get('idempotency-key') !== input.commandKey)
      return Response.json({ error: 'Mã xác nhận giao dịch không khớp.', code: 'COLLECTION_COMMAND_MISMATCH' }, { status: 400, headers: privateHeaders })
    return Response.json(await new InvoiceCollectionService().collect(organizationId, actorId, id, input,
      tx => requirePermission(actorId, organizationId, 'finance.write', tx)), { headers: privateHeaders })
  } catch (error) { return failure(error) }
}
