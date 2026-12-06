import { headers } from 'next/headers'
import { auth, requirePermission } from '@stuvin/auth'
import { CUSTOMER_DOCUMENT_MAX_BYTES, CustomerDocumentError } from '@stuvin/customer'
import { requireTenant } from '@/lib/tenant'
import { handleApiError } from '@/lib/api-response'

export async function documentContext(manage = false) {
  const tenant = await requireTenant()
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session?.user) throw Object.assign(new Error('Unauthorized'), { statusCode: 401 })
  await requirePermission(session.user.id, tenant.organizationId, 'customer.read')
  await requirePermission(session.user.id, tenant.organizationId, manage ? 'customer_document.manage' : 'customer_document.read')
  return { organizationId: tenant.organizationId, userId: session.user.id }
}

export function documentError(error: unknown) {
  if (error instanceof CustomerDocumentError) return Response.json({ error: error.message, code: error.code }, { status: error.statusCode })
  return handleApiError(error)
}

export async function readDocumentUpload(req: Request): Promise<File> {
  const limit = CUSTOMER_DOCUMENT_MAX_BYTES + 64 * 1024
  if (!req.headers.get('content-type')?.startsWith('multipart/form-data')) throw new CustomerDocumentError('Expected a file upload', 'INVALID_UPLOAD')
  if (Number(req.headers.get('content-length')) > limit) throw new CustomerDocumentError('Upload is too large', 'DOCUMENT_SIZE_EXCEEDED', 413)
  if (!req.body) throw new CustomerDocumentError('File is required', 'INVALID_UPLOAD')
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  while (true) {
    const chunk = await reader.read()
    if (chunk.done) break
    size += chunk.value.length
    if (size > limit) {
      await reader.cancel()
      throw new CustomerDocumentError('Upload is too large', 'DOCUMENT_SIZE_EXCEEDED', 413)
    }
    chunks.push(chunk.value)
  }
  let form: FormData
  try { form = await new Request(req.url, { method: 'POST', headers: req.headers, body: Buffer.concat(chunks) }).formData() }
  catch { throw new CustomerDocumentError('Invalid multipart upload', 'INVALID_UPLOAD') }
  const files = form.getAll('file')
  if (files.length !== 1 || !(files[0] instanceof File) || Array.from(form.keys()).some((key) => key !== 'file')) throw new CustomerDocumentError('Exactly one file is required', 'INVALID_UPLOAD')
  return files[0]
}
