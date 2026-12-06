import { type NextRequest } from 'next/server'
import { checkPermission } from '@stuvin/auth'
import { CustomerDocumentService } from '@stuvin/customer'
import { checkRateLimit } from '@stuvin/redis'
import { documentContext, documentError, readDocumentUpload } from '@/lib/customer-documents'

type Context = { params: Promise<{ id: string }> }

export async function GET(_req: NextRequest, context: Context) {
  try {
    const ctx = await documentContext()
    const { id } = await context.params
    const [documents, canManage] = await Promise.all([
      CustomerDocumentService.list(ctx.organizationId, id),
      checkPermission(ctx.userId, ctx.organizationId, 'customer_document.manage'),
    ])
    return Response.json({ documents, canManage }, { headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) { return documentError(error) }
}

export async function POST(req: NextRequest, context: Context) {
  try {
    const ctx = await documentContext(true)
    if (!await checkRateLimit({ ip: `${ctx.organizationId}:${ctx.userId}`, endpoint: '/customer-documents/upload', limit: 30, windowMs: 60_000 })) {
      return Response.json({ error: 'Too many uploads. Try again shortly.', code: 'RATE_LIMIT_EXCEEDED' }, { status: 429, headers: { 'Retry-After': '60' } })
    }
    const { id } = await context.params
    const file = await readDocumentUpload(req)
    const document = await CustomerDocumentService.upload({
      ...ctx, customerId: id, filename: file.name, declaredMimeType: file.type, bytes: Buffer.from(await file.arrayBuffer()),
    })
    return Response.json({ document }, { status: 201, headers: { 'Cache-Control': 'private, no-store' } })
  } catch (error) { return documentError(error) }
}
