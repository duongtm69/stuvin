import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { platformPrisma as db, prisma, withTenantContext } from '@stuvin/db'
import { LocalMockMediaStorageAdapter } from '@stuvin/media'

const isolatedDatabase = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map((key) => new URL(process.env[key] ?? ''))
    return process.env.TEST_USE_APP_ROLE === 'true'
      && urls.every((url) => ['localhost', '127.0.0.1'].includes(url.hostname)
        && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]!.pathname)
      && urls[1]!.username === 'stuvin_app' && urls[2]!.username === 'stuvin_platform_admin'
  } catch { return false }
})()

let currentOrganizationId = ''
let currentUserId = ''
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: currentOrganizationId })) }))
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@stuvin/auth', async (importOriginal) => {
  const original = await importOriginal<typeof import('@stuvin/auth')>()
  return { ...original, auth: { api: { getSession: vi.fn(async () => currentUserId ? { user: { id: currentUserId } } : null) } } }
})

import { GET as list } from '../app/api/portal/media/collections/route'
import { GET as detail } from '../app/api/portal/media/collections/[id]/route'
import { GET as playback, POST as renewPlayback } from '../app/api/portal/media/assets/[id]/playback/route'
import { GET as stream } from '../app/api/portal/media/stream/[token]/route'
import { createMediaPlaybackService } from '../lib/service-factory'

// PostgreSQL and authorization are real; storage bytes and the session adapter are test doubles.
describe.skipIf(!isolatedDatabase)('Portal media route authorization under app-role RLS', () => {
  const nonce = `${process.pid}_${Date.now()}`
  const orgA = `media_route_a_${nonce}`
  const orgB = `media_route_b_${nonce}`
  const user = `media_route_user_${nonce}`
  const staff = `media_route_staff_${nonce}`
  const storageKey = `media-route-${nonce}`
  const bytes = Buffer.from('isolated-media-route-storage-fixture')
  let customerId = ''
  let assetId = ''
  let collectionId = ''
  let accessId = ''
  let membershipId = ''
  const request = new NextRequest('http://localhost/api/portal/media/collections')
  const assetParams = () => ({ params: Promise.resolve({ id: assetId }) })
  const readStream = (token: string) => stream(request, { params: Promise.resolve({ token }) })
  const customerToken = async () => {
    const response = await playback(request, assetParams())
    expect(response.status).toBe(200)
    return (await response.json()).data.token as string
  }

  beforeAll(async () => {
    await db.organization.createMany({ data: [orgA, orgB].map((id) => ({ id, slug: id, name: 'STUVIN Media Route Test' })) })
    await db.featureFlag.createMany({ data: [orgA, orgB].map((organizationId) => ({ organizationId, key: 'feature_media_library_enabled', enabled: true })) })
    await db.user.createMany({ data: [user, staff].map((id) => ({ id, email: `${id}@example.test`, name: 'Media Viewer' })) })
    customerId = (await db.customerProfile.create({ data: { organizationId: orgA, userId: user, fullName: 'Media Viewer', status: 'ACTIVE' } })).id
    accessId = (await db.customerPortalAccess.create({ data: { organizationId: orgA, userId: user, customerProfileId: customerId, status: 'ACTIVE', accessRole: 'SELF' } })).id
    membershipId = (await db.membership.create({ data: { organizationId: orgA, userId: staff, role: 'ADMIN' } })).id
    assetId = (await db.mediaAsset.create({ data: {
      organizationId: orgA, title: 'Authorized Lesson', mediaType: 'VIDEO', mimeType: 'video/mp4',
      storageKey, checksumSha256: 'a'.repeat(64), uploadedByStaffProfileId: staff, status: 'READY',
    } })).id
    collectionId = (await db.mediaCollection.create({ data: { organizationId: orgA, title: 'Published Lessons', slug: `lessons-${nonce}`, status: 'PUBLISHED' } })).id
    await db.mediaCollectionItem.create({ data: { organizationId: orgA, collectionId, assetId, sortOrder: 0 } })
    LocalMockMediaStorageAdapter.mockUploadObject({ storageKey, sizeBytes: bytes.length, contentType: 'video/mp4', checksumSha256: 'a'.repeat(64), data: bytes })
  }, 30_000)

  beforeEach(async () => {
    currentOrganizationId = orgA
    currentUserId = user
    await db.customerProfile.update({ where: { id: customerId }, data: { status: 'ACTIVE', deletedAt: null } })
    await db.customerPortalAccess.update({ where: { id: accessId }, data: { status: 'ACTIVE', deletedAt: null } })
    await db.membership.update({ where: { id: membershipId }, data: { deletedAt: null, customRoleId: null } })
    await db.featureFlag.updateMany({ where: { organizationId: orgA }, data: { enabled: true } })
  })

  afterAll(async () => {
    const where = { organizationId: { in: [orgA, orgB] } }
    await db.mediaCollectionItem.deleteMany({ where })
    await db.mediaCollection.deleteMany({ where })
    await db.mediaAsset.deleteMany({ where })
    await db.customerPortalAccess.deleteMany({ where })
    await db.customerProfile.deleteMany({ where })
    await db.membership.deleteMany({ where })
    await db.user.deleteMany({ where: { id: { in: [user, staff] } } })
    await db.featureFlag.deleteMany({ where })
    await db.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } })
    await new LocalMockMediaStorageAdapter().deleteObject(storageKey)
  }, 30_000)

  it('uses the real restricted database role and transaction-local tenant context', async () => {
    const roles = await prisma.$queryRaw<{ role: string }[]>`SELECT current_user AS role`
    expect(roles[0]?.role).toBe('stuvin_app')
    expect(await prisma.customerPortalAccess.count({ where: { organizationId: orgA } })).toBe(0)
    expect(await withTenantContext(orgA, (tx) => tx.customerPortalAccess.count({ where: { organizationId: orgA } }))).toBe(1)
  })

  it('lists and opens a published collection for an authorized customer', async () => {
    const response = await list(request)
    expect(response.status).toBe(200)
    expect((await response.json()).data.map((row: { id: string }) => row.id)).toContain(collectionId)
    const opened = await detail(request, { params: Promise.resolve({ id: collectionId }) })
    expect(opened.status).toBe(200)
    expect((await opened.json()).data.items[0].asset.id).toBe(assetId)
  })

  it('issues and renews tokens and streams only the authorized content', async () => {
    const token = await customerToken()
    expect((await renewPlayback(request, assetParams())).status).toBe(200)
    const response = await readStream(token)
    expect(response.status).toBe(200)
    expect(Buffer.from(await response.arrayBuffer())).toEqual(bytes)
  })

  it('rejects unauthenticated users and another tenant', async () => {
    currentUserId = ''
    expect((await list(request)).status).toBe(401)
    currentUserId = user
    currentOrganizationId = orgB
    expect((await list(request)).status).toBe(403)
    expect((await playback(request, assetParams())).status).toBe(403)
  })

  it('revokes existing tokens immediately when portal access is revoked', async () => {
    const token = await customerToken()
    await db.customerPortalAccess.update({ where: { id: accessId }, data: { status: 'REVOKED' } })
    expect((await list(request)).status).toBe(403)
    expect((await readStream(token)).status).toBe(404)
  })

  it('rejects inactive and deleted customer profiles', async () => {
    await db.customerProfile.update({ where: { id: customerId }, data: { status: 'INACTIVE' } })
    expect((await list(request)).status).toBe(403)
    await db.customerProfile.update({ where: { id: customerId }, data: { status: 'ACTIVE', deletedAt: new Date() } })
    expect((await playback(request, assetParams())).status).toBe(403)
  })

  it('allows staff streaming only while effective media permission remains valid', async () => {
    const signed = await createMediaPlaybackService().getPlaybackUrl({ organizationId: orgA, userId: staff, staffProfileId: staff, isStaff: true }, assetId)
    currentUserId = staff
    expect((await readStream(signed.token)).status).toBe(200)
    await db.membership.update({ where: { id: membershipId }, data: { customRoleId: 'missing-restrictive-role' } })
    expect((await readStream(signed.token)).status).toBe(404)
    await db.membership.update({ where: { id: membershipId }, data: { customRoleId: null, deletedAt: new Date() } })
    expect((await readStream(signed.token)).status).toBe(404)
  })

  it('returns a feature denial instead of a server error when the library is disabled', async () => {
    const token = await customerToken()
    await db.featureFlag.updateMany({ where: { organizationId: orgA }, data: { enabled: false } })
    const response = await list(request)
    expect(response.status).toBe(403)
    expect((await response.json()).code).toBe('FEATURE_DISABLED')
    expect((await readStream(token)).status).toBe(404)
  })
})
