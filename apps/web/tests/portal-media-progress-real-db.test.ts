import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient } from '@stuvin/db'

const isolatedDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? '')
    const app = new URL(process.env.APP_DATABASE_URL ?? '')
    return [admin, app].every((url) =>
      ['127.0.0.1', 'localhost'].includes(url.hostname)
      && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
    ) && admin.pathname === app.pathname && app.username === 'stuvin_app'
  } catch {
    return false
  }
})()

let currentOrganizationId = ''
let currentUserId = ''
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: currentOrganizationId })) }))
vi.mock('@/lib/feature-flags', () => ({ requireFeatureFlag: vi.fn(async () => true) }))
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@stuvin/auth', async (importOriginal) => {
  const original = await importOriginal<typeof import('@stuvin/auth')>()
  return { ...original, auth: { api: { getSession: vi.fn(async () => currentUserId ? { user: { id: currentUserId } } : null) } } }
})

import { GET, POST } from '../app/api/portal/media/progress/route'

describe.skipIf(!isolatedDatabase)('Portal lesson progress uses real tenant data', () => {
  const db = new PrismaClient({ datasources: { db: { url: process.env.DATABASE_URL ?? '' } } })
  const suffix = `${process.pid}_${Date.now()}`
  const orgA = `lms_progress_a_${suffix}`
  const orgB = `lms_progress_b_${suffix}`
  const userA = `lms_progress_user_${suffix}`
  const unlinkedUser = `lms_progress_unlinked_${suffix}`
  let customerId = ''
  let accessId = ''
  let collectionId = ''
  let assetId = ''
  let foreignCollectionId = ''
  let foreignAssetId = ''
  let tierId = ''

  const read = (id = collectionId) => GET(new NextRequest(`http://localhost/api/portal/media/progress?collectionId=${encodeURIComponent(id)}`))
  const write = (body: Record<string, unknown>) => POST(new NextRequest('http://localhost/api/portal/media/progress', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  }))

  beforeAll(async () => {
    currentOrganizationId = orgA
    currentUserId = userA
    await db.organization.createMany({ data: [
      { id: orgA, slug: orgA, name: 'LMS Studio A' },
      { id: orgB, slug: orgB, name: 'LMS Studio B' },
    ] })
    await db.user.createMany({ data: [
      { id: userA, name: 'LMS Learner', email: `${userA}@example.test` },
      { id: unlinkedUser, name: 'Unlinked Learner', email: `${unlinkedUser}@example.test` },
    ] })
    customerId = (await db.customerProfile.create({ data: {
      organizationId: orgA, userId: userA, fullName: 'LMS Learner', status: 'ACTIVE',
    } })).id
    accessId = (await db.customerPortalAccess.create({ data: {
      organizationId: orgA, userId: userA, customerProfileId: customerId,
      accessRole: 'SELF', status: 'ACTIVE',
    } })).id
    const asset = await db.mediaAsset.create({ data: {
      organizationId: orgA, title: 'LMS Lesson', mediaType: 'VIDEO', mimeType: 'video/mp4',
      checksumSha256: 'a'.repeat(64), storageKey: `lms-progress-${suffix}`, uploadedByStaffProfileId: userA,
      status: 'READY',
    } })
    assetId = asset.id
    collectionId = (await db.mediaCollection.create({ data: {
      organizationId: orgA, title: 'LMS Collection', slug: `lms-progress-${suffix}`, status: 'PUBLISHED',
    } })).id
    await db.mediaCollectionItem.create({ data: { organizationId: orgA, collectionId, assetId, sortOrder: 0 } })
    foreignAssetId = (await db.mediaAsset.create({ data: {
      organizationId: orgB, title: 'Foreign Lesson', mediaType: 'VIDEO', mimeType: 'video/mp4',
      checksumSha256: 'b'.repeat(64), storageKey: `lms-progress-foreign-${suffix}`, uploadedByStaffProfileId: userA,
      status: 'READY',
    } })).id
    foreignCollectionId = (await db.mediaCollection.create({ data: {
      organizationId: orgB, title: 'Foreign Collection', slug: `lms-progress-foreign-${suffix}`, status: 'PUBLISHED',
    } })).id
    await db.mediaCollectionItem.create({ data: { organizationId: orgB, collectionId: foreignCollectionId, assetId: foreignAssetId, sortOrder: 0 } })
    tierId = (await db.communityAccessTier.create({ data: { organizationId: orgA, name: 'LMS VIP', status: 'ACTIVE' } })).id
  }, 30_000)

  afterAll(async () => {
    await db.customerLessonProgress.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await db.communityAccessGrant.deleteMany({ where: { organizationId: orgA } })
    await db.mediaCollectionAudience.deleteMany({ where: { organizationId: orgA } })
    await db.mediaCollectionItem.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await db.mediaCollection.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await db.mediaAsset.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await db.communityAccessTier.deleteMany({ where: { organizationId: orgA } })
    await db.customerPortalAccess.deleteMany({ where: { organizationId: orgA } })
    await db.customerProfile.deleteMany({ where: { organizationId: orgA } })
    await db.user.deleteMany({ where: { id: { in: [userA, unlinkedUser] } } })
    await db.organization.deleteMany({ where: { id: { in: [orgA, orgB] } } })
    await db.$disconnect()
  }, 30_000)

  it('does not create a placeholder profile for an unlinked user', async () => {
    currentUserId = unlinkedUser
    expect((await write({ collectionId, assetId, isCompleted: true })).status).toBe(403)
    expect(await db.customerProfile.count({ where: { organizationId: orgA, userId: unlinkedUser } })).toBe(0)
    currentUserId = userA
  })

  it('writes and reads progress only for a real accessible lesson', async () => {
    const posted = await write({ collectionId, assetId, isCompleted: true, watchedSeconds: 30 })
    expect(posted.status).toBe(200)
    const response = await read()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ data: {
      completedAssetIds: [assetId], completedCount: 1, totalLessons: 1, progressPercent: 100,
    } })
    expect(await db.customerLessonProgress.count({ where: { organizationId: orgA, customerId, assetId } })).toBe(1)
    const secondCollectionId = (await db.mediaCollection.create({ data: {
      organizationId: orgA, title: 'Second LMS Collection', slug: `lms-progress-second-${suffix}`, status: 'PUBLISHED',
    } })).id
    await db.mediaCollectionItem.create({ data: { organizationId: orgA, collectionId: secondCollectionId, assetId, sortOrder: 0 } })
    expect((await (await read(secondCollectionId)).json()).data.completedCount).toBe(1)
    expect((await write({ collectionId, assetId, isCompleted: false })).status).toBe(200)
    expect((await (await read()).json()).data.completedCount).toBe(0)
  })

  it('rejects forged tenant, asset and input without a progress write', async () => {
    expect((await read(foreignCollectionId)).status).toBe(404)
    expect((await write({ collectionId: foreignCollectionId, assetId: foreignAssetId })).status).toBe(404)
    expect((await write({ collectionId, assetId: foreignAssetId })).status).toBe(404)
    expect((await write({ collectionId, assetId, isCompleted: 'true' })).status).toBe(400)
    expect((await POST(new NextRequest('http://localhost/api/portal/media/progress', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{broken',
    }))).status).toBe(400)
    expect(await db.customerLessonProgress.count({ where: { organizationId: orgB } })).toBe(0)
  })

  it('excludes tier-restricted assets from progress without a matching grant', async () => {
    await db.mediaAsset.update({ where: { id: assetId }, data: { accessTierId: tierId } })
    try {
      expect((await (await read()).json()).data.totalLessons).toBe(0)
      expect((await write({ collectionId, assetId })).status).toBe(404)
      expect(await db.customerLessonProgress.count({ where: { organizationId: orgA, customerId, assetId, isCompleted: true } })).toBe(0)
      await db.communityAccessGrant.create({ data: {
        organizationId: orgA, customerProfileId: customerId, tierId, source: 'MANUAL', status: 'ACTIVE', grantedBy: userA,
      } })
      expect((await (await read()).json()).data.totalLessons).toBe(1)
      expect((await write({ collectionId, assetId })).status).toBe(200)
    } finally {
      await db.mediaAsset.update({ where: { id: assetId }, data: { accessTierId: null } })
      await db.communityAccessGrant.deleteMany({ where: { organizationId: orgA, customerProfileId: customerId, tierId } })
      await db.customerLessonProgress.deleteMany({ where: { organizationId: orgA, customerId, assetId } })
    }
  })

  it('applies the playback restriction when an asset is also attached to a draft collection', async () => {
    const draft = await db.mediaCollection.create({ data: {
      organizationId: orgA, title: 'Draft Lessons', slug: `lms-progress-draft-${suffix}`, status: 'DRAFT',
    } })
    await db.mediaCollectionItem.create({ data: { organizationId: orgA, collectionId: draft.id, assetId, sortOrder: 0 } })
    try {
      expect((await (await read()).json()).data.totalLessons).toBe(0)
      expect((await write({ collectionId, assetId })).status).toBe(404)
    } finally {
      await db.mediaCollectionItem.deleteMany({ where: { organizationId: orgA, collectionId: draft.id } })
      await db.mediaCollection.delete({ where: { id: draft.id } })
    }
  })

  it('enforces collection tier access and portal revocation', async () => {
    await db.mediaCollectionAudience.create({ data: {
      organizationId: orgA, collectionId, audienceType: 'ACCESS_TIER', accessTierId: tierId,
    } })
    expect((await read()).status).toBe(404)
    expect((await write({ collectionId, assetId })).status).toBe(404)
    await db.communityAccessGrant.create({ data: {
      organizationId: orgA, customerProfileId: customerId, tierId, source: 'MANUAL', status: 'ACTIVE', grantedBy: userA,
    } })
    expect((await read()).status).toBe(200)
    await db.customerPortalAccess.update({ where: { id: accessId }, data: { status: 'REVOKED' } })
    expect((await read()).status).toBe(403)
    expect((await write({ collectionId, assetId })).status).toBe(403)
  })
})
