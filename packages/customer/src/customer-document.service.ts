import { createHash } from 'node:crypto'
import { withTenantContext } from '@stuvin/db'

export const CUSTOMER_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024
const TENANT_STORAGE_LIMIT_BYTES = 1024 * 1024 * 1024
const CUSTOMER_DOCUMENT_LIMIT = 100

export class CustomerDocumentError extends Error {
  constructor(message: string, public code: string, public statusCode = 400) { super(message) }
}

const metadata = { id: true, filename: true, mimeType: true, sizeBytes: true, checksumSha256: true, uploadedBy: true, createdAt: true } as const

function inspectFile(bytes: Buffer): string {
  if (/^%PDF-\d\.\d/.test(bytes.subarray(0, 8).toString('ascii')) && bytes.subarray(-1024).toString('ascii').trimEnd().endsWith('%%EOF')) return 'application/pdf'
  if (bytes.length >= 45 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) && bytes.subarray(12, 16).toString('ascii') === 'IHDR' && bytes.subarray(-12).equals(Buffer.from([0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130]))) return 'image/png'
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 && bytes[bytes.length - 2] === 255 && bytes[bytes.length - 1] === 217) return 'image/jpeg'
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP' && bytes.readUInt32LE(4) === bytes.length - 8) return 'image/webp'
  throw new CustomerDocumentError('Only PDF, PNG, JPEG and WebP files are supported', 'DOCUMENT_TYPE_NOT_SUPPORTED')
}

export class CustomerDocumentService {
  static async list(organizationId: string, customerId: string) {
    return withTenantContext(organizationId, async (tx) => {
      const customer = await tx.customerProfile.findFirst({ where: { id: customerId, organizationId, deletedAt: null }, select: { id: true } })
      if (!customer) throw new CustomerDocumentError('Customer not found', 'NOT_FOUND', 404)
      return tx.customerDocument.findMany({ where: { organizationId, customerId, deletedAt: null }, select: metadata, orderBy: { createdAt: 'desc' } })
    })
  }

  static async upload(input: { organizationId: string; customerId: string; userId: string; filename: string; declaredMimeType: string; bytes: Buffer }) {
    if (!input.bytes.length || input.bytes.length > CUSTOMER_DOCUMENT_MAX_BYTES) throw new CustomerDocumentError('File must be between 1 byte and 10 MiB', 'DOCUMENT_SIZE_EXCEEDED', 413)
    const filename = input.filename.normalize('NFKC').trim()
    if (!filename || filename.length > 180 || [...filename].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 || char === '/' || char === '\\')) throw new CustomerDocumentError('Invalid filename', 'INVALID_FILENAME')
    const mimeType = inspectFile(input.bytes)
    const extensions: Record<string, string[]> = { 'application/pdf': ['pdf'], 'image/png': ['png'], 'image/jpeg': ['jpg', 'jpeg'], 'image/webp': ['webp'] }
    if (!extensions[mimeType]?.includes(filename.split('.').pop()?.toLowerCase() ?? '')) throw new CustomerDocumentError('Filename extension does not match file content', 'DOCUMENT_TYPE_MISMATCH')
    if (input.declaredMimeType && input.declaredMimeType !== mimeType && input.declaredMimeType !== 'application/octet-stream') throw new CustomerDocumentError('File content does not match its type', 'DOCUMENT_TYPE_MISMATCH')
    const checksumSha256 = createHash('sha256').update(input.bytes).digest('hex')
    return withTenantContext(input.organizationId, async (tx) => {
      // Serialize storage quota checks and duplicate uploads within one studio.
      await tx.$queryRaw`SELECT id FROM organizations WHERE id = ${input.organizationId} FOR UPDATE`
      const customer = await tx.customerProfile.findFirst({ where: { id: input.customerId, organizationId: input.organizationId, deletedAt: null }, select: { id: true } })
      if (!customer) throw new CustomerDocumentError('Customer not found', 'NOT_FOUND', 404)
      const where = { organizationId: input.organizationId, customerId: input.customerId, deletedAt: null }
      const duplicate = await tx.customerDocument.findFirst({ where: { ...where, filename, checksumSha256 }, select: metadata })
      if (duplicate) return duplicate
      const [count, storage] = await Promise.all([
        tx.customerDocument.count({ where }),
        tx.customerDocument.aggregate({ where: { organizationId: input.organizationId, deletedAt: null }, _sum: { sizeBytes: true } }),
      ])
      if (count >= CUSTOMER_DOCUMENT_LIMIT || (storage._sum.sizeBytes ?? 0) + input.bytes.length > TENANT_STORAGE_LIMIT_BYTES) throw new CustomerDocumentError('Document storage limit reached', 'DOCUMENT_STORAGE_LIMIT', 409)
      const document = await tx.customerDocument.create({ data: {
        organizationId: input.organizationId, customerId: input.customerId, filename, mimeType,
        sizeBytes: input.bytes.length, checksumSha256, content: new Uint8Array(input.bytes), uploadedBy: input.userId,
      }, select: metadata })
      await tx.auditLogBusiness.create({ data: {
        organizationId: input.organizationId, entity: 'CustomerDocument', entityId: document.id, action: 'document_uploaded', actorId: input.userId,
        metadata: { customerId: input.customerId, filename, sizeBytes: input.bytes.length, checksumSha256 },
      } })
      return document
    })
  }

  static async read(organizationId: string, customerId: string, documentId: string) {
    return withTenantContext(organizationId, async (tx) => {
      const document = await tx.customerDocument.findFirst({
        where: { id: documentId, organizationId, customerId, deletedAt: null, customer: { deletedAt: null } },
        select: { ...metadata, content: true },
      })
      if (!document?.content) throw new CustomerDocumentError('Document not found', 'NOT_FOUND', 404)
      const bytes = Buffer.from(document.content)
      if (bytes.length !== document.sizeBytes || createHash('sha256').update(bytes).digest('hex') !== document.checksumSha256) throw new CustomerDocumentError('Document integrity check failed', 'DOCUMENT_INTEGRITY_ERROR', 409)
      return { ...document, content: bytes }
    })
  }

  static async remove(organizationId: string, customerId: string, documentId: string, userId: string) {
    return withTenantContext(organizationId, async (tx) => {
      const result = await tx.customerDocument.updateMany({
        where: { id: documentId, organizationId, customerId, deletedAt: null, customer: { deletedAt: null } },
        data: { deletedAt: new Date(), deletedBy: userId, content: null },
      })
      if (!result.count) throw new CustomerDocumentError('Document not found', 'NOT_FOUND', 404)
      await tx.auditLogBusiness.create({ data: { organizationId, entity: 'CustomerDocument', entityId: documentId, action: 'document_deleted', actorId: userId, metadata: { customerId } } })
      return { deleted: true }
    })
  }
}
