import { createHash, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, withTenantContext } from '@stuvin/db'

const isolated = (() => {
  try {
    const urls = [new URL(process.env.DATABASE_URL ?? ''), new URL(process.env.APP_DATABASE_URL ?? '')]
    return urls.every((url) => ['localhost', '127.0.0.1'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname))
      && urls[0]!.pathname === urls[1]!.pathname && urls[1]!.username === 'stuvin_app' && process.env.TEST_USE_APP_ROLE === 'true'
  } catch { return false }
})()
let organizationId = '', actorId = ''
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId })) }))
vi.mock('@stuvin/auth', async (importOriginal) => {
  const original = await importOriginal<typeof import('@stuvin/auth')>()
  return { ...original, auth: { api: { getSession: vi.fn(async () => actorId ? { user: { id: actorId } } : null) } } }
})
import { GET as list, POST as upload } from '../app/api/customers/[id]/documents/route'
import { GET as download, DELETE as remove } from '../app/api/customers/[id]/documents/[documentId]/route'

describe.skipIf(!isolated)('Customer documents with PostgreSQL, RLS and actual RBAC', () => {
  const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const app = new PrismaClient({ datasources: { db: { url: process.env.APP_DATABASE_URL ?? '' } } })
  const suffix = randomUUID().replaceAll('-', '')
  const orgA = `documents_a_${suffix}`, orgB = `documents_b_${suffix}`
  let customerA = '', customerB = '', owner = '', instructor = '', frontDesk = ''
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64')
  let uploadedId = ''
  const context = (id = customerA) => ({ params: Promise.resolve({ id }) })
  const itemContext = (documentId: string, id = customerA) => ({ params: Promise.resolve({ id, documentId }) })
  function request(bytes = png, filename = 'Hồ sơ.png', type = 'image/png', extra?: string) {
    const form = new FormData()
    form.append('file', new File([new Uint8Array(bytes)], filename, { type }))
    if (extra) form.append('organizationId', extra)
    return new NextRequest('http://localhost/api/customers/x/documents', { method: 'POST', body: form })
  }
  const readRequest = () => new NextRequest('http://localhost/api/customers/x/documents')
  beforeAll(async () => {
    organizationId = orgA
    for (const id of [orgA, orgB]) await db.organization.create({ data: { id, slug: id, name: 'Document verification' } })
    customerA = (await db.customerProfile.create({ data: { organizationId: orgA, fullName: 'Customer A' } })).id
    customerB = (await db.customerProfile.create({ data: { organizationId: orgB, fullName: 'Customer B' } })).id
    for (const role of ['ADMIN', 'INSTRUCTOR', 'FRONT_DESK'] as const) {
      const user = await db.user.create({ data: { name: role, email: `${role}_${suffix}@example.test` } })
      await db.membership.create({ data: { organizationId: orgA, userId: user.id, role } })
      if (role === 'ADMIN') owner = user.id
      if (role === 'INSTRUCTOR') instructor = user.id
      if (role === 'FRONT_DESK') frontDesk = user.id
    }
    await db.membership.create({ data: { organizationId: orgB, userId: owner, role: 'ADMIN' } })
    actorId = owner
  }, 30_000)
  beforeEach(() => { actorId = owner; organizationId = orgA })
  afterAll(async () => {
    const where = { organizationId: { in: [orgA, orgB] } }
    await db.customerDocument.deleteMany({ where })
    await db.auditLogBusiness.deleteMany({ where })
    await db.customerProfile.deleteMany({ where })
    await db.membership.deleteMany({ where })
    await db.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } })
    await db.user.deleteMany({ where: { id: { in: [owner, instructor, frontDesk] } } })
    await Promise.all([db.$disconnect(), app.$disconnect()])
  }, 30_000)

  it('stores actual bytes, checksum and an audit event, then reads metadata without bytes', async () => {
    const response = await upload(request(), context())
    expect(response.status).toBe(201)
    const json = await response.json()
    uploadedId = json.document.id
    expect(json.document).toMatchObject({ filename: 'Hồ sơ.png', sizeBytes: png.length, checksumSha256: createHash('sha256').update(png).digest('hex'), uploadedBy: owner })
    expect(json.document).not.toHaveProperty('content')
    expect(Buffer.from((await db.customerDocument.findUniqueOrThrow({ where: { id: uploadedId } })).content!)).toEqual(png)
    const responseList = await list(readRequest(), context())
    expect(responseList.status).toBe(200)
    expect(await responseList.json()).toMatchObject({ canManage: true, documents: [{ id: uploadedId }] })
    expect(await db.auditLogBusiness.count({ where: { organizationId: orgA, entityId: uploadedId, action: 'document_uploaded' } })).toBe(1)
  }, 15_000)

  it('serves the saved bytes after reload with private authenticated response headers', async () => {
    const response = await download(readRequest(), itemContext(uploadedId))
    expect(response.status).toBe(200)
    expect(Buffer.from(await response.arrayBuffer())).toEqual(png)
    expect(response.headers.get('cache-control')).toBe('private, no-store')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(response.headers.get('content-disposition')).toContain(encodeURIComponent('Hồ sơ.png'))
    expect(response.headers.get('content-security-policy')).toContain('sandbox')
  }, 15_000)

  it('deduplicates simultaneous retries without storing extra bytes or audit events', async () => {
    const responses = await Promise.all(Array.from({ length: 8 }, () => upload(request(), context())))
    for (const response of responses) {
      expect(response.status).toBe(201)
      expect((await response.json()).document.id).toBe(uploadedId)
    }
    expect(await db.customerDocument.count({ where: { customerId: customerA } })).toBe(1)
    expect(await db.auditLogBusiness.count({ where: { entityId: uploadedId, action: 'document_uploaded' } })).toBe(1)
  }, 15_000)

  it('rejects active content, disguised MIME, mismatched extensions and forged form fields', async () => {
    for (const req of [request(Buffer.from('<svg onload="alert(1)"/>'), 'file.svg', 'image/svg+xml'), request(png, 'file.png', 'application/pdf'), request(png, 'file.html'), request(png, 'file.png', 'image/png', orgB)]) {
      expect((await upload(req, context())).status).toBe(400)
    }
    expect(await db.customerDocument.count({ where: { customerId: customerA } })).toBe(1)
  }, 15_000)

  it('denies instructors despite customer.read, allows front desk and rejects logged-out access', async () => {
    actorId = instructor
    expect((await list(readRequest(), context())).status).toBe(403)
    expect((await download(readRequest(), itemContext(uploadedId))).status).toBe(403)
    expect((await upload(request(), context())).status).toBe(403)
    actorId = frontDesk
    expect((await list(readRequest(), context())).status).toBe(200)
    actorId = ''
    expect((await download(readRequest(), itemContext(uploadedId))).status).toBe(401)
    actorId = owner
  }, 15_000)

  it('blocks swapped customer paths, cross-tenant access, default RLS reads and foreign inserts', async () => {
    expect((await upload(request(), context(customerB))).status).toBe(404)
    expect((await download(readRequest(), itemContext(uploadedId, customerB))).status).toBe(404)
    organizationId = orgB
    expect((await download(readRequest(), itemContext(uploadedId))).status).toBe(404)
    expect((await remove(readRequest(), itemContext(uploadedId))).status).toBe(404)
    expect(await app.customerDocument.findUnique({ where: { id: uploadedId } })).toBeNull()
    const saved = await db.customerDocument.findUniqueOrThrow({ where: { id: uploadedId } })
    await expect(withTenantContext(orgB, (tx) => tx.customerDocument.create({ data: {
      organizationId: orgA, customerId: customerA, filename: saved.filename, mimeType: saved.mimeType, sizeBytes: saved.sizeBytes,
      checksumSha256: saved.checksumSha256, content: saved.content, uploadedBy: owner,
    } }), app)).rejects.toThrow()
    organizationId = orgA
  }, 15_000)

  it('refuses corrupted stored content instead of serving bytes with a bad checksum', async () => {
    await db.customerDocument.update({ where: { id: uploadedId }, data: { checksumSha256: '0'.repeat(64) } })
    expect((await download(readRequest(), itemContext(uploadedId))).status).toBe(409)
    await db.customerDocument.update({ where: { id: uploadedId }, data: { checksumSha256: createHash('sha256').update(png).digest('hex') } })
  }, 15_000)

  it('enforces a bounded upload even when content-length is absent', async () => {
    const oversized = new NextRequest('http://localhost/api/customers/x/documents', {
      method: 'POST', headers: { 'Content-Type': 'multipart/form-data; boundary=doc' },
      body: new Uint8Array(10 * 1024 * 1024 + 64 * 1024 + 1),
    })
    expect((await upload(oversized, context())).status).toBe(413)
    expect((await upload(request(Buffer.alloc(0)), context())).status).toBe(413)
    expect(await db.customerDocument.count({ where: { customerId: customerA } })).toBe(1)
  }, 15_000)

  it('honors a custom role that can read documents but cannot upload or delete them', async () => {
    await db.organization.update({ where: { id: orgA }, data: { settings: { customRoles: [{ id: 'document_reader', name: 'Document reader', permissions: ['customer.read', 'customer_document.read'] }] } } })
    await db.membership.update({ where: { userId_organizationId: { userId: owner, organizationId: orgA } }, data: { customRoleId: 'document_reader' } })
    try {
      const response = await list(readRequest(), context())
      expect(response.status).toBe(200)
      expect((await response.json()).canManage).toBe(false)
      expect((await download(readRequest(), itemContext(uploadedId))).status).toBe(200)
      expect((await upload(request(), context())).status).toBe(403)
      expect((await remove(readRequest(), itemContext(uploadedId))).status).toBe(403)
    } finally {
      await db.membership.update({ where: { userId_organizationId: { userId: owner, organizationId: orgA } }, data: { customRoleId: null } })
      await db.organization.update({ where: { id: orgA }, data: { settings: {} } })
    }
  }, 15_000)

  it('enforces the customer document limit using persisted rows', async () => {
    const limited = await db.customerProfile.create({ data: { organizationId: orgA, fullName: 'Limit verification' } })
    await db.customerDocument.createMany({ data: Array.from({ length: 100 }, (_, index) => ({
      organizationId: orgA, customerId: limited.id, filename: `limit-${index}.png`, mimeType: 'image/png',
      sizeBytes: png.length, checksumSha256: createHash('sha256').update(png).digest('hex'), content: new Uint8Array(png), uploadedBy: owner,
    })) })
    const response = await upload(request(png, 'limit-new.png'), context(limited.id))
    expect(response.status).toBe(409)
    expect(await response.json()).toMatchObject({ code: 'DOCUMENT_STORAGE_LIMIT' })
    expect(await db.customerDocument.count({ where: { customerId: limited.id } })).toBe(100)
  }, 15_000)

  it('removes file bytes and retains deletion metadata only after the deletion commits', async () => {
    expect((await remove(readRequest(), itemContext(uploadedId))).status).toBe(200)
    const row = await db.customerDocument.findUniqueOrThrow({ where: { id: uploadedId } })
    expect(row.content).toBeNull()
    expect(row.deletedAt).not.toBeNull()
    expect(row.deletedBy).toBe(owner)
    expect((await download(readRequest(), itemContext(uploadedId))).status).toBe(404)
    expect((await list(readRequest(), context())).status).toBe(200)
    expect((await (await list(readRequest(), context())).json()).documents).toEqual([])
  }, 15_000)
})
