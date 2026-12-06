import { test, expect } from '@playwright/test'
import crypto from 'node:crypto'
import { prisma } from '@stuvin/db'

test.describe.serial('e2e-26 Media Library & On-Demand Video Foundation (Automated UAT)', () => {
  const BASE_URL = 'http://studio1.localhost:4000'
  const ORG_B_URL = 'http://studio2.localhost:4000'

  const ownerHeaders = {
    Cookie:
      'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
    'X-Tenant-Id': 'org_e2e_studio1',
    'Content-Type': 'application/json',
  }

  const orgBHeaders = {
    Cookie:
      'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
    'X-Tenant-Id': 'org_e2e_studio2',
    'Content-Type': 'application/json',
  }

  let vipTierId: string
  let assetId: string
  let uploadUrl: string
  let collectionId: string
  let postId: string
  const dummyVideoBuffer = Buffer.concat([
    Buffer.from([0x00, 0x00, 0x00, 0x18]),
    Buffer.from('ftypmp42', 'ascii'),
    Buffer.from([0x00, 0x00, 0x00, 0x00]),
    Buffer.from('isommp42', 'ascii'),
    Buffer.from('TEST_VIDEO_STREAM_PHASE_4_1_STUVIN_DEMO'),
  ])
  const checksumSha256 = crypto.createHash('sha256').update(dummyVideoBuffer).digest('hex')
  const fileSize = dummyVideoBuffer.length

  // -------------------------------------------------------------
  // 1. Setup: Create VIP Community Access Tier & Initiate Upload
  // -------------------------------------------------------------
  test('1. Setup: Create VIP tier and initiate media upload session', async ({ request }) => {
    // 1.1 Create VIP Access Tier
    const tierRes = await request.post(`${BASE_URL}/api/community/tiers`, {
      headers: ownerHeaders,
      data: {
        name: 'Masterclass On-Demand Tier',
        description: 'Tier granting access to on-demand masterclasses',
      },
    })
    expect(tierRes.status()).toBe(201)
    const tierJson = await tierRes.json()
    vipTierId = tierJson.data.id

    // 1.2 Initiate Upload Session with Idempotency Key
    const idempKey = `upload_sess_${Date.now()}`
    const initRes = await request.post(`${BASE_URL}/api/media/upload-session`, {
      headers: ownerHeaders,
      data: {
        title: 'Ashtanga Yoga Masterclass Episode 1',
        description: 'Comprehensive 90-minute primary series tutorial',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: fileSize,
        checksumSha256,
        accessTierId: vipTierId,
        idempotencyKey: idempKey,
      },
    })
    expect(initRes.status()).toBe(201)
    const initJson = await initRes.json()
    assetId = initJson.data.asset.id
    uploadUrl = initJson.data.session.uploadUrl

    expect(initJson.data.asset.status).toBe('UPLOADING')
    expect(initJson.data.session.status).toBe('PENDING')

    // 1.3 Idempotent replay with same payload returns identical asset
    const replayRes = await request.post(`${BASE_URL}/api/media/upload-session`, {
      headers: ownerHeaders,
      data: {
        title: 'Ashtanga Yoga Masterclass Episode 1',
        description: 'Comprehensive 90-minute primary series tutorial',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: fileSize,
        checksumSha256,
        accessTierId: vipTierId,
        idempotencyKey: idempKey,
      },
    })
    expect(replayRes.status()).toBe(201)
    const replayJson = await replayRes.json()
    expect(replayJson.data.asset.id).toBe(assetId)

    // 1.4 Idempotency conflict with different payload returns 409
    const conflictRes = await request.post(`${BASE_URL}/api/media/upload-session`, {
      headers: ownerHeaders,
      data: {
        title: 'Conflicting Title Payload',
        mediaType: 'VIDEO',
        mimeType: 'video/mp4',
        fileSizeBytes: fileSize,
        checksumSha256,
        accessTierId: vipTierId,
        idempotencyKey: idempKey,
      },
    })
    expect(conflictRes.status()).toBe(409)
  })

  // -------------------------------------------------------------
  // 2. Perform Direct Upload & Server-Observed Finalization
  // -------------------------------------------------------------
  test('2. Upload binary stream and finalize with server-observed verification', async ({ request }) => {
    // 2.1 Direct PUT upload to storage endpoint
    const uploadRes = await request.put(`${BASE_URL}${uploadUrl}`, {
      data: dummyVideoBuffer,
      headers: {
        'Content-Type': 'video/mp4',
      },
    })
    expect(uploadRes.status()).toBe(200)

    // 2.2 Finalize Upload -> verifies checksum & moves to READY
    const finalizeRes = await request.post(`${BASE_URL}/api/media/assets/${assetId}/finalize`, {
      headers: ownerHeaders,
      data: {
        expectedVersion: 1,
        durationSeconds: 5400,
      },
    })
    expect(finalizeRes.status()).toBe(200)
    const finalizeJson = await finalizeRes.json()
    expect(finalizeJson.data.status).toBe('READY')
    expect(finalizeJson.data.durationSeconds).toBe(5400)
    expect(finalizeJson.data.version).toBe(2)
  })

  // -------------------------------------------------------------
  // 3. Collections Curation & Ordering
  // -------------------------------------------------------------
  test('3. Create on-demand collection, order items, and publish', async ({ request }) => {
    // 3.1 Create collection with VIP tier audience
    const colRes = await request.post(`${BASE_URL}/api/media/collections`, {
      headers: ownerHeaders,
      data: {
        title: 'Master Ashtanga Yoga Series',
        slug: `ashtanga-series-${Date.now()}`,
        description: 'Structured on-demand collection',
        audiences: [
          { audienceType: 'ACCESS_TIER', accessTierId: vipTierId },
        ],
      },
    })
    expect(colRes.status()).toBe(201)
    const colJson = await colRes.json()
    collectionId = colJson.data.id

    // 3.2 Add ordered item to collection
    const itemsRes = await request.put(`${BASE_URL}/api/media/collections/${collectionId}/items`, {
      headers: ownerHeaders,
      data: {
        items: [{ assetId, sortOrder: 0 }],
        expectedVersion: 1,
      },
    })
    expect(itemsRes.status()).toBe(200)
    const itemsJson = await itemsRes.json()
    expect(itemsJson.data.items.length).toBe(1)
    expect(itemsJson.data.items[0].assetId).toBe(assetId)

    // 3.3 Publish collection
    const pubRes = await request.post(`${BASE_URL}/api/media/collections/${collectionId}/publish`, {
      headers: ownerHeaders,
      data: { expectedVersion: 2 },
    })
    expect(pubRes.status()).toBe(200)
    const pubJson = await pubRes.json()
    expect(pubJson.data.status).toBe('PUBLISHED')
  })

  // -------------------------------------------------------------
  // 4. Attach READY Media to Community Post
  // -------------------------------------------------------------
  test('4. Attach READY media to Community Post and reject cross-tenant assets', async ({ request }) => {
    // 4.1 Create Post
    const postRes = await request.post(`${BASE_URL}/api/community/posts`, {
      headers: ownerHeaders,
      data: {
        title: 'New Video Tutorial Released!',
        body: 'Check out our newly uploaded Ashtanga primary series tutorial below.',
        bodyFormat: 'TEXT',
        audiences: [{ audienceType: 'ALL_ACTIVE_CUSTOMERS' }],
      },
    })
    expect(postRes.status()).toBe(201)
    const postJson = await postRes.json()
    postId = postJson.data.id

    // 4.2 Attach READY media
    const attachRes = await request.post(`${BASE_URL}/api/media/posts/${postId}/attachments`, {
      headers: ownerHeaders,
      data: { assetIds: [assetId] },
    })
    expect(attachRes.status()).toBe(200)
    const attachJson = await attachRes.json()
    expect(attachJson.data.attachments.length).toBe(1)
    expect(attachJson.data.attachments[0].assetId).toBe(assetId)

    // 4.3 Cross-tenant attachment attempt is rejected with 404
    const crossRes = await request.post(`${ORG_B_URL}/api/media/posts/${postId}/attachments`, {
      headers: orgBHeaders,
      data: { assetIds: [assetId] },
    })
    expect(crossRes.status()).toBe(404)
  })

  // -------------------------------------------------------------
  // 5. Customer Portal Dynamic Access Tier Evaluation
  // -------------------------------------------------------------
  test('5. Dynamic Access Tier Evaluation: Ineligible customer receives 404, grant restores access', async ({ request }) => {
    // 5.1 Ineligible Customer (Sarah acting on portal without VIP grant) -> 404 (zero metadata leakage)
    const ineligColRes = await request.get(`${BASE_URL}/api/portal/media/collections/${collectionId}`, {
      headers: ownerHeaders,
    })
    expect(ineligColRes.status()).toBe(404)

    const ineligPlayRes = await request.get(`${BASE_URL}/api/portal/media/assets/${assetId}/playback`, {
      headers: ownerHeaders,
    })
    expect(ineligPlayRes.status()).toBe(404)

    // 5.2 Grant Sarah the VIP Access Tier
    const customerSarahId = 'cust_e2e_sarah'
    await prisma.communityAccessGrant.create({
      data: {
        organizationId: 'org_e2e_studio1',
        customerProfileId: customerSarahId,
        tierId: vipTierId,
        source: 'MANUAL',
        status: 'ACTIVE',
        grantedBy: 'usr_e2e_admin',
      },
    })

    // 5.3 Customer is now immediately eligible -> 200 OK
    const colRes = await request.get(`${BASE_URL}/api/portal/media/collections/${collectionId}`, {
      headers: ownerHeaders,
    })
    expect(colRes.status()).toBe(200)
    const colJson = await colRes.json()
    expect(colJson.data.title).toContain('Master Ashtanga')
    expect(colJson.data.items.length).toBe(1)

    // 5.4 Playback Stream Token Generation
    const playRes = await request.get(`${BASE_URL}/api/portal/media/assets/${assetId}/playback`, {
      headers: ownerHeaders,
    })
    expect(playRes.status()).toBe(200)
    const playJson = await playRes.json()
    expect(playJson.data.playbackUrl).toContain('/api/portal/media/stream/')
    expect(playJson.data.token).toBeDefined()
    expect(playJson.data.asset.title).toBe('Ashtanga Yoga Masterclass Episode 1')

    // 5.5 Authenticated Streaming Endpoint Verification
    const streamRes = await request.get(`${BASE_URL}${playJson.data.playbackUrl}`, {
      headers: ownerHeaders,
    })
    expect(streamRes.status()).toBe(200)
    expect(streamRes.headers()['content-type']).toBe('video/mp4')
  })

  // -------------------------------------------------------------
  // 6. Security & Quarantine Isolation
  // -------------------------------------------------------------
  test('6. Quarantine media asset -> immediately revokes playback access', async ({ request }) => {
    // 6.1 Staff quarantines asset
    const quarantineRes = await request.post(`${BASE_URL}/api/media/assets/${assetId}/quarantine`, {
      headers: ownerHeaders,
      data: {
        reason: 'DMCA review in progress',
        expectedVersion: 2,
      },
    })
    expect(quarantineRes.status()).toBe(200)
    const quarantineJson = await quarantineRes.json()
    expect(quarantineJson.data.status).toBe('QUARANTINED')

    // 6.2 Customer playback attempt now immediately fails with 404
    const playRes = await request.get(`${BASE_URL}/api/portal/media/assets/${assetId}/playback`, {
      headers: ownerHeaders,
    })
    expect(playRes.status()).toBe(404)
  })

  // -------------------------------------------------------------
  // 7. Staff & Portal UI Verification
  // -------------------------------------------------------------
  test('7. Staff Media Library & Collections UI and Portal On-Demand Navigation', async ({ page }) => {
    await page.setExtraHTTPHeaders({
      Cookie:
        'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
      'X-Tenant-Id': 'org_e2e_studio1',
    })

    // Staff Media Library page
    await page.goto(`${BASE_URL}/media/library`)
    await expect(page.locator('[data-testid="media-library-page"]')).toBeVisible()
    await expect(page.locator(`[data-testid="media-card-${assetId}"]`)).toBeVisible()

    // Staff Media Collections page
    await page.goto(`${BASE_URL}/media/collections`)
    await expect(page.locator('[data-testid="media-collections-page"]')).toBeVisible()
    await expect(page.locator(`[data-testid="collection-card-${collectionId}"]`)).toBeVisible()

    // Portal On-Demand page
    await page.goto(`${BASE_URL}/portal/on-demand`)
    await expect(page.locator('[data-testid="portal-on-demand-page"]')).toBeVisible()
  })
})
