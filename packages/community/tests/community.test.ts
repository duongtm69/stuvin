import { describe, it, expect, beforeEach } from 'vitest'
import { platformPrisma as prisma } from '@stuvin/db'
import {
  CommunityTierService,
  CommunityPostService,
  CommunityFeedService,
  CommunityCommentService,
  CommunityReactionService,
  CommunityModerationService,
  CommunitySchedulerService,
  CommunityAccessEvaluatorService,
  sanitizeContent,
  DatabaseRateLimiterStore,
  DistributedRateLimiter,
  normalizePublishAt,
  CommunityAccessDeniedError,
  PostArchivedError,
  TierNotFoundError,
  TierArchivedError,
  ConcurrencyConflictError,
  IdempotencyConflictError,
  InvalidReplyDepthError,
  InvalidParentCommentError,
  RateLimitExceededError,
  XSSValidationError,
  CustomerPortalAccessInactiveError,
  CrossTenantReferenceError,
} from '../src/index'

describe('STUVIN Phase 4.0: Community Posts, Member Feed & Access Tiers — Comprehensive P0 Suite', () => {
  const orgA = 'test_org_comm_a'
  const orgB = 'test_org_comm_b'

  let tierService: CommunityTierService
  let postService: CommunityPostService
  let feedService: CommunityFeedService
  let commentService: CommunityCommentService
  let reactionService: CommunityReactionService
  let moderationService: CommunityModerationService
  let schedulerService: CommunitySchedulerService
  let accessEvaluator: CommunityAccessEvaluatorService

  let customerAId: string
  let customerBId: string
  let customerCId: string // No access customer
  let offeringVipId: string

  beforeEach(async () => {
    // Setup services
    tierService = new CommunityTierService()
    postService = new CommunityPostService()
    feedService = new CommunityFeedService()
    commentService = new CommunityCommentService()
    reactionService = new CommunityReactionService()
    moderationService = new CommunityModerationService()
    schedulerService = new CommunitySchedulerService()
    accessEvaluator = new CommunityAccessEvaluatorService()

    // 1. Create test organizations if needed
    await prisma.organization.upsert({
      where: { id: orgA },
      create: { id: orgA, name: 'Org Community A', slug: 'comm-a' },
      update: { name: 'Org Community A' },
    })

    await prisma.organization.upsert({
      where: { id: orgB },
      create: { id: orgB, name: 'Org Community B', slug: 'comm-b' },
      update: { name: 'Org Community B' },
    })

    // Clean community data for test orgs
    await prisma.communityRateLimitHit.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await prisma.communityModerationEvent.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await prisma.communityReaction.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await prisma.communityComment.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await prisma.communityPostAudience.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await prisma.communityPostRevision.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await prisma.communityPost.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await prisma.communityAccessGrant.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await prisma.communityAccessTierRule.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await prisma.communityAccessTier.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })

    // Clean test entitlements and portal accesses
    await prisma.entitlement.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await prisma.customerPortalAccess.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await prisma.customerTagAssignment.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await prisma.customerProfile.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })
    await prisma.offering.deleteMany({ where: { organizationId: { in: [orgA, orgB] } } })

    // Create Offering for VIP
    const off = await prisma.offering.create({
      data: {
        organizationId: orgA,
        name: 'VIP Membership Offering',
        type: 'MEMBERSHIP',
        status: 'ACTIVE',
      },
    })
    offeringVipId = off.id

    // Create Customer Profiles
    const custA = await prisma.customerProfile.create({
      data: {
        organizationId: orgA,
        fullName: 'Customer Alice (VIP Entitlement)',
        email: 'alice@example.com',
        phone: '0901111111',
        status: 'ACTIVE',
      },
    })
    customerAId = custA.id

    const custB = await prisma.customerProfile.create({
      data: {
        organizationId: orgA,
        fullName: 'Customer Bob (Manual Grant)',
        email: 'bob@example.com',
        phone: '0902222222',
        status: 'ACTIVE',
      },
    })
    customerBId = custB.id

    const custC = await prisma.customerProfile.create({
      data: {
        organizationId: orgA,
        fullName: 'Customer Charlie (Standard No Access)',
        email: 'charlie@example.com',
        phone: '0903333333',
        status: 'ACTIVE',
      },
    })
    customerCId = custC.id

    // Create Users for portal access foreign key
    await prisma.user.upsert({
      where: { id: 'user_alice' },
      create: { id: 'user_alice', email: 'alice@example.com', name: 'Alice' },
      update: {},
    })
    await prisma.user.upsert({
      where: { id: 'user_bob' },
      create: { id: 'user_bob', email: 'bob@example.com', name: 'Bob' },
      update: {},
    })
    await prisma.user.upsert({
      where: { id: 'user_charlie' },
      create: { id: 'user_charlie', email: 'charlie@example.com', name: 'Charlie' },
      update: {},
    })

    // Setup CustomerPortalAccess
    await prisma.customerPortalAccess.createMany({
      data: [
        { organizationId: orgA, userId: 'user_alice', customerProfileId: customerAId, status: 'ACTIVE' },
        { organizationId: orgA, userId: 'user_bob', customerProfileId: customerBId, status: 'ACTIVE' },
        { organizationId: orgA, userId: 'user_charlie', customerProfileId: customerCId, status: 'ACTIVE' },
      ],
    })
  })

  // -------------------------------------------------------------
  // Test 1 & 2: Tenant Isolation & Cross-Tenant Rejection
  // -------------------------------------------------------------
  it('Test 1 & 2: Post/tier/grant tenant isolation and cross-tenant reference rejection', async () => {
    // Create tier in orgA
    const tierA = await tierService.createTier({ organizationId: orgA }, { name: 'Org A Tier' })

    // Create tier in orgB
    const tierB = await tierService.createTier({ organizationId: orgB }, { name: 'Org B Tier' })

    // Tenant in orgA cannot see or access tierB
    await expect(tierService.getTierById({ organizationId: orgA }, tierB.id)).rejects.toThrow(TierNotFoundError)

    // orgA cannot create grant referencing tierB
    await expect(
      tierService.createGrant({ organizationId: orgA }, tierB.id, {
        customerProfileId: customerAId,
      }),
    ).rejects.toThrow(TierNotFoundError)

    // orgA cannot add rule referencing offering in orgB
    const offB = await prisma.offering.create({
      data: {
        organizationId: orgB,
        name: 'Offering Org B',
        type: 'MEMBERSHIP',
        status: 'ACTIVE',
      },
    })

    await expect(
      tierService.addRule({ organizationId: orgA }, tierA.id, {
        ruleType: 'OFFERING_ENTITLEMENT',
        referenceId: offB.id,
      }),
    ).rejects.toThrow(CrossTenantReferenceError)
  })

  // -------------------------------------------------------------
  // Test 3: Customer without access receives 404 with zero metadata leakage
  // -------------------------------------------------------------
  it('Test 3: Ineligible customer receives 404 with zero metadata leakage', async () => {
    const tier = await tierService.createTier({ organizationId: orgA }, { name: 'Exclusive Tier' })

    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      {
        title: 'Top Secret VIP Announcement',
        body: 'Confidential insider details',
        audiences: [{ audienceType: 'ACCESS_TIER', accessTierId: tier.id }],
      },
    )

    await postService.publishPost({ organizationId: orgA }, post!.id, 1)

    // Customer Charlie has no entitlement/grant
    await expect(
      feedService.getPostDetail(
        { organizationId: orgA, customerProfileId: customerCId, isStaff: false },
        post!.id,
      ),
    ).rejects.toThrow(CommunityAccessDeniedError)

    // Charlie's feed returns 0 items
    const feed = await feedService.getFeed(
      { organizationId: orgA, customerProfileId: customerCId, isStaff: false },
      { limit: 20 },
    )
    expect(feed.items.length).toBe(0)
  })

  // -------------------------------------------------------------
  // Test 4 & 5: Active entitlement grants access, revocation removes immediately
  // -------------------------------------------------------------
  it('Test 4 & 5: Active entitlement grants access and revocation/expiry removes access immediately', async () => {
    const tier = await tierService.createTier({ organizationId: orgA }, { name: 'VIP Tier' })
    await tierService.addRule({ organizationId: orgA }, tier.id, {
      ruleType: 'OFFERING_ENTITLEMENT',
      referenceId: offeringVipId,
    })

    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      {
        title: 'VIP Masterclass',
        body: 'Welcome VIP members',
        audiences: [{ audienceType: 'ACCESS_TIER', accessTierId: tier.id }],
      },
    )
    await postService.publishPost({ organizationId: orgA }, post!.id, 1)

    // Alice has no entitlement yet -> 404
    await expect(
      feedService.getPostDetail(
        { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
        post!.id,
      ),
    ).rejects.toThrow(CommunityAccessDeniedError)

    // 1. Grant Active Entitlement to Alice
    const ent = await prisma.entitlement.create({
      data: {
        organizationId: orgA,
        customerId: customerAId,
        offeringId: offeringVipId,
        status: 'ACTIVE',
        validFrom: new Date(),
        validUntil: new Date(Date.now() + 86400000), // +1 day
      },
    })

    // Alice now immediately has access
    const postDetail = await feedService.getPostDetail(
      { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
      post!.id,
    )
    expect(postDetail).not.toBeNull()
    expect(postDetail?.title).toBe('VIP Masterclass')

    // 2. Revoke Entitlement (status = REVOKED)
    await prisma.entitlement.update({
      where: { id: ent.id },
      data: { status: 'REVOKED' },
    })

    // Alice immediately loses access (404)
    await expect(
      feedService.getPostDetail(
        { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
        post!.id,
      ),
    ).rejects.toThrow(CommunityAccessDeniedError)
  })

  // -------------------------------------------------------------
  // Test 6: Manual Grant and Revocation
  // -------------------------------------------------------------
  it('Test 6: Manual grant and revocation effective immediately', async () => {
    const tier = await tierService.createTier({ organizationId: orgA }, { name: 'Special VIP' })
    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      {
        title: 'Special VIP Perks',
        body: 'Enjoy your perks Bob',
        audiences: [{ audienceType: 'ACCESS_TIER', accessTierId: tier.id }],
      },
    )
    await postService.publishPost({ organizationId: orgA }, post!.id, 1)

    // Bob has no access yet
    await expect(
      feedService.getPostDetail(
        { organizationId: orgA, customerProfileId: customerBId, isStaff: false },
        post!.id,
      ),
    ).rejects.toThrow(CommunityAccessDeniedError)

    // Create manual grant for Bob
    const grant = await tierService.createGrant({ organizationId: orgA, userId: 'admin_1' }, tier.id, {
      customerProfileId: customerBId,
    })

    // Bob now has access
    const detail = await feedService.getPostDetail(
      { organizationId: orgA, customerProfileId: customerBId, isStaff: false },
      post!.id,
    )
    expect(detail?.title).toBe('Special VIP Perks')

    // Revoke manual grant
    await tierService.revokeGrant({ organizationId: orgA, userId: 'admin_1' }, grant.id)

    // Bob immediately loses access
    await expect(
      feedService.getPostDetail(
        { organizationId: orgA, customerProfileId: customerBId, isStaff: false },
        post!.id,
      ),
    ).rejects.toThrow(CommunityAccessDeniedError)
  })

  // -------------------------------------------------------------
  // Test 7: Archived tier rejected for new work
  // -------------------------------------------------------------
  it('Test 7: Archived tier rejected for new rules, grants, and posts', async () => {
    const tier = await tierService.createTier({ organizationId: orgA }, { name: 'Old Tier' })
    await tierService.archiveTier({ organizationId: orgA }, tier.id, 1)

    // Attempt to add rule -> TierArchivedError
    await expect(
      tierService.addRule({ organizationId: orgA }, tier.id, {
        ruleType: 'CUSTOMER_TAG',
        referenceId: 'some-tag',
      }),
    ).rejects.toThrow(TierArchivedError)

    // Attempt to create grant -> TierArchivedError
    await expect(
      tierService.createGrant({ organizationId: orgA }, tier.id, {
        customerProfileId: customerAId,
      }),
    ).rejects.toThrow(TierArchivedError)

    // Attempt to create post targeting archived tier -> TierArchivedError
    await expect(
      postService.createPostDraft(
        { organizationId: orgA, staffProfileId: 'staff_1' },
        {
          title: 'Post to Old Tier',
          body: 'Body',
          audiences: [{ audienceType: 'ACCESS_TIER', accessTierId: tier.id }],
        },
      ),
    ).rejects.toThrow(TierArchivedError)
  })

  // -------------------------------------------------------------
  // Test 8: Draft/scheduled/archived posts hidden from customer feed
  // -------------------------------------------------------------
  it('Test 8: Draft, scheduled, and archived posts hidden from customer feed', async () => {
    // Draft post
    await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      {
        title: 'Draft Post',
        body: 'Draft body',
        audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }],
      },
    )

    // Scheduled post
    const sched = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      {
        title: 'Scheduled Post',
        body: 'Scheduled body',
        audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }],
      },
    )
    await postService.schedulePost({ organizationId: orgA }, sched!.id, {
      expectedVersion: 1,
      publishAt: new Date(Date.now() + 3600000).toISOString(),
    })

    // Published post
    const pub = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      {
        title: 'Visible Published Post',
        body: 'Visible to all',
        audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }],
      },
    )
    await postService.publishPost({ organizationId: orgA }, pub!.id, 1)

    // Customer Charlie query feed
    const feed = await feedService.getFeed(
      { organizationId: orgA, customerProfileId: customerCId, isStaff: false },
      { limit: 20 },
    )

    expect(feed.items.length).toBe(1)
    expect(feed.items[0]?.title).toBe('Visible Published Post')
  })

  // -------------------------------------------------------------
  // Test 9 & 10: Published revision immutable & historical preservation
  // -------------------------------------------------------------
  it('Test 9 & 10: Revisions are immutable and preserved historically after edits', async () => {
    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      {
        title: 'Initial Announcement v1',
        body: 'Initial content',
        audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }],
      },
    )

    // Create Revision 2
    const updatedPost = await postService.createRevision(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      post!.id,
      {
        expectedVersion: 1,
        title: 'Updated Announcement v2',
        body: 'Updated content',
      },
    )

    expect(updatedPost.version).toBe(2)
    expect(updatedPost.revisions.length).toBe(2)

    // Check historical revision 1 is intact
    const rev1 = updatedPost.revisions.find((r) => r.revisionNumber === 1)
    const rev2 = updatedPost.revisions.find((r) => r.revisionNumber === 2)

    expect(rev1?.title).toBe('Initial Announcement v1')
    expect(rev2?.title).toBe('Updated Announcement v2')
  })

  // -------------------------------------------------------------
  // Test 11: Stale expectedVersion returns 409
  // -------------------------------------------------------------
  it('Test 11: Stale expectedVersion returns 409 CONCURRENCY_CONFLICT', async () => {
    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      {
        title: 'Version Test Post',
        body: 'Body',
        audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }],
      },
    )

    // Post is version 1. Requesting edit with expectedVersion: 2 fails
    await expect(
      postService.createRevision(
        { organizationId: orgA, staffProfileId: 'staff_1' },
        post!.id,
        {
          expectedVersion: 99,
          title: 'Conflict Title',
          body: 'Conflict Body',
        },
      ),
    ).rejects.toThrow(ConcurrencyConflictError)
  })

  // -------------------------------------------------------------
  // Test 12 & 13 & 14: Scheduler Lease Locking & Crash Recovery
  // -------------------------------------------------------------
  it('Test 12, 13 & 14: Scheduler lease locking, duplicate run deduplication, and crash recovery', async () => {
    const dueTime = new Date(Date.now() - 5000) // 5 seconds in past

    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      {
        title: 'Due Scheduled Post',
        body: 'Publish me now',
        audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }],
      },
    )

    await prisma.communityPost.update({
      where: { id: post!.id },
      data: {
        status: 'SCHEDULED',
        publishAt: dueTime,
      },
    })

    // Simulate Worker 1 and Worker 2 running concurrently
    const [res1, res2] = await Promise.all([
      schedulerService.processDuePosts('worker_1', 10, 30000),
      schedulerService.processDuePosts('worker_2', 10, 30000),
    ])

    // Exactly one worker claimed and published the post
    expect(res1.publishedCount + res2.publishedCount).toBe(1)

    // Post is now PUBLISHED
    const postCheck = await prisma.communityPost.findUnique({ where: { id: post!.id } })
    expect(postCheck?.status).toBe('PUBLISHED')
    expect(postCheck?.leaseLockedBy).toBeNull()

    // Test Worker Crash Recovery: simulate a post with an expired lease
    const crashedPost = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      {
        title: 'Crashed Post',
        body: 'Recover me',
        audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }],
      },
    )

    await prisma.communityPost.update({
      where: { id: crashedPost!.id },
      data: {
        status: 'SCHEDULED',
        publishAt: dueTime,
        leaseLockedBy: 'dead_worker',
        leaseLockedUntil: new Date(Date.now() - 10000), // Expired lease
      },
    })

    const recoveryRes = await schedulerService.processDuePosts('recovery_worker', 10, 30000)
    expect(recoveryRes.publishedCount).toBe(1)

    const recovered = await prisma.communityPost.findUnique({ where: { id: crashedPost!.id } })
    expect(recovered?.status).toBe('PUBLISHED')
  })

  // -------------------------------------------------------------
  // Test 16: Deterministic DST & UTC normalization
  // -------------------------------------------------------------
  it('Test 16: Deterministic DST & UTC scheduling normalization', () => {
    const utcDate = normalizePublishAt('2026-08-19T10:00:00.000Z', 'Asia/Ho_Chi_Minh')
    expect(utcDate.toISOString()).toBe('2026-08-19T10:00:00.000Z')
  })

  // -------------------------------------------------------------
  // Test 17: Stable cursor feed pagination without duplicates
  // -------------------------------------------------------------
  it('Test 17: Stable cursor feed pagination without duplicates or missing posts', async () => {
    // Create 5 published posts with distinct publishedAt
    const postIds: string[] = []
    for (let i = 1; i <= 5; i++) {
      const p = await postService.createPostDraft(
        { organizationId: orgA, staffProfileId: 'staff_1' },
        {
          title: `Pagination Post #${i}`,
          body: `Body ${i}`,
          audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }],
        },
      )
      await postService.publishPost({ organizationId: orgA }, p!.id, 1)
      postIds.push(p!.id)
    }

    // Query page 1 (limit 2)
    const page1 = await feedService.getFeed(
      { organizationId: orgA, customerProfileId: customerCId, isStaff: false },
      { limit: 2 },
    )
    expect(page1.items.length).toBe(2)
    expect(page1.hasMore).toBe(true)
    expect(page1.nextCursor).not.toBeNull()

    // Query page 2 using cursor (limit 2)
    const page2 = await feedService.getFeed(
      { organizationId: orgA, customerProfileId: customerCId, isStaff: false },
      { cursor: page1.nextCursor!, limit: 2 },
    )
    expect(page2.items.length).toBe(2)

    // Verify disjoint sets (no duplicates)
    const set1 = new Set(page1.items.map((i) => i.id))
    const set2 = new Set(page2.items.map((i) => i.id))
    for (const id of set2) {
      expect(set1.has(id)).toBe(false)
    }
  })

  // -------------------------------------------------------------
  // Test 19: HTML / XSS Sanitizer Rejection
  // -------------------------------------------------------------
  it('Test 19: HTML / XSS sanitizer rejection of dangerous script and event handlers', () => {
    expect(() =>
      sanitizeContent('Normal Title', '<script>alert("hack")</script>', 'SANITIZED_HTML'),
    ).toThrow(XSSValidationError)

    expect(() =>
      sanitizeContent('Normal Title', '<a href="javascript:stealCookies()">Click me</a>', 'SANITIZED_HTML'),
    ).toThrow(XSSValidationError)

    expect(() =>
      sanitizeContent('Normal Title', '<img src="x" onerror="alert(1)" />', 'SANITIZED_HTML'),
    ).toThrow(XSSValidationError)

    const clean = sanitizeContent('<b>Safe</b>', '<p>Hello <strong>world</strong></p>', 'SANITIZED_HTML')
    expect(clean.sanitizedTitle).toBe('<b>Safe</b>')
    expect(clean.checksum).toBeDefined()
  })

  // -------------------------------------------------------------
  // Test 20 & 21: Comment Idempotency & Conflict Detection
  // -------------------------------------------------------------
  it('Test 20 & 21: Comment idempotency deduplication and conflict detection on modified payload', async () => {
    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      {
        title: 'Comment Test Post',
        body: 'Body',
        audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }],
      },
    )
    await postService.publishPost({ organizationId: orgA }, post!.id, 1)

    const key = 'idem_comm_test_1'

    // First comment
    const comment1 = await commentService.createComment(
      { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
      post!.id,
      {
        body: 'First comment text',
        idempotencyKey: key,
      },
    )

    // Replay with identical payload -> returns existing comment
    const commentReplay = await commentService.createComment(
      { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
      post!.id,
      {
        body: 'First comment text',
        idempotencyKey: key,
      },
    )
    expect(commentReplay.id).toBe(comment1.id)

    // Replay with different body -> 409 IDEMPOTENCY_CONFLICT
    await expect(
      commentService.createComment(
        { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
        post!.id,
        {
          body: 'Different altered text',
          idempotencyKey: key,
        },
      ),
    ).rejects.toThrow(IdempotencyConflictError)
  })

  // -------------------------------------------------------------
  // Test 22: Parent comment cross-post & 1-level reply constraint
  // -------------------------------------------------------------
  it('Test 22: 1-level nesting reply constraint and cross-post rejection', async () => {
    const post1 = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      { title: 'Post 1', body: 'Body 1', audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }] },
    )
    await postService.publishPost({ organizationId: orgA }, post1!.id, 1)

    const post2 = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      { title: 'Post 2', body: 'Body 2', audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }] },
    )
    await postService.publishPost({ organizationId: orgA }, post2!.id, 1)

    // Top-level comment on post1
    const parentComment = await commentService.createComment(
      { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
      post1!.id,
      { body: 'Top comment', idempotencyKey: 'key_top' },
    )

    // Reply to parentComment on post1 (Level 1 reply -> OK)
    const replyComment = await commentService.createComment(
      { organizationId: orgA, customerProfileId: customerBId, isStaff: false },
      post1!.id,
      { body: 'Reply level 1', parentCommentId: parentComment.id, idempotencyKey: 'key_rep1' },
    )
    expect(replyComment.parentCommentId).toBe(parentComment.id)

    // Attempt reply to replyComment (Level 2 nesting -> InvalidReplyDepthError)
    await expect(
      commentService.createComment(
        { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
        post1!.id,
        { body: 'Reply level 2', parentCommentId: replyComment.id, idempotencyKey: 'key_rep2' },
      ),
    ).rejects.toThrow(InvalidReplyDepthError)

    // Attempt reply referencing parent from different post (post2) -> InvalidParentCommentError
    await expect(
      commentService.createComment(
        { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
        post2!.id,
        { body: 'Cross post reply', parentCommentId: parentComment.id, idempotencyKey: 'key_cross' },
      ),
    ).rejects.toThrow(InvalidParentCommentError)
  })

  // -------------------------------------------------------------
  // Test 23 & 28: Moderation & Audit trail
  // -------------------------------------------------------------
  it('Test 23 & 28: Comment moderation (hide/restore) retains append-only audit events', async () => {
    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      { title: 'Mod Test Post', body: 'Body', audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }] },
    )
    await postService.publishPost({ organizationId: orgA }, post!.id, 1)

    const comment = await commentService.createComment(
      { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
      post!.id,
      { body: 'Inappropriate content', idempotencyKey: 'mod_comm_1' },
    )

    // Moderator hides comment
    await moderationService.moderateComment(
      { organizationId: orgA, userId: 'mod_user_1', isStaff: true },
      comment.id,
      { action: 'HIDE', reason: 'Spam violation' },
    )

    // Verify comment is HIDDEN
    const updated = await prisma.communityComment.findUnique({ where: { id: comment.id } })
    expect(updated?.status).toBe('HIDDEN')

    // Customer viewing comments sees placeholder
    const list = await commentService.listComments(
      { organizationId: orgA, customerProfileId: customerBId, isStaff: false },
      post!.id,
    )
    expect(list.length).toBe(0) // Hidden filtered out for customer

    // Audit event recorded in community_moderation_events
    const events = await moderationService.listModerationEvents({ organizationId: orgA })
    expect(events.length).toBeGreaterThan(0)
    expect(events[0]?.action).toBe('HIDE')
    expect(events[0]?.reason).toBe('Spam violation')
  })

  // -------------------------------------------------------------
  // Test 25: Atomic reaction updates and aggregates
  // -------------------------------------------------------------
  it('Test 25: Reaction toggling is atomic and maintains correct aggregate counts', async () => {
    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      { title: 'Reaction Post', body: 'Body', audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }] },
    )
    await postService.publishPost({ organizationId: orgA }, post!.id, 1)

    // Alice reacts LIKE
    await reactionService.toggleReaction(
      { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
      post!.id,
      { type: 'LIKE' },
    )

    // Bob reacts LOVE
    await reactionService.toggleReaction(
      { organizationId: orgA, customerProfileId: customerBId, isStaff: false },
      post!.id,
      { type: 'LOVE' },
    )

    let summary = await reactionService.getReactionSummary(
      { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
      post!.id,
    )
    expect(summary.total).toBe(2)
    expect(summary.LIKE).toBe(1)
    expect(summary.LOVE).toBe(1)
    expect(summary.myReaction).toBe('LIKE')

    // Alice changes reaction to CELEBRATE
    await reactionService.toggleReaction(
      { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
      post!.id,
      { type: 'CELEBRATE' },
    )

    summary = await reactionService.getReactionSummary(
      { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
      post!.id,
    )
    expect(summary.total).toBe(2)
    expect(summary.LIKE).toBe(0)
    expect(summary.CELEBRATE).toBe(1)
    expect(summary.myReaction).toBe('CELEBRATE')

    // Alice removes reaction
    await reactionService.toggleReaction(
      { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
      post!.id,
      { type: null },
    )

    summary = await reactionService.getReactionSummary(
      { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
      post!.id,
    )
    expect(summary.total).toBe(1)
    expect(summary.myReaction).toBeNull()
  })

  // -------------------------------------------------------------
  // Test 26: Archived post rejects comments and reactions
  // -------------------------------------------------------------
  it('Test 26: Archived post rejects new comments and reactions', async () => {
    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      { title: 'Post To Archive', body: 'Body', audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }] },
    )
    await postService.publishPost({ organizationId: orgA }, post!.id, 1)

    // Archive post
    await postService.archivePost({ organizationId: orgA, userId: 'admin_1' }, post!.id, 2)

    // Attempt comment -> PostArchivedError
    await expect(
      commentService.createComment(
        { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
        post!.id,
        { body: 'Late comment', idempotencyKey: 'late_comm' },
      ),
    ).rejects.toThrow(PostArchivedError)

    // Attempt reaction -> PostArchivedError
    await expect(
      reactionService.toggleReaction(
        { organizationId: orgA, customerProfileId: customerAId, isStaff: false },
        post!.id,
        { type: 'LIKE' },
      ),
    ).rejects.toThrow(PostArchivedError)
  })

  // -------------------------------------------------------------
  // Test 27: Comment Rate Limiter with pg_advisory_xact_lock
  // -------------------------------------------------------------
  it('Test 27: Comment rate limiter enforces threshold and serializes concurrency', async () => {
    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      { title: 'Rate Limit Post', body: 'Body', audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }] },
    )
    await postService.publishPost({ organizationId: orgA }, post!.id, 1)

    const limiter = new DistributedRateLimiter(new DatabaseRateLimiterStore(), 3, 60000) // max 3

    // 3 allowed hits
    await limiter.checkRateLimit({ organizationId: orgA, actorId: customerAId, subjectId: post!.id, category: 'COMMENT' })
    await limiter.checkRateLimit({ organizationId: orgA, actorId: customerAId, subjectId: post!.id, category: 'COMMENT' })
    await limiter.checkRateLimit({ organizationId: orgA, actorId: customerAId, subjectId: post!.id, category: 'COMMENT' })

    // 4th hit throws RateLimitExceededError
    await expect(
      limiter.checkRateLimit({ organizationId: orgA, actorId: customerAId, subjectId: post!.id, category: 'COMMENT' }),
    ).rejects.toThrow(RateLimitExceededError)
  })

  // -------------------------------------------------------------
  // Test 12: Concurrent publish has one winner
  // -------------------------------------------------------------
  it('Test 12: Concurrent publish with expectedVersion has one winner and other gets 409', async () => {
    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      { title: 'Concurrent Publish Post', body: 'Body', audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }] },
    )

    const results = await Promise.allSettled([
      postService.publishPost({ organizationId: orgA }, post!.id, 1),
      postService.publishPost({ organizationId: orgA }, post!.id, 1),
    ])

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')

    expect(fulfilled.length).toBe(1)
    expect(rejected.length).toBe(1)
  })

  // -------------------------------------------------------------
  // Test 18: Personalized cache does not leak cross-viewer access
  // -------------------------------------------------------------
  it('Test 18: Personalized cache fingerprint does not leak cross-viewer access', async () => {
    const tier = await tierService.createTier({ organizationId: orgA }, { name: 'VIP Cache Tier' })
    await tierService.createGrant({ organizationId: orgA, userId: 'admin_1' }, tier.id, {
      customerProfileId: customerAId,
    })

    const evalA = await accessEvaluator.evaluateCustomerTiers({ organizationId: orgA }, customerAId)
    const evalC = await accessEvaluator.evaluateCustomerTiers({ organizationId: orgA }, customerCId)

    expect(evalA.eligibilityVersion).not.toBe(evalC.eligibilityVersion)
    expect(evalA.matchedTierIds).toContain(tier.id)
    expect(evalC.matchedTierIds.length).toBe(0)
  })

  // -------------------------------------------------------------
  // Test 24: Customer without post access cannot comment or react
  // -------------------------------------------------------------
  it('Test 24: Customer without post access cannot comment or react', async () => {
    const tier = await tierService.createTier({ organizationId: orgA }, { name: 'VIP Only' })
    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      { title: 'VIP Post', body: 'Body', audiences: [{ audienceType: 'ACCESS_TIER', accessTierId: tier.id }] },
    )
    await postService.publishPost({ organizationId: orgA }, post!.id, 1)

    // Charlie has no access to VIP post
    await expect(
      commentService.createComment(
        { organizationId: orgA, customerProfileId: customerCId, isStaff: false },
        post!.id,
        { body: 'Sneaky comment', idempotencyKey: 'sneak_comm' },
      ),
    ).rejects.toThrow(CommunityAccessDeniedError)

    await expect(
      reactionService.toggleReaction(
        { organizationId: orgA, customerProfileId: customerCId, isStaff: false },
        post!.id,
        { type: 'LIKE' },
      ),
    ).rejects.toThrow(CommunityAccessDeniedError)
  })

  // -------------------------------------------------------------
  // Test 30: CustomerPortalAccess inactive denial
  // -------------------------------------------------------------
  it('Test 30: CustomerPortalAccess inactive throws CustomerPortalAccessInactiveError', async () => {
    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      { title: 'Public Post', body: 'Body', audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }] },
    )
    await postService.publishPost({ organizationId: orgA }, post!.id, 1)

    // Deactivate portal access for Charlie
    await prisma.customerPortalAccess.updateMany({
      where: { organizationId: orgA, customerProfileId: customerCId },
      data: { status: 'REVOKED' },
    })

    await expect(
      commentService.createComment(
        { organizationId: orgA, customerProfileId: customerCId, isStaff: false },
        post!.id,
        { body: 'Inactive portal comment', idempotencyKey: 'inact_comm' },
      ),
    ).rejects.toThrow(CustomerPortalAccessInactiveError)
  })

  // -------------------------------------------------------------
  // Test 31: Cross-tenant feed/detail returns 404
  // -------------------------------------------------------------
  it('Test 31: Cross-tenant feed and detail queries return 404', async () => {
    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      { title: 'Org A Post', body: 'Body', audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }] },
    )
    await postService.publishPost({ organizationId: orgA }, post!.id, 1)

    // Querying post with Org B tenant context -> 404
    await expect(
      feedService.getPostDetail(
        { organizationId: orgB, customerProfileId: customerAId, isStaff: false },
        post!.id,
      ),
    ).rejects.toThrow(CommunityAccessDeniedError)
  })

  // -------------------------------------------------------------
  // Test 33: Historical readability after post/tier archive
  // -------------------------------------------------------------
  it('Test 33: Staff retains historical readability after post and tier archive', async () => {
    const tier = await tierService.createTier({ organizationId: orgA }, { name: 'Archived Tier' })
    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_1' },
      { title: 'Historical Post', body: 'Body', audiences: [{ audienceType: 'ACCESS_TIER', accessTierId: tier.id }] },
    )
    await postService.publishPost({ organizationId: orgA }, post!.id, 1)
    await postService.archivePost({ organizationId: orgA, userId: 'admin_1' }, post!.id, 2)
    await tierService.archiveTier({ organizationId: orgA }, tier.id, 1)

    // Staff can still read archived post and tier history
    const postStaff = await postService.getPostById({ organizationId: orgA, isStaff: true }, post!.id)
    expect(postStaff.status).toBe('ARCHIVED')

    const tierStaff = await tierService.getTierById({ organizationId: orgA, isStaff: true }, tier.id)
    expect(tierStaff.status).toBe('ARCHIVED')
  })

  // -------------------------------------------------------------
  // Test 34: RLS runtime role (stuvin_app) can create and publish posts under withTenantContext
  // -------------------------------------------------------------
  it('Test 34: RLS runtime role (stuvin_app) can create and publish posts without 42501 policy violation', async () => {
    // Legitimate creation in Org A via CommunityPostService (which now uses withTenantContext)
    const post = await postService.createPostDraft(
      { organizationId: orgA, staffProfileId: 'staff_app_rls_1' },
      { title: 'RLS Safe Post', body: 'This post is created safely under RLS', audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }] },
    )
    expect(post).toBeDefined()
    expect(post?.organizationId).toBe(orgA)
    expect(post?.status).toBe('DRAFT')

    // Publishing post immediately
    const published = await postService.publishPost({ organizationId: orgA }, post!.id, 1)
    expect(published.status).toBe('PUBLISHED')

    // Listing posts for Org A finds this post
    const orgAPosts = await postService.listPosts({ organizationId: orgA })
    expect(orgAPosts.some((p) => p.id === post!.id)).toBe(true)

    // Listing posts for Org B does not find Org A's post
    const orgBPosts = await postService.listPosts({ organizationId: orgB })
    expect(orgBPosts.some((p) => p.id === post!.id)).toBe(false)
  })
})

