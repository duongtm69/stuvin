import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest'
import { NextRequest } from 'next/server'
import { customerFixture, isolatedCustomerFixtureEnabled } from './helpers/customer-fixture'

const { browser } = vi.hoisted(() => ({ browser: { cookie: '' } }))
vi.mock('next/headers', () => ({ headers: async () => new Headers({ cookie: browser.cookie }) }))
import { GET } from '../app/api/customer/feed/route'
import { POST as reactPost } from '../app/api/customer/feed/[postId]/react/route'
import { POST as commentPost } from '../app/api/customer/feed/[postId]/comment/route'

describe.skipIf(!isolatedCustomerFixtureEnabled)('Customer Feed API with real session and isolated PostgreSQL fixture', () => {
  const fixture = customerFixture()
  beforeAll(async () => { await fixture.setup(); browser.cookie = fixture.state.cookie })
  afterAll(async () => { browser.cookie = ''; await fixture.cleanup() })

  it('returns the five persisted posts from the associated studio', async () => {
    const response = await GET(new NextRequest('http://localhost:4000/api/customer/feed'))
    expect(response.status).toBe(200)
    const result = await response.json()
    expect(result.success).toBe(true)
    expect(result.posts.map((post: { id: string }) => post.id)).toEqual(fixture.state.postIds)
    expect(result.posts[0]).toMatchObject({ title: 'STUVIN Stored Post 0', studioName: 'STUVIN Fixture Studio' })
  })
  it('toggles a persisted reaction on the owned fixture post', async () => {
    const postId = fixture.state.postIds[0]!
    const response = await reactPost(new NextRequest('http://localhost:4000/api/customer/feed/react', { method: 'POST', headers: { origin: 'http://localhost:4000' } }), { params: Promise.resolve({ postId }) })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ success: true, liked: true, likesCount: 1 })
    expect(await fixture.state.db.communityReaction.count({ where: { organizationId: fixture.state.organizationId, postId, customerProfileId: fixture.state.customerId } })).toBe(1)
  })
  it('persists a comment from the real session and returns the stored author', async () => {
    const postId = fixture.state.postIds[0]!, content = 'STUVIN isolated API verification'
    const response = await commentPost(new NextRequest('http://localhost:4000/api/customer/feed/comment', { method: 'POST', headers: { origin: 'http://localhost:4000' }, body: JSON.stringify({ content }) }), { params: Promise.resolve({ postId }) })
    expect(response.status).toBe(200)
    const result = await response.json()
    expect(result).toMatchObject({ success: true, totalComments: 1, comment: { content, authorName: 'STUVIN Fixture Member' } })
    expect(await fixture.state.db.communityComment.findUnique({ where: { id: result.comment.id } })).toMatchObject({ postId, body: content, customerProfileId: fixture.state.customerId })
  })
  it('reads stored promotion content and the current customer reaction', async () => {
    const postId = fixture.state.postIds[0]!
    const post = await fixture.state.db.communityPost.findUniqueOrThrow({ where: { id: postId } })
    if (!post.currentRevisionId) throw new Error('STUVIN published fixture revision is missing')
    await fixture.state.db.communityPostRevision.update({ where: { id: post.currentRevisionId }, data: { title: 'STUVIN Ưu đãi theo dữ liệu đã công bố' } })
    const response = await GET(new NextRequest('http://localhost:4000/api/customer/feed'))
    expect(response.status).toBe(200)
    const result = await response.json()
    expect(result.posts.find((item: { id: string }) => item.id === postId)).toMatchObject({ title: 'STUVIN Ưu đãi theo dữ liệu đã công bố', category: 'promotions', likedByMe: true, likesCount: 1 })
  })
})
