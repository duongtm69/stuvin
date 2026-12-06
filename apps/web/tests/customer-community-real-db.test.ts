import { randomUUID, createHash, createHmac } from 'node:crypto'
import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { PrismaClient, platformPrisma as db, prisma } from '@stuvin/db'

const { browser } = vi.hoisted(() => ({ browser: { cookie: '' } }))
vi.mock('next/headers', () => ({ headers: async () => new Headers({ cookie: browser.cookie }) }))
import { GET as feed } from '../app/api/customer/feed/route'
import { POST as react } from '../app/api/customer/feed/[postId]/react/route'
import { POST as comment } from '../app/api/customer/feed/[postId]/comment/route'
import { GET as image } from '../app/api/customer/feed/[postId]/media/[assetId]/route'

const enabled = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(key => new URL(process.env[key] ?? ''))
    return process.env.TEST_USE_APP_ROLE === 'true' && urls[1]?.username === 'stuvin_app' && urls[2]?.username === 'stuvin_platform_admin'
      && urls.every(url => ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]?.pathname)
  } catch { return false }
})()

describe.skipIf(!enabled)('Customer Community through real sessions, PostgreSQL RLS, audience and atomic writes', () => {
  const suffix = randomUUID().replaceAll('-', ''), orgA = `community_gate_a_${suffix}`, orgB = `community_gate_b_${suffix}`, orgC = `community_gate_c_${suffix}`, orgs = [orgA, orgB, orgC]
  const member = `community_member_${suffix}`, outsider = `community_outsider_${suffix}`, staff = `community_staff_${suffix}`, frontDesk = `community_front_desk_${suffix}`, users = [member, outsider, staff, frontDesk]
  const cookies = new Map<string, string>(), posts: Record<string, string> = {}, scope = { organizationId: { in: orgs } }, fault = `community_read_fault_${suffix}`
  const owner = new PrismaClient({ datasourceUrl: process.env.DATABASE_URL ?? '' })
  let pendingSetup: Promise<void> | undefined
  let profileA = '', profileB = '', emailProfile = '', grantId = '', assetId = ''
  function requirePostId(label: string) {
    const id = posts[label]
    if (!id) throw new Error(`STUVIN Community fixture post is missing: ${label}`)
    return id
  }
  const request = (path = '/api/customer/feed', body?: unknown, headers: Record<string, string> = {}) => new NextRequest(`http://localhost:4000${path}`, { method: body === undefined ? 'GET' : 'POST', headers: { cookie: browser.cookie, origin: 'http://localhost:4000', ...headers }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) })
  const params = (label = 'public') => ({ params: Promise.resolve({ postId: posts[label]! }) })
  const reactTo = (label = 'public', headers: Record<string, string> = {}) => react(new NextRequest('http://localhost:4000/api/customer/feed/react', { method: 'POST', headers: { cookie: browser.cookie, origin: 'http://localhost:4000', ...headers } }), params(label))
  const commentOn = (content: unknown, label = 'public', headers: Record<string, string> = {}) => comment(request('/api/customer/feed/comment', { content }, headers), params(label))
  async function createPost(label: string, org: string, authorId: string, audience: 'ALL_ACTIVE_CUSTOMERS' | 'STAFF_ONLY' | 'ACCESS_TIER' | null = 'ALL_ACTIVE_CUSTOMERS', tierId?: string) {
    const post = await db.communityPost.create({ data: { organizationId: org, authorStaffProfileId: authorId, status: 'PUBLISHED', publishedAt: new Date(Date.now() - Object.keys(posts).length * 1000) } })
    posts[label] = post.id
    const revision = await db.communityPostRevision.create({ data: { organizationId: org, postId: post.id, revisionNumber: 1, title: `STUVIN ${label}`, body: `Stored ${label} content`, checksum: createHash('sha256').update(label).digest('hex'), createdByStaffProfileId: authorId } })
    await db.communityPost.update({ where: { id: post.id }, data: { currentRevisionId: revision.id } })
    if (audience) await db.communityPostAudience.create({ data: { organizationId: org, postId: post.id, audienceType: audience, ...(tierId ? { accessTierId: tierId } : {}) } })
  }
  async function clearFault() {
    await owner.$executeRawUnsafe(`DROP POLICY IF EXISTS ${fault} ON community_posts`)
    await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`)
    await owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS community_write_fault_${suffix} ON community_comments`)
    await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS community_write_fault_${suffix}()`)
  }
  async function buildFixture() {
    expect(await prisma.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_app' }])
    expect(await db.$queryRaw`SELECT current_user`).toEqual([{ current_user: 'stuvin_platform_admin' }])
    await db.organization.createMany({ data: orgs.map(id => ({ id, slug: id, name: `STUVIN ${id}` })) })
    await db.user.createMany({ data: users.map(id => ({ id, name: 'STUVIN Community Member', email: `${id}@example.invalid` })) })
    for (const userId of users) {
      const token = randomUUID()
      await db.session.create({ data: { userId, token, expiresAt: new Date(Date.now() + 3600000) } })
      const secret = process.env.BETTER_AUTH_SECRET || 'dev_secret_replace_in_production'
      cookies.set(userId, `better-auth.session_token=${token}.${encodeURIComponent(createHmac('sha256', secret).update(token).digest('base64'))}`)
    }
    for (const organizationId of [orgA, orgB]) {
      const profile = await db.customerProfile.create({ data: { organizationId, userId: member, fullName: 'STUVIN Linked Member' } })
      if (organizationId === orgA) profileA = profile.id; else profileB = profile.id
      await db.customerPortalAccess.create({ data: { organizationId, userId: member, customerProfileId: profile.id } })
    }
    emailProfile = (await db.customerProfile.create({ data: { organizationId: orgA, fullName: 'STUVIN Unclaimed Guest', email: `${outsider}@example.invalid`, emailNormalized: `${outsider}@example.invalid` } })).id
    const author = await db.staffProfile.create({ data: { organizationId: orgA, userId: staff, fullName: 'STUVIN Community Author' } })
    await db.membership.createMany({ data: [{ organizationId: orgA, userId: staff, role: 'ADMIN' }, { organizationId: orgA, userId: frontDesk, role: 'FRONT_DESK' }] })
    await createPost('public', orgA, author.id)
    await createPost('staff', orgA, author.id, 'STAFF_ONLY')
    await createPost('unassigned', orgA, author.id, null)
    for (const label of ['tierAllowed', 'tierDenied']) {
      const tier = await db.communityAccessTier.create({ data: { organizationId: orgA, name: label } })
      await createPost(label, orgA, author.id, 'ACCESS_TIER', tier.id)
      if (label === 'tierAllowed') grantId = (await db.communityAccessGrant.create({ data: { organizationId: orgA, tierId: tier.id, customerProfileId: profileA, source: 'MANUAL' } })).id
    }
    await createPost('draft', orgA, author.id); await db.communityPost.update({ where: { id: requirePostId('draft') }, data: { status: 'DRAFT' } })
    await createPost('archived', orgA, author.id); await db.communityPost.update({ where: { id: requirePostId('archived') }, data: { archivedAt: new Date() } })
    const foreignAuthor = await db.staffProfile.create({ data: { organizationId: orgC, userId: staff, fullName: 'STUVIN Foreign Author' } })
    const otherAuthor = await db.staffProfile.create({ data: { organizationId: orgB, userId: staff, fullName: 'STUVIN Other Author' } })
    await createPost('foreign', orgC, foreignAuthor.id)
    await createPost('other', orgB, otherAuthor.id)
    await db.communityComment.createMany({ data: Array.from({ length: 56 }, (_, index) => ({ organizationId: orgA, postId: posts.public!, customerProfileId: profileA, body: `Stored comment ${index}`, status: index === 55 ? 'HIDDEN' as const : 'VISIBLE' as const })) })
    assetId = (await db.mediaAsset.create({ data: { organizationId: orgA, title: 'STUVIN Private Image', mediaType: 'IMAGE', mimeType: 'image/png', checksumSha256: 'a'.repeat(64), storageKey: `${orgA}/protected.png`, storageProvider: 'LOCAL_MOCK', status: 'READY', uploadedByStaffProfileId: author.id } })).id
    await db.communityPostMediaAttachment.create({ data: { organizationId: orgA, postId: posts.public!, assetId } })
  }
  beforeAll(() => { pendingSetup = buildFixture(); return pendingSetup })
  beforeEach(() => { browser.cookie = cookies.get(member)! })
  afterAll(async () => {
    await pendingSetup?.catch(() => {})
    await clearFault()
    await db.communityRateLimitHit.deleteMany({ where: scope }); await db.communityPostMediaAttachment.deleteMany({ where: scope }); await db.mediaAsset.deleteMany({ where: scope })
    await db.communityReaction.deleteMany({ where: scope }); await db.communityComment.deleteMany({ where: scope }); await db.communityPostAudience.deleteMany({ where: scope }); await db.communityPostRevision.deleteMany({ where: scope }); await db.communityPost.deleteMany({ where: scope })
    await db.communityAccessGrant.deleteMany({ where: scope }); await db.communityAccessTier.deleteMany({ where: scope })
    await db.customerPortalAccess.deleteMany({ where: scope }); await db.customerProfile.deleteMany({ where: scope }); await db.staffProfile.deleteMany({ where: scope }); await db.membership.deleteMany({ where: scope })
    await db.organization.deleteMany({ where: { id: { in: orgs } } }); await db.user.deleteMany({ where: { id: { in: users } } }); await owner.$disconnect()
  })
  it('returns only associated studios and eligible audiences with actual total counts and protected media URLs', async () => {
    const response = await feed(request()), data = await response.json()
    expect(response.status).toBe(200); expect(response.headers.get('cache-control')).toContain('no-store')
    expect(data.posts.map((post: { id: string }) => post.id)).toEqual([posts.public, posts.tierAllowed, posts.other])
    expect(data.posts[0]).toMatchObject({ title: 'STUVIN public', content: 'Stored public content', studioName: `STUVIN ${orgA}`, commentsCount: 55, likesCount: 0, likedByMe: false, imageUrl: `/api/customer/feed/${posts.public}/media/${assetId}` })
    expect(data.posts[0].comments).toHaveLength(50)
    expect(JSON.stringify(data)).not.toContain('storageKey'); expect(JSON.stringify(data)).not.toContain('Stored staff content')
  })
  it('rejects forged/conflicting studio selectors without granting any association', async () => {
    expect((await feed(request(`/api/customer/feed?organizationId=${orgC}`))).status).toBe(403)
    expect((await feed(request('/api/customer/feed', undefined, { 'x-tenant-id': orgC }))).status).toBe(403)
    expect((await feed(request(`/api/customer/feed?organizationId=${orgA}`, undefined, { 'x-org-id': orgB }))).status).toBe(400)
    const data = await (await feed(request(`/api/customer/feed?organizationId=${orgB}`))).json()
    expect(data.posts.map((post: { id: string }) => post.id)).toEqual([posts.other])
  })
  it('serves only the current published revision and never the newest unselected draft revision', async () => {
    const author = await db.staffProfile.findFirstOrThrow({ where: { organizationId: orgA } })
    const draft = await db.communityPostRevision.create({ data: { organizationId: orgA, postId: posts.public!, revisionNumber: 2, title: 'STUVIN UNSELECTED DRAFT', body: 'PRIVATE UNPUBLISHED REVISION', checksum: 'a'.repeat(64), createdByStaffProfileId: author.id } })
    try {
      const result = await (await feed(request())).json()
      expect(result.posts.find((post: { id: string }) => post.id === posts.public).title).toBe('STUVIN public')
      expect(JSON.stringify(result)).not.toContain('PRIVATE UNPUBLISHED REVISION')
    } finally { await db.communityPostRevision.delete({ where: { id: draft.id } }) }
  })
  it('does not claim email-matched guests or create a customer for an outsider', async () => {
    browser.cookie = cookies.get(outsider)!
    expect(await (await feed(request())).json()).toEqual({ success: true, posts: [] })
    const before = await db.customerProfile.count({ where: scope })
    expect((await reactTo()).status).toBe(404); expect((await commentOn('Unauthorized comment')).status).toBe(404)
    expect(await db.customerProfile.count({ where: scope })).toBe(before)
    expect((await db.customerProfile.findUniqueOrThrow({ where: { id: emailProfile } })).userId).toBeNull()
  })
  it('keeps staff-only content behind actual staff permissions', async () => {
    browser.cookie = cookies.get(frontDesk)!
    expect(await (await feed(request())).json()).toEqual({ success: true, posts: [] })
    browser.cookie = cookies.get(staff)!
    const result = await (await feed(request())).json()
    expect(result.posts.map((post: { id: string }) => post.id)).toContain(posts.staff)
    expect((await reactTo('staff')).status).toBe(404)
  })
  it('revalidates portal revocation, archive, disabled identity and tier expiry from PostgreSQL', async () => {
    await db.customerPortalAccess.updateMany({ where: { organizationId: orgA, userId: member }, data: { status: 'REVOKED' } })
    try {
      expect((await (await feed(request())).json()).posts.map((post: { id: string }) => post.id)).toEqual([posts.other])
      expect((await commentOn('Blocked after revoke')).status).toBe(404)
    } finally { await db.customerPortalAccess.updateMany({ where: { organizationId: orgA, userId: member }, data: { status: 'ACTIVE' } }) }
    await db.customerProfile.update({ where: { id: profileB }, data: { status: 'ARCHIVED' } })
    try { expect((await (await feed(request())).json()).posts.some((post: { id: string }) => post.id === posts.other)).toBe(false) }
    finally { await db.customerProfile.update({ where: { id: profileB }, data: { status: 'ACTIVE' } }) }
    await db.communityAccessGrant.update({ where: { id: grantId }, data: { effectiveTo: new Date(Date.now() - 1000) } })
    try { expect((await (await feed(request())).json()).posts.some((post: { id: string }) => post.id === posts.tierAllowed)).toBe(false); expect((await reactTo('tierAllowed')).status).toBe(404) }
    finally { await db.communityAccessGrant.update({ where: { id: grantId }, data: { effectiveTo: null } }) }
    await db.user.update({ where: { id: member }, data: { disabledAt: new Date() } })
    try { expect((await feed(request())).status).toBe(401); expect((await reactTo()).status).toBe(401) }
    finally { await db.user.update({ where: { id: member }, data: { disabledAt: null } }) }
  })
  it('serializes concurrent reaction toggles and never writes to an inaccessible post', async () => {
    const results = await Promise.all([reactTo(), reactTo()])
    expect(results.map(result => result.status)).toEqual([200, 200])
    expect(await db.communityReaction.count({ where: { postId: requirePostId('public'), customerProfileId: profileA } })).toBe(0)
    for (const label of ['foreign', 'staff', 'tierDenied', 'draft', 'archived', 'unassigned']) {
      expect((await reactTo(label)).status).toBe(404); expect((await commentOn('Denied', label)).status).toBe(404)
    }
  })
  it('persists identical concurrent comment retries once and rejects changed payloads', async () => {
    const headers = { 'idempotency-key': `comment-${suffix}` }
    const results = await Promise.all([commentOn('Saved once', 'public', headers), commentOn('Saved once', 'public', headers)])
    expect(results.map(result => result.status)).toEqual([200, 200])
    const [first, second] = await Promise.all(results.map(result => result.json()))
    expect(first.comment.id).toBe(second.comment.id); expect(first.comment.authorName).toBe('STUVIN Linked Member')
    expect(await db.communityComment.count({ where: { postId: requirePostId('public'), body: 'Saved once' } })).toBe(1)
    expect((await commentOn('Changed', 'public', headers)).status).toBe(409)
    const refreshed = await (await feed(request())).json()
    const post = refreshed.posts.find((item: { id: string }) => item.id === posts.public)
    expect(post.commentsCount).toBe(56)
    expect(post.comments).toHaveLength(50)
    expect(post.comments.at(-1)).toMatchObject({ id: first.comment.id, content: 'Saved once' })
  })
  it('rejects invalid comment types and lengths before writing content', async () => {
    for (const content of ['', 123, 'x'.repeat(5001)]) expect((await commentOn(content)).status).toBe(400)
  })
  it('checks browser Origin/Fetch Metadata and accepts the supported native origin', async () => {
    expect((await reactTo('public', { origin: 'https://foreign.example.invalid' })).status).toBe(403)
    expect((await commentOn('CSRF', 'public', { origin: 'https://foreign.example.invalid' })).status).toBe(403)
    expect((await reactTo('public', { origin: '', 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect((await commentOn('STUVIN native origin', 'public', { origin: 'stuvin://' })).status).toBe(200)
  })
  it('enforces the shared PostgreSQL comment rate limit without persisting rejected content', async () => {
    await db.communityRateLimitHit.createMany({ data: Array.from({ length: 30 }, () => ({ organizationId: orgA, key: member })) })
    try { expect((await commentOn('Rate limited')).status).toBe(429); expect(await db.communityComment.count({ where: { postId: requirePostId('public'), body: 'Rate limited' } })).toBe(0) }
    finally { await db.communityRateLimitHit.deleteMany({ where: { organizationId: orgA, key: member } }) }
  })
  it('writes a tier comment as an eligible linked profile rather than borrowing another profile grant', async () => {
    const tier = await db.communityAccessTier.findFirstOrThrow({ where: { organizationId: orgA, name: 'tierDenied' } })
    const second = await db.customerProfile.create({ data: { organizationId: orgA, userId: member, fullName: 'STUVIN Eligible Second Profile' } })
    const access = await db.customerPortalAccess.create({ data: { organizationId: orgA, userId: member, customerProfileId: second.id } })
    const grant = await db.communityAccessGrant.create({ data: { organizationId: orgA, tierId: tier.id, customerProfileId: second.id } })
    try {
      const result = await commentOn('Authorized second profile', 'tierDenied')
      expect(result.status).toBe(200)
      const payload = await result.json()
      expect(await db.communityComment.findUnique({ where: { id: payload.comment.id } })).toMatchObject({ customerProfileId: second.id })
      await db.customerPortalAccess.update({ where: { id: access.id }, data: { status: 'REVOKED' } })
      expect((await commentOn('Cannot borrow a revoked profile grant', 'tierDenied')).status).toBe(404)
    } finally {
      await db.communityComment.deleteMany({ where: { customerProfileId: second.id } })
      await db.communityAccessGrant.delete({ where: { id: grant.id } }); await db.customerPortalAccess.delete({ where: { id: access.id } }); await db.customerProfile.delete({ where: { id: second.id } })
    }
  })
  it('protects attachment bytes, does not expose local mock storage and never leaks an asset storage key', async () => {
    const routeParams = { params: Promise.resolve({ postId: posts.public!, assetId }) }
    browser.cookie = cookies.get(outsider)!
    expect((await image(request(), routeParams)).status).toBe(404)
    browser.cookie = ''
    expect((await image(request(), routeParams)).status).toBe(401)
    browser.cookie = cookies.get(member)!
    expect((await image(request(), routeParams)).status).toBe(503)
  })
  it('rolls a failed comment and its rate-limit hit back together', async () => {
    const functionName = `community_write_fault_${suffix}`
    await owner.$executeRawUnsafe(`CREATE FUNCTION ${functionName}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."organizationId"='${orgA}' AND NEW.body='Rollback fixture comment' THEN RAISE EXCEPTION 'STUVIN isolated comment write failure'; END IF; RETURN NEW; END $$`)
    await owner.$executeRawUnsafe(`CREATE TRIGGER ${functionName} BEFORE INSERT ON community_comments FOR EACH ROW EXECUTE FUNCTION ${functionName}()`)
    const before = await db.communityRateLimitHit.count({ where: { organizationId: orgA, key: member } })
    try {
      expect((await commentOn('Rollback fixture comment')).status).toBe(500)
      expect(await db.communityComment.count({ where: { postId: requirePostId('public'), body: 'Rollback fixture comment' } })).toBe(0)
      expect(await db.communityRateLimitHit.count({ where: { organizationId: orgA, key: member } })).toBe(before)
    } finally {
      await owner.$executeRawUnsafe(`DROP TRIGGER ${functionName} ON community_comments`)
      await owner.$executeRawUnsafe(`DROP FUNCTION ${functionName}()`)
    }
  })
  it('returns a real error on a tenant query failure and recovers after the policy fault is removed', async () => {
    await owner.$executeRawUnsafe(`CREATE FUNCTION ${fault}() RETURNS boolean LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'STUVIN isolated community query failure'; END $$`)
    await owner.$executeRawUnsafe(`CREATE POLICY ${fault} ON community_posts AS RESTRICTIVE FOR SELECT TO stuvin_app USING ("organizationId" <> '${orgA}' OR ${fault}())`)
    try { expect((await feed(request())).status).toBe(500) }
    finally { await clearFault() }
    expect((await feed(request())).status).toBe(200)
  })
})
