import { createHash, createHmac, randomUUID } from 'node:crypto'
import { test, expect } from '@playwright/test'
import { platformPrisma as db, prisma } from '@stuvin/db'
import { S3R2MediaStorageAdapter } from '../../../packages/media/src/storage-port'

const configured = (() => {
  try {
    const urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map((key) => new URL(process.env[key] ?? ''))
    const s3 = new URL(process.env.STUVIN_TEST_S3_ENDPOINT ?? '')
    return process.env.STUVIN_TEST_SERVER_ENV === 'production'
      && urls.every((url) => ['localhost', '127.0.0.1'].includes(url.hostname)
        && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname) && url.pathname === urls[0]!.pathname)
      && urls[1]!.username === 'stuvin_app' && urls[2]!.username === 'stuvin_platform_admin'
      && s3.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(s3.hostname)
      && /^stuvin-web-gate-[a-z0-9-]+$/.test(process.env.STUVIN_TEST_S3_BUCKET ?? '')
      && Boolean(process.env.STUVIN_TEST_S3_ACCESS_KEY && process.env.STUVIN_TEST_S3_SECRET_KEY
        && process.env.STUVIN_TEST_MEDIA_SIGNING_SECRET && process.env.BETTER_AUTH_SECRET)
  } catch { return false }
})()

test.skip(!configured, 'Requires the production media-s3 server profile, PostgreSQL clone and isolated real S3 bucket')

test.describe('Customer video portal over production HTTP and real S3', () => {
  const suffix = randomUUID().replaceAll('-', '')
  const org = `video-http-${suffix}`, foreignOrg = `video-foreign-${suffix}`
  const user = `video-user-${suffix}`, otherUser = `video-other-${suffix}`
  const base = `http://${org}.localhost:${process.env.STUVIN_TEST_SERVER_PORT || '4100'}`
  const foreignBase = `http://${foreignOrg}.localhost:${process.env.STUVIN_TEST_SERVER_PORT || '4100'}`
  const title = `STUVIN video ${suffix}`
  const storageKey = `${org}/lesson.webm`
  let storage: S3R2MediaStorageAdapter | undefined
  let assetId = '', collectionId = '', accessId = '', cookie = '', otherCookie = ''
  let videoBytes = Buffer.alloc(0)

  async function createSession(userId: string) {
    const token = randomUUID()
    await db.session.create({ data: { token, userId, activeOrganizationId: org, expiresAt: new Date(Date.now() + 3_600_000) } })
    return `better-auth.session_token=${token}.${encodeURIComponent(createHmac('sha256', process.env.BETTER_AUTH_SECRET!).update(token).digest('base64'))}`
  }

  test.beforeAll(async ({ browser }) => {
    storage = new S3R2MediaStorageAdapter({
      endpoint: process.env.STUVIN_TEST_S3_ENDPOINT!, bucketName: process.env.STUVIN_TEST_S3_BUCKET!,
      accessKeyId: process.env.STUVIN_TEST_S3_ACCESS_KEY!, secretAccessKey: process.env.STUVIN_TEST_S3_SECRET_KEY!,
      region: 'us-east-1', signingSecret: process.env.STUVIN_TEST_MEDIA_SIGNING_SECRET!,
    })
    const page = await browser.newPage()
    try {
      const encoded = await page.evaluate(async () => {
        const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 180
        const ctx = canvas.getContext('2d')!
        let frame = 0
        const draw = () => {
          ctx.fillStyle = '#254f45'; ctx.fillRect(0, 0, 320, 180)
          ctx.fillStyle = '#ffffff'; ctx.font = '30px sans-serif'; ctx.fillText('STUVIN', 98, 85)
          ctx.fillStyle = '#90cdb4'; ctx.fillRect(20 + (frame++ % 25) * 10, 130, 30, 8)
        }
        draw()
        const recorder = new MediaRecorder(canvas.captureStream(10), { mimeType: 'video/webm;codecs=vp8' })
        const chunks: Blob[] = []
        const finished = new Promise<string>((resolve) => { recorder.onstop = async () => {
          const bytes = new Uint8Array(await new Blob(chunks, { type: 'video/webm' }).arrayBuffer())
          resolve(btoa(String.fromCharCode(...bytes)))
        } })
        recorder.ondataavailable = (event) => chunks.push(event.data)
        recorder.start()
        const timer = setInterval(draw, 100)
        await new Promise((resolve) => setTimeout(resolve, 2500))
        clearInterval(timer); recorder.stop()
        return finished
      })
      videoBytes = Buffer.from(encoded, 'base64')
    } finally { await page.close() }
    const signed = await storage.generateSignedUploadUrl({ storageKey, mimeType: 'video/webm', maxSizeBytes: videoBytes.length })
    const uploaded = await fetch(signed.uploadUrl, { method: 'PUT', headers: { 'Content-Type': 'video/webm' }, body: new Uint8Array(videoBytes) })
    expect(uploaded.status).toBe(200)
    await db.organization.createMany({ data: [org, foreignOrg].map((id) => ({ id, slug: id, name: 'STUVIN Real S3 Test', onboardingCompleted: true })) })
    await db.featureFlag.createMany({ data: [org, foreignOrg].map((organizationId) => ({ organizationId, key: 'feature_media_library_enabled', enabled: true })) })
    await db.user.createMany({ data: [user, otherUser].map((id) => ({ id, email: `${id}@example.test`, name: 'Video Learner', emailVerified: true })) })
    for (const userId of [user, otherUser]) {
      const customer = await db.customerProfile.create({ data: { organizationId: org, userId, fullName: 'Video Learner', status: 'ACTIVE' } })
      const access = await db.customerPortalAccess.create({ data: { organizationId: org, userId, customerProfileId: customer.id, status: 'ACTIVE', accessRole: 'SELF' } })
      if (userId === user) accessId = access.id
    }
    cookie = await createSession(user); otherCookie = await createSession(otherUser)
    assetId = (await db.mediaAsset.create({ data: {
      organizationId: org, title, mediaType: 'VIDEO', mimeType: 'video/webm', status: 'READY',
      storageKey, checksumSha256: createHash('sha256').update(videoBytes).digest('hex'), fileSizeBytes: BigInt(videoBytes.length),
      uploadedByStaffProfileId: user, durationSeconds: 3,
    } })).id
    collectionId = (await db.mediaCollection.create({ data: { organizationId: org, title: 'STUVIN S3 lessons', slug: org, status: 'PUBLISHED' } })).id
    await db.mediaCollectionItem.create({ data: { organizationId: org, collectionId, assetId, sortOrder: 0 } })
  })

  test.afterAll(async () => {
    const where = { organizationId: { in: [org, foreignOrg] } }
    await db.customerLessonProgress.deleteMany({ where })
    await db.mediaCollectionItem.deleteMany({ where }); await db.mediaCollection.deleteMany({ where }); await db.mediaAsset.deleteMany({ where })
    await db.customerPortalAccess.deleteMany({ where }); await db.customerProfile.deleteMany({ where })
    await db.session.deleteMany({ where: { userId: { in: [user, otherUser] } } })
    await db.user.deleteMany({ where: { id: { in: [user, otherUser] } } }); await db.featureFlag.deleteMany({ where })
    await db.organization.deleteMany({ where: { id: { in: [org, foreignOrg] } } })
    await storage?.deleteObject(storageKey)
  })

  test('uses app-role RLS, real sessions and the actual S3 object', async ({ request }) => {
    expect((await prisma.$queryRaw<{ role: string }[]>`SELECT current_user AS role`)[0]?.role).toBe('stuvin_app')
    expect(await prisma.mediaAsset.count({ where: { organizationId: org } })).toBe(0)
    expect((await request.get(`${base}/api/portal/media/collections`)).status()).toBe(401)
    const listed = await request.get(`${base}/api/portal/media/collections`, { headers: { cookie } })
    expect(listed.status()).toBe(200)
    expect((await listed.json()).data[0].items[0].asset.id).toBe(assetId)
    const signed = await request.get(`${base}/api/portal/media/assets/${assetId}/playback`, { headers: { cookie } })
    expect(signed.status()).toBe(200)
    const result = await request.get(`${base}${(await signed.json()).data.playbackUrl}`, { headers: { cookie } })
    expect(result.status()).toBe(200)
    expect(result.headers()['content-type']).toBe('video/webm')
    expect(createHash('sha256').update(await result.body()).digest('hex')).toBe(createHash('sha256').update(videoBytes).digest('hex'))
  })

  test('renders the saved lesson and advances real video playback in Chromium', async ({ page, context }, testInfo) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await context.addCookies([{ name: 'better-auth.session_token', value: cookie.split('=').slice(1).join('='), url: base }])
    await page.goto(`${base}/customer/videos`)
    await page.getByRole('button', { name: new RegExp(title) }).click()
    const video = page.locator('video')
    await expect(video).toBeVisible()
    await expect.poll(() => video.evaluate((element) => (element as HTMLVideoElement).readyState)).toBe(4)
    await video.evaluate((element) => { const media = element as HTMLVideoElement; media.currentTime = 0; return media.play() })
    await expect.poll(() => video.evaluate((element) => (element as HTMLVideoElement).currentTime)).toBeGreaterThan(1)
    expect(await video.evaluate((element) => ({ width: (element as HTMLVideoElement).videoWidth, error: (element as HTMLVideoElement).error?.code ?? null }))).toEqual({ width: 320, error: null })
    await page.screenshot({ path: testInfo.outputPath('portal-media-real-s3.png') })
    expect(errors).toEqual([])
  })

  test('rejects anonymous viewers, another customer, forged tokens and foreign tenants', async ({ request }) => {
    const signed = await request.get(`${base}/api/portal/media/assets/${assetId}/playback`, { headers: { cookie } })
    const playbackUrl = (await signed.json()).data.playbackUrl as string
    expect((await request.get(`${base}${playbackUrl}`)).status()).toBe(404)
    expect((await request.get(`${base}${playbackUrl}`, { headers: { cookie: otherCookie } })).status()).toBe(404)
    expect((await request.get(`${base}${playbackUrl}x`, { headers: { cookie } })).status()).toBe(404)
    expect((await request.get(`${foreignBase}/api/portal/media/assets/${assetId}/playback`, { headers: { cookie } })).status()).toBe(403)
    expect((await request.get(`${foreignBase}${playbackUrl}`, { headers: { cookie } })).status()).toBe(404)
  })

  test('invalidates existing tokens after revocation, feature disable and asset version changes', async ({ request }) => {
    const signed = await request.get(`${base}/api/portal/media/assets/${assetId}/playback`, { headers: { cookie } })
    const playbackUrl = (await signed.json()).data.playbackUrl as string
    await db.customerPortalAccess.update({ where: { id: accessId }, data: { status: 'REVOKED' } })
    try {
      expect((await request.get(`${base}${playbackUrl}`, { headers: { cookie } })).status()).toBe(404)
      expect((await request.get(`${base}/api/portal/media/collections`, { headers: { cookie } })).status()).toBe(403)
    } finally { await db.customerPortalAccess.update({ where: { id: accessId }, data: { status: 'ACTIVE' } }) }
    await db.featureFlag.updateMany({ where: { organizationId: org }, data: { enabled: false } })
    try {
      expect((await request.get(`${base}${playbackUrl}`, { headers: { cookie } })).status()).toBe(404)
      const denied = await request.get(`${base}/api/portal/media/collections`, { headers: { cookie } })
      expect(denied.status()).toBe(403)
      expect((await denied.json()).code).toBe('FEATURE_DISABLED')
    } finally { await db.featureFlag.updateMany({ where: { organizationId: org }, data: { enabled: true } }) }
    await db.mediaAsset.update({ where: { id: assetId }, data: { version: { increment: 1 } } })
    expect((await request.get(`${base}${playbackUrl}`, { headers: { cookie } })).status()).toBe(404)
  })
})
