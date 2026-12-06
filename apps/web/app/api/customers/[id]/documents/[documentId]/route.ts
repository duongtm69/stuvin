import { type NextRequest } from 'next/server'
import { CustomerDocumentService } from '@stuvin/customer'
import { documentContext, documentError } from '@/lib/customer-documents'

type Context = { params: Promise<{ id: string; documentId: string }> }

export async function GET(req: NextRequest, context: Context) {
  try {
    const ctx = await documentContext()
    const { id, documentId } = await context.params
    const document = await CustomerDocumentService.read(ctx.organizationId, id, documentId)
    const filename = encodeURIComponent(document.filename).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
    return new Response(new Uint8Array(document.content), { headers: {
      'Content-Type': document.mimeType,
      'Content-Length': String(document.sizeBytes),
      'Content-Disposition': `${req.nextUrl.searchParams.get('download') === '1' ? 'attachment' : 'inline'}; filename*=UTF-8''${filename}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    } })
  } catch (error) { return documentError(error) }
}

export async function DELETE(_req: NextRequest, context: Context) {
  try {
    const ctx = await documentContext(true)
    const { id, documentId } = await context.params
    return Response.json(await CustomerDocumentService.remove(ctx.organizationId, id, documentId, ctx.userId))
  } catch (error) { return documentError(error) }
}
