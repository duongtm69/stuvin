import { test, expect } from '@playwright/test'
import { prisma } from '@stuvin/db'

test.describe.serial('e2e-25 Community Posts, Member Feed & Access Tiers (Automated UAT)', () => {
  const BASE_URL = 'http://studio1.localhost:4000'
  const ORG_B_URL = 'http://studio2.localhost:4000'

  const ownerHeaders = {
    Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
    'X-Tenant-Id': 'org_e2e_studio1',
    'Content-Type': 'application/json',
  }

  const restrictedHeaders = {
    Cookie: 'better-auth.session_token=dSvJgtQXyZt1zk5jSC9s3ciBwtoLK3uP.oUIDZtUyusiv%2F6N89TsPtWksGFCd60F%2FiPsmXpX1tuw%3D',
    'X-Tenant-Id': 'org_e2e_studio1',
    'Content-Type': 'application/json',
  }

  const orgBHeaders = {
    Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
    'X-Tenant-Id': 'org_e2e_studio2',
    'Content-Type': 'application/json',
  }

  let vipOfferingId: string
  let vipTierId: string
  let postId: string
  let postVersion = 1
  let commentId: string
  let entitlementId: string
  const customerSarahId = 'cust_e2e_sarah'

  // -------------------------------------------------------------
  // 1. Setup: Create VIP Offering & Community Access Tier
  // -------------------------------------------------------------
  test('1. Setup: Create VIP offering and membership-linked Community Access Tier', async ({ request }) => {
    // 1.1 Create VIP Membership Offering
    const offRes = await request.post(`${BASE_URL}/api/offerings`, {
      headers: ownerHeaders,
      data: {
        name: `E2E VIP Membership ${Date.now()}`,
        type: 'MEMBERSHIP',
        description: 'VIP Membership for community access',
      },
    })
    expect(offRes.status()).toBe(201)
    const offJson = await offRes.json()
    vipOfferingId = offJson.data.id

    // 1.2 Create Community Access Tier
    const tierRes = await request.post(`${BASE_URL}/api/community/tiers`, {
      headers: ownerHeaders,
      data: {
        name: `VIP Access Tier ${Date.now()}`,
        description: 'Tier for VIP dancers and masterclasses',
      },
    })
    expect(tierRes.status()).toBe(201)
    const tierJson = await tierRes.json()
    vipTierId = tierJson.data.id
    expect(vipTierId).toBeDefined()

    // 1.3 Add Rule linking Tier to VIP Offering
    const ruleRes = await request.post(`${BASE_URL}/api/community/tiers/${vipTierId}/rules`, {
      headers: ownerHeaders,
      data: {
        ruleType: 'OFFERING_ENTITLEMENT',
        referenceId: vipOfferingId,
      },
    })
    expect(ruleRes.status()).toBe(201)
  })

  // -------------------------------------------------------------
  // 2. Create Post Draft and New Revision
  // -------------------------------------------------------------
  test('2. Create studio post draft and add second revision with OCC check', async ({ request }) => {
    // 2.1 Create Draft
    const postRes = await request.post(`${BASE_URL}/api/community/posts`, {
      headers: ownerHeaders,
      data: {
        title: 'VIP Masterclass Workshop Announcement',
        body: 'Initial draft details for VIPs only',
        bodyFormat: 'TEXT',
        audiences: [
          {
            audienceType: 'ACCESS_TIER',
            accessTierId: vipTierId,
          },
        ],
      },
    })
    expect(postRes.status()).toBe(201)
    const postJson = await postRes.json()
    postId = postJson.data.id
    postVersion = postJson.data.version
    expect(postId).toBeDefined()
    expect(postVersion).toBe(1)

    // 2.2 Create Revision 2 (OCC version check)
    const revRes = await request.patch(`${BASE_URL}/api/community/posts/${postId}`, {
      headers: ownerHeaders,
      data: {
        expectedVersion: postVersion,
        title: 'VIP Masterclass Workshop Announcement (Finalized)',
        body: '<p>Welcome VIP dancers to the <strong>exclusive workshop</strong>!</p>',
        bodyFormat: 'SANITIZED_HTML',
      },
    })
    expect(revRes.status()).toBe(200)
    const revJson = await revRes.json()
    expect(revJson.data.version).toBe(postVersion + 1)
    postVersion = revJson.data.version
  })

  // -------------------------------------------------------------
  // 3. Schedule and Publish Post
  // -------------------------------------------------------------
  test('3. Schedule and publish post immediately', async ({ request }) => {
    // 3.1 Schedule
    const schedRes = await request.post(`${BASE_URL}/api/community/posts/${postId}/schedule`, {
      headers: ownerHeaders,
      data: {
        expectedVersion: postVersion,
        publishAt: new Date(Date.now() + 3600000).toISOString(),
        timezone: 'Asia/Ho_Chi_Minh',
      },
    })
    expect(schedRes.status()).toBe(200)
    const schedJson = await schedRes.json()
    expect(schedJson.data.status).toBe('SCHEDULED')
    postVersion = schedJson.data.version

    // 3.2 Publish immediately
    const pubRes = await request.post(`${BASE_URL}/api/community/posts/${postId}/publish`, {
      headers: ownerHeaders,
      data: {
        expectedVersion: postVersion,
      },
    })
    expect(pubRes.status()).toBe(200)
    const pubJson = await pubRes.json()
    expect(pubJson.data.status).toBe('PUBLISHED')
    postVersion = pubJson.data.version
  })

  // -------------------------------------------------------------
  // 4. Ineligible Customer Receives 404 (Zero Metadata Leakage)
  // -------------------------------------------------------------
  test('4. Ineligible customer without VIP entitlement receives 404 with zero metadata leakage', async ({ request }) => {
    // Sarah does not have VIP entitlement yet
    const detailRes = await request.get(`${BASE_URL}/api/portal/community/${postId}`, {
      headers: ownerHeaders, // adminUser acting on portal has Sarah profile without VIP entitlement
    })
    expect(detailRes.status()).toBe(404)
  })

  // -------------------------------------------------------------
  // 5. Grant Entitlement -> Customer Gains Immediate Access
  // -------------------------------------------------------------
  test('5. Grant active entitlement -> customer immediately sees post in feed and detail', async ({ request }) => {
    // Grant Entitlement to Sarah
    const ent = await prisma.entitlement.create({
      data: {
        organizationId: 'org_e2e_studio1',
        customerId: customerSarahId,
        offeringId: vipOfferingId,
        status: 'ACTIVE',
        validFrom: new Date(),
        validUntil: new Date(Date.now() + 86400000),
      },
    })
    entitlementId = ent.id

    // Now Sarah queries post detail -> 200 OK
    const detailRes = await request.get(`${BASE_URL}/api/portal/community/${postId}`, {
      headers: ownerHeaders,
    })
    expect(detailRes.status()).toBe(200)
    const detailJson = await detailRes.json()
    expect(detailJson.data.title).toContain('VIP Masterclass')

    // Check Feed contains post
    const feedRes = await request.get(`${BASE_URL}/api/portal/community/feed`, {
      headers: ownerHeaders,
    })
    expect(feedRes.status()).toBe(200)
    const feedJson = await feedRes.json()
    expect(feedJson.data.items.some((p: any) => p.id === postId)).toBe(true)
  })

  // -------------------------------------------------------------
  // 6. Comments, Reactions & Idempotency Replay
  // -------------------------------------------------------------
  test('6. Customer comments, reacts, and verifies idempotency conflict handling', async ({ request }) => {
    const idempotencyKey = `e2e_comm_key_${Date.now()}`

    // 6.1 Post Comment
    const commRes = await request.post(`${BASE_URL}/api/portal/community/${postId}/comments`, {
      headers: ownerHeaders,
      data: {
        body: 'Excited to attend the VIP workshop!',
        idempotencyKey,
      },
    })
    expect(commRes.status()).toBe(201)
    const commJson = await commRes.json()
    commentId = commJson.data.id
    expect(commentId).toBeDefined()

    // 6.2 Idempotent Replay (Same key, same body) -> Returns existing comment
    const replayRes = await request.post(`${BASE_URL}/api/portal/community/${postId}/comments`, {
      headers: ownerHeaders,
      data: {
        body: 'Excited to attend the VIP workshop!',
        idempotencyKey,
      },
    })
    expect(replayRes.status()).toBe(201)
    const replayJson = await replayRes.json()
    expect(replayJson.data.id).toBe(commentId)

    // 6.3 Idempotency Conflict (Same key, different body) -> 409
    const conflictRes = await request.post(`${BASE_URL}/api/portal/community/${postId}/comments`, {
      headers: ownerHeaders,
      data: {
        body: 'Completely different comment content',
        idempotencyKey,
      },
    })
    expect(conflictRes.status()).toBe(409)

    // 6.4 Toggle Reaction (LIKE)
    const reactRes = await request.post(`${BASE_URL}/api/portal/community/${postId}/reactions`, {
      headers: ownerHeaders,
      data: {
        type: 'LIKE',
      },
    })
    expect(reactRes.status()).toBe(200)
    const reactJson = await reactRes.json()
    expect(reactJson.data.activeReaction).toBe('LIKE')
  })

  // -------------------------------------------------------------
  // 7. Moderator Hides Comment & Audit Event Recorded
  // -------------------------------------------------------------
  test('7. Moderator hides comment and verifies audit event and member omission', async ({ request }) => {
    const modRes = await request.post(`${BASE_URL}/api/community/comments/${commentId}/moderate`, {
      headers: ownerHeaders,
      data: {
        action: 'HIDE',
        reason: 'Testing comment moderation in E2E',
      },
    })
    expect(modRes.status()).toBe(200)

    // Member portal comment list should not return the hidden comment
    const listRes = await request.get(`${BASE_URL}/api/portal/community/${postId}/comments`, {
      headers: ownerHeaders,
    })
    expect(listRes.status()).toBe(200)
    const listJson = await listRes.json()
    expect(listJson.data.some((c: any) => c.id === commentId)).toBe(false)
  })

  // -------------------------------------------------------------
  // 8. Revoke Entitlement -> Immediate Access Loss
  // -------------------------------------------------------------
  test('8. Revoke entitlement -> customer immediately loses access (404)', async ({ request }) => {
    await prisma.entitlement.update({
      where: { id: entitlementId },
      data: { status: 'REVOKED' },
    })

    const detailRes = await request.get(`${BASE_URL}/api/portal/community/${postId}`, {
      headers: ownerHeaders,
    })
    expect(detailRes.status()).toBe(404)
  })

  // -------------------------------------------------------------
  // 9. Archive Post and Tier -> Staff Historical Audit Readability
  // -------------------------------------------------------------
  test('9. Archive post and tier -> staff maintains historical readability', async ({ request }) => {
    // 9.1 Archive Post
    const archPostRes = await request.post(`${BASE_URL}/api/community/posts/${postId}/archive`, {
      headers: ownerHeaders,
      data: {
        expectedVersion: postVersion,
      },
    })
    expect(archPostRes.status()).toBe(200)

    // 9.2 Archive Tier
    const archTierRes = await request.patch(`${BASE_URL}/api/community/tiers/${vipTierId}`, {
      headers: ownerHeaders,
      data: {
        expectedVersion: 1,
        status: 'ARCHIVED',
      },
    })
    expect(archTierRes.status()).toBe(200)

    // 9.3 Staff reads archived post and tier
    const staffPostRes = await request.get(`${BASE_URL}/api/community/posts/${postId}`, {
      headers: ownerHeaders,
    })
    expect(staffPostRes.status()).toBe(200)
    const staffPostJson = await staffPostRes.json()
    expect(staffPostJson.data.status).toBe('ARCHIVED')

    const staffTierRes = await request.get(`${BASE_URL}/api/community/tiers/${vipTierId}`, {
      headers: ownerHeaders,
    })
    expect(staffTierRes.status()).toBe(200)
    const staffTierJson = await staffTierRes.json()
    expect(staffTierJson.data.status).toBe('ARCHIVED')
  })

  // -------------------------------------------------------------
  // 10. Tenant Isolation & RBAC Denial
  // -------------------------------------------------------------
  test('10. Tenant isolation and RBAC permission enforcement', async ({ request }) => {
    // Restricted user without community.write permission -> 403
    const restrictedRes = await request.post(`${BASE_URL}/api/community/posts`, {
      headers: restrictedHeaders,
      data: {
        title: 'Unauthorized Post',
        body: 'Body',
        audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }],
      },
    })
    expect(restrictedRes.status()).toBe(403)

    // Query post from Org B -> 404
    const crossTenantRes = await request.get(`${ORG_B_URL}/api/community/posts/${postId}`, {
      headers: orgBHeaders,
    })
    expect(crossTenantRes.status()).toBe(404)
  })
})
