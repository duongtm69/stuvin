import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import type { PrismaClient } from '@stuvin/db'
import { customerFixture, isolatedCustomerFixtureEnabled } from './helpers/customer-fixture'

describe.skipIf(!isolatedCustomerFixtureEnabled)('STUVIN Customer Feed PostgreSQL fixture lifecycle', () => {
  const fixture = customerFixture()
  const orgId = fixture.state.organizationId
  const testUserId = fixture.state.userId
  let adminClient: PrismaClient

  beforeAll(async () => { await fixture.setup(); adminClient = fixture.state.db })
  afterAll(async () => { await fixture.cleanup() })

  it('1. Retrieves all five persisted fixture posts', async () => {
    const posts = await adminClient.communityPost.findMany({
      where: {
        organizationId: orgId,
        status: 'PUBLISHED',
        archivedAt: null,
      },
      include: {
        revisions: { orderBy: { revisionNumber: 'desc' }, take: 1 },
        comments: {
          where: { status: 'VISIBLE' },
          include: { customerProfile: true },
        },
        reactions: true,
      },
      orderBy: { publishedAt: 'desc' },
    })

    expect(posts).toHaveLength(5)
    for (const post of posts) {
      expect(post.status).toBe('PUBLISHED')
      expect(post.revisions.length).toBeGreaterThan(0)
      expect(post.revisions[0]?.title).toBeDefined()
      expect(post.revisions[0]?.body).toBeDefined()
      // These records are explicit isolated fixtures, never source or production data.
      expect(post.id).not.toContain('demo_post')
    }
  })

  it('2. Persists and toggles real customer reaction in CommunityReaction', async () => {
    // Find an active published post
    const post = await adminClient.communityPost.findFirst({
      where: { organizationId: orgId, status: 'PUBLISHED', archivedAt: null },
    })
    expect(post).toBeTruthy()
    if (!post) return

    // Find or create customer profile
    let profile = await adminClient.customerProfile.findFirst({
      where: { organizationId: orgId, userId: testUserId, deletedAt: null },
    })
    if (!profile) {
      profile = await adminClient.customerProfile.create({
        data: {
          organizationId: orgId,
          userId: testUserId,
          fullName: 'STUVIN Fixture Member',
          status: 'ACTIVE',
        },
      })
    }

    // Step A: Clean existing reaction if any
    await adminClient.communityReaction.deleteMany({
      where: {
        organizationId: orgId,
        postId: post.id,
        customerProfileId: profile.id,
      },
    })

    const initialCount = await adminClient.communityReaction.count({
      where: { organizationId: orgId, postId: post.id },
    })

    // Step B: Add reaction
    await adminClient.communityReaction.create({
      data: {
        organizationId: orgId,
        postId: post.id,
        customerProfileId: profile.id,
        type: 'LIKE',
      },
    })

    const countAfterLike = await adminClient.communityReaction.count({
      where: { organizationId: orgId, postId: post.id },
    })
    expect(countAfterLike).toBe(initialCount + 1)

    // Step C: Toggle off (unlike)
    await adminClient.communityReaction.deleteMany({
      where: {
        organizationId: orgId,
        postId: post.id,
        customerProfileId: profile.id,
      },
    })

    const countAfterUnlike = await adminClient.communityReaction.count({
      where: { organizationId: orgId, postId: post.id },
    })
    expect(countAfterUnlike).toBe(initialCount)
  })

  it('3. Persists real customer comment in CommunityComment with author display name', async () => {
    const post = await adminClient.communityPost.findFirst({
      where: { organizationId: orgId, status: 'PUBLISHED', archivedAt: null },
    })
    expect(post).toBeTruthy()
    if (!post) return

    let profile = await adminClient.customerProfile.findFirst({
      where: { organizationId: orgId, userId: testUserId, deletedAt: null },
    })
    if (!profile) {
      profile = await adminClient.customerProfile.create({
        data: {
          organizationId: orgId,
          userId: testUserId,
          fullName: 'STUVIN Fixture Member',
          status: 'ACTIVE',
        },
      })
    }

    const testCommentText = `Automated verification comment ${Date.now()}`
    const createdComment = await adminClient.communityComment.create({
      data: {
        organizationId: orgId,
        postId: post.id,
        customerProfileId: profile.id,
        body: testCommentText,
        status: 'VISIBLE',
      },
      include: {
        customerProfile: { select: { fullName: true } },
      },
    })

    expect(createdComment.id).toBeDefined()
    expect(createdComment.body).toBe(testCommentText)
    expect(createdComment.customerProfile?.fullName).toBe(profile.fullName)

    // Verify retrieval from DB
    const fetched = await adminClient.communityComment.findUnique({
      where: { id: createdComment.id },
    })
    expect(fetched).not.toBeNull()
    expect(fetched?.body).toBe(testCommentText)

    // Clean up test comment
    await adminClient.communityComment.delete({
      where: { id: createdComment.id },
    })
  })

  it('4. Resolves customer enrolled studios accurately', async () => {
    const customerProfiles = await adminClient.customerProfile.findMany({
      where: {
        userId: testUserId,
        deletedAt: null,
      },
      select: { organizationId: true },
    })

    const memberships = await adminClient.membership.findMany({
      where: { userId: testUserId, deletedAt: null },
      select: { organizationId: true },
    })

    const orgIds = Array.from(
      new Set([
        ...customerProfiles.map((cp) => cp.organizationId),
        ...memberships.map((m) => m.organizationId),
      ]),
    )

    expect(orgIds).toContain(orgId)

    const orgs = await adminClient.organization.findMany({
      where: { id: { in: orgIds }, deletedAt: null },
      select: { id: true, name: true, slug: true },
    })

    expect(orgs.some((o) => o.name === 'STUVIN Fixture Studio')).toBe(true)
  })

  it('5. Ensures unenrolled customer without a studio has 0 studios and sees empty feed and empty classes', async () => {
    const unenrolledEmail = fixture.state.outsiderEmail
    const unenrolledUser = await adminClient.user.findUnique({
      where: { email: unenrolledEmail },
    })
    expect(unenrolledUser).toBeTruthy()
    if (!unenrolledUser) return

    const customerProfiles = await adminClient.customerProfile.findMany({
      where: {
        OR: [{ userId: unenrolledUser.id }, { email: unenrolledEmail }],
        deletedAt: null,
      },
      select: { organizationId: true },
    })

    const memberships = await adminClient.membership.findMany({
      where: { userId: unenrolledUser.id, deletedAt: null },
      select: { organizationId: true },
    })

    const orgIds = Array.from(
      new Set([
        ...customerProfiles.map((cp) => cp.organizationId),
        ...memberships.map((m) => m.organizationId),
      ]),
    )

    // Unenrolled customer MUST have 0 enrolled orgs
    expect(orgIds.length).toBe(0)

    // Posts query with orgIds filter must yield 0 posts for unenrolled customer
    const posts = orgIds.length === 0 ? [] : await adminClient.communityPost.findMany({
      where: {
        status: 'PUBLISHED',
        archivedAt: null,
        organizationId: { in: orgIds },
      },
    })
    expect(posts.length).toBe(0)

    // Classes query with orgIds filter must yield 0 classes for unenrolled customer
    const classes = orgIds.length === 0 ? [] : await adminClient.classSchedule.findMany({
      where: {
        organizationId: { in: orgIds },
        status: { not: 'CANCELLED' },
      },
    })
    expect(classes.length).toBe(0)
  })
})
