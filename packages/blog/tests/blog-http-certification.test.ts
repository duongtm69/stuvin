import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '@stuvin/db'
import { createBlogPost, deleteBlogPost } from '../src/blog.service'

const WEB_URL = 'http://localhost:4000'
const ADMIN_URL = 'http://localhost:4001'
const liveHttpIt = process.env.RUN_LIVE_BLOG_CERTIFICATION === 'true' ? it : it.skip

describe('STUVIN Blog CMS End-to-End Real HTTP Certification', () => {
  let adminCookie: string
  let testCategoryId: string
  let testTagId: string
  let testUserId: string
  let adminSessionId: string

  beforeAll(async () => {
    // 1. Ensure SuperAdmin user exists
    let adminUser = await prisma.user.findFirst({
      where: { isSuperAdmin: true, disabledAt: null },
    })

    if (!adminUser) {
      adminUser = await prisma.user.create({
        data: {
          name: 'Certifier SuperAdmin',
          email: `certifier-superadmin-${Date.now()}@stuvin.internal`,
          isSuperAdmin: true,
        },
      })
    }
    testUserId = adminUser.id

    // 2. Create an active AdminSession
    const session = await prisma.adminSession.create({
      data: {
        userId: testUserId,
        twoFactorVerified: true,
        pendingTwoFactor: false,
        expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000),
      },
    })
    adminSessionId = session.id
    adminCookie = `admin_session=${session.id}`

    // 3. Ensure Category & Tag exist
    let cat = await prisma.blogCategory.findFirst({ where: { deletedAt: null } })
    if (!cat) {
      cat = await prisma.blogCategory.create({
        data: {
          name: 'Kinh Doanh Studio',
          slug: 'kinh-doanh-studio',
          description: 'Chiến lược vận hành và phát triển studio fitness',
        },
      })
    }
    testCategoryId = cat.id

    let tag = await prisma.blogTag.findFirst()
    if (!tag) {
      tag = await prisma.blogTag.create({
        data: {
          name: 'Chiến Lược',
          slug: 'chien-luoc',
        },
      })
    }
    testTagId = tag.id
  })

  afterAll(async () => {
    // Clean up admin session
    if (adminSessionId) {
      await prisma.adminSession.deleteMany({ where: { id: adminSessionId } })
    }
  })

  // ------------------------------------------------------------
  // SECTION 4: REAL ADMIN -> PUBLIC E2E WORKFLOW
  // ------------------------------------------------------------
  liveHttpIt('executes full lifecycle: Admin Draft -> Autosave -> Preview -> Publish -> Public Website View', async () => {
    const uniqueSuffix = Date.now()
    const title = `E2E Live Article ${uniqueSuffix}`
    const slug = `e2e-live-article-${uniqueSuffix}`

    // 1. Admin creates draft post via HTTP
    const createRes = await fetch(`${ADMIN_URL}/api/admin/blog/posts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
      },
      body: JSON.stringify({
        title,
        slug,
        primaryCategoryId: testCategoryId,
        excerpt: 'Tóm tắt bài viết kiểm tra E2E',
        contentHtml: '<p>Nội dung bài viết phiên bản 1</p>',
      }),
    })
    expect(createRes.status).toBe(201)
    const createJson = await createRes.json()
    expect(createJson.success).toBe(true)
    const postId = createJson.post.id
    expect(postId).toBeTruthy()

    // 2. Admin autosaves/updates post via HTTP
    const updateRes = await fetch(`${ADMIN_URL}/api/admin/blog/posts/${postId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
      },
      body: JSON.stringify({
        title: `${title} Updated`,
        featuredImage: 'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b',
        featuredImageAlt: 'Ảnh bìa studio',
        seoDescription: 'Mô tả SEO tối ưu cho công cụ tìm kiếm',
        contentHtml: '<p>Nội dung bài viết phiên bản 2 đã được cập nhật</p>',
        tagIds: [testTagId],
      }),
    })
    expect(updateRes.status).toBe(200)

    // 3. Admin retrieves post and preview token
    const getPostRes = await fetch(`${ADMIN_URL}/api/admin/blog/posts/${postId}`, {
      headers: { Cookie: adminCookie },
    })
    expect(getPostRes.status).toBe(200)
    const getPostJson = await getPostRes.json()
    const previewToken = getPostJson.previewToken
    expect(previewToken).toBeTruthy()

    // 4. Preview post on public website (port 4000) using preview token
    const previewRes = await fetch(`${WEB_URL}/blog/preview/${previewToken}`)
    expect(previewRes.status).toBe(200)
    const previewHtml = await previewRes.text()
    expect(previewHtml).toContain('Xem Trước Bài Viết')
    expect(previewHtml).toContain(`${title} Updated`)

    // Verify draft is STILL NOT VISIBLE on normal public URL
    const publicBeforePublish = await fetch(`${WEB_URL}/blog/${slug}`)
    expect(publicBeforePublish.status).toBe(404)

    // 5. Admin publishes post via HTTP
    const publishRes = await fetch(`${ADMIN_URL}/api/admin/blog/posts/${postId}/publish`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
    })
    expect(publishRes.status).toBe(200)
    const publishJson = await publishRes.json()
    expect(publishJson.success).toBe(true)
    expect(publishJson.post.status).toBe('PUBLISHED')

    // 6. Public page is now accessible on port 4000
    const publicAfterPublish = await fetch(`${WEB_URL}/blog/${slug}`)
    expect(publicAfterPublish.status).toBe(200)
    const publicHtml = await publicAfterPublish.text()
    expect(publicHtml).toContain(`${title} Updated`)
    expect(publicHtml).toContain('Nội dung bài viết phiên bản 2')

    // Cleanup
    await fetch(`${ADMIN_URL}/api/admin/blog/posts/${postId}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    })
  }, 45000)

  // ------------------------------------------------------------
  // SECTION 5: PUBLIC VISIBILITY SECURITY (Strict Isolation)
  // ------------------------------------------------------------
  liveHttpIt('enforces HTTP 404 for Draft, Archived, Future Scheduled, and Deleted posts', async () => {
    const stamp = Date.now()

    // 1. Create a Draft
    const draftPost = await createBlogPost({
      title: `Draft Post ${stamp}`,
      slug: `draft-post-${stamp}`,
      status: 'DRAFT',
      primaryCategoryId: testCategoryId,
      contentHtml: '<p>Draft Content</p>',
    })
    const draftRes = await fetch(`${WEB_URL}/blog/${draftPost.slug}`)
    expect(draftRes.status).toBe(404)

    // 2. Create an Archived post
    const archivedPost = await createBlogPost({
      title: `Archived Post ${stamp}`,
      slug: `archived-post-${stamp}`,
      status: 'ARCHIVED',
      primaryCategoryId: testCategoryId,
      contentHtml: '<p>Archived Content</p>',
    })
    const archivedRes = await fetch(`${WEB_URL}/blog/${archivedPost.slug}`)
    expect(archivedRes.status).toBe(404)

    // 3. Create Future Scheduled post
    const futurePost = await createBlogPost({
      title: `Future Post ${stamp}`,
      slug: `future-post-${stamp}`,
      status: 'SCHEDULED',
      scheduledAt: new Date(Date.now() + 86400000), // tomorrow
      primaryCategoryId: testCategoryId,
      contentHtml: '<p>Future Content</p>',
    })
    const futureRes = await fetch(`${WEB_URL}/blog/${futurePost.slug}`)
    expect(futureRes.status).toBe(404)

    // 4. Create Soft-Deleted post
    const deletedPost = await createBlogPost({
      title: `Deleted Post ${stamp}`,
      slug: `deleted-post-${stamp}`,
      status: 'PUBLISHED',
      primaryCategoryId: testCategoryId,
      contentHtml: '<p>Deleted Content</p>',
    })
    await deleteBlogPost(deletedPost.id)
    const deletedRes = await fetch(`${WEB_URL}/blog/${deletedPost.slug}`)
    expect(deletedRes.status).toBe(404)

    // 5. Non-existent slug
    const nonExistentRes = await fetch(`${WEB_URL}/blog/definitely-non-existent-slug-xyz`)
    expect(nonExistentRes.status).toBe(404)

    // Cleanup
    await deleteBlogPost(draftPost.id)
    await deleteBlogPost(archivedPost.id)
    await deleteBlogPost(futurePost.id)
  }, 45000)

  // ------------------------------------------------------------
  // SECTION 6: SCHEDULED PUBLISHING HTTP WORKFLOW
  // ------------------------------------------------------------
  liveHttpIt('hides scheduled post before scheduledAt and reveals once time passes', async () => {
    const stamp = Date.now()
    const slug = `scheduled-http-${stamp}`

    // Create a complete post ready for schedule
    const post = await createBlogPost({
      title: `Scheduled Post ${stamp}`,
      slug,
      contentHtml: '<p>Nội dung bài viết lên lịch</p>',
      featuredImage: 'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b',
      featuredImageAlt: 'Cover',
      seoDescription: 'SEO description for scheduled test',
      status: 'DRAFT',
      primaryCategoryId: testCategoryId,
    })

    // Schedule via HTTP to future (1 hour from now)
    const futureDate = new Date(Date.now() + 3600000).toISOString()
    const scheduleRes = await fetch(`${ADMIN_URL}/api/admin/blog/posts/${post.id}/schedule`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
      },
      body: JSON.stringify({ scheduledAt: futureDate }),
    })
    expect(scheduleRes.status).toBe(200)

    // Public fetch should return 404
    const resBefore = await fetch(`${WEB_URL}/blog/${slug}`)
    expect(resBefore.status).toBe(404)

    // Simulate due date passage in database
    await prisma.blogPost.update({
      where: { id: post.id },
      data: { scheduledAt: new Date(Date.now() - 2000) },
    })

    // Public fetch should now return 200
    const resAfter = await fetch(`${WEB_URL}/blog/${slug}`)
    expect(resAfter.status).toBe(200)
    const afterHtml = await resAfter.text()
    expect(afterHtml).toContain(`Scheduled Post ${stamp}`)

    // Cleanup
    await deleteBlogPost(post.id)
  }, 45000)

  // ------------------------------------------------------------
  // SECTION 7: PREVIEW TOKEN SECURITY
  // ------------------------------------------------------------
  liveHttpIt('validates preview token authenticity and denies tampered / malformed tokens', async () => {
    const post = await createBlogPost({
      title: 'Preview Security Target',
      slug: `preview-target-${Date.now()}`,
      contentHtml: '<p>Secret Content Under Review</p>',
      primaryCategoryId: testCategoryId,
      status: 'DRAFT',
    })

    const getRes = await fetch(`${ADMIN_URL}/api/admin/blog/posts/${post.id}`, {
      headers: { Cookie: adminCookie },
    })
    const { previewToken } = await getRes.json()

    // 1. Valid token -> 200
    const validRes = await fetch(`${WEB_URL}/blog/preview/${previewToken}`)
    expect(validRes.status).toBe(200)

    // 2. Tampered token -> 404
    const tampered = previewToken.substring(0, previewToken.length - 4) + 'zzzz'
    const tamperedRes = await fetch(`${WEB_URL}/blog/preview/${tampered}`)
    expect(tamperedRes.status).toBe(404)

    // 3. Malformed token -> 404
    const malformedRes = await fetch(`${WEB_URL}/blog/preview/invalid:not:a:token`)
    expect(malformedRes.status).toBe(404)

    // Cleanup
    await deleteBlogPost(post.id)
  }, 45000)

  // ------------------------------------------------------------
  // SECTION 8: REVISION RESTORE HTTP WORKFLOW
  // ------------------------------------------------------------
  liveHttpIt('preserves history on edits and restores older revision via HTTP', async () => {
    const stamp = Date.now()
    const createRes = await fetch(`${ADMIN_URL}/api/admin/blog/posts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
      },
      body: JSON.stringify({
        title: `History Post V1 ${stamp}`,
        slug: `history-post-${stamp}`,
        primaryCategoryId: testCategoryId,
        contentHtml: '<p>Phiên bản khởi tạo v1</p>',
      }),
    })
    const createJson = await createRes.json()
    expect(createRes.status).toBe(201)
    const post = createJson.post

    // Edit 1 -> V2
    await fetch(`${ADMIN_URL}/api/admin/blog/posts/${post.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        title: `History Post V2 ${stamp}`,
        contentHtml: '<p>Phiên bản chỉnh sửa v2</p>',
      }),
    })

    // Edit 2 -> V3
    await fetch(`${ADMIN_URL}/api/admin/blog/posts/${post.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        title: `History Post V3 ${stamp}`,
        contentHtml: '<p>Phiên bản chỉnh sửa v3</p>',
      }),
    })

    // Fetch revisions via HTTP
    const revsRes = await fetch(`${ADMIN_URL}/api/admin/blog/posts/${post.id}/revisions`, {
      headers: { Cookie: adminCookie },
    })
    expect(revsRes.status).toBe(200)
    const { revisions } = await revsRes.json()
    expect(revisions.length).toBeGreaterThanOrEqual(2)

    // Identify oldest revision (V1)
    const v1Rev = revisions[revisions.length - 1]
    expect(v1Rev.title).toBe(`History Post V1 ${stamp}`)

    // Restore V1 via HTTP
    const restoreRes = await fetch(
      `${ADMIN_URL}/api/admin/blog/posts/${post.id}/revisions/${v1Rev.id}/restore`,
      {
        method: 'POST',
        headers: { Cookie: adminCookie },
      }
    )
    expect(restoreRes.status).toBe(200)
    const restoreJson = await restoreRes.json()
    expect(restoreJson.success).toBe(true)
    expect(restoreJson.post.title).toBe(`History Post V1 ${stamp}`)
    expect(restoreJson.post.contentHtml).toContain('Phiên bản khởi tạo v1')

    // Cleanup
    await deleteBlogPost(post.id)
  }, 45000)

  // ------------------------------------------------------------
  // SECTION 9: REAL HTTP AI / PUBLIC API E2E (RBAC & Idempotency)
  // ------------------------------------------------------------
  liveHttpIt('enforces API key authentication, granular scopes (403 on publish), and idempotency replay', async () => {
    // 1. Admin creates restricted API Key via HTTP (blog:read, blog:create, blog:update - NO blog:publish)
    const apiKeyRes = await fetch(`${ADMIN_URL}/api/admin/blog/api-keys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
      },
      body: JSON.stringify({
        name: 'Restricted AI Agent Key',
        scopes: ['blog:read', 'blog:create', 'blog:update'],
      }),
    })
    expect(apiKeyRes.status).toBe(201)
    const { apiKey } = await apiKeyRes.json()
    const token = apiKey.token
    const keyId = apiKey.id
    expect(token).toBeTruthy()

    const stamp = Date.now()
    const idemKey = `idem-key-${stamp}`

    // 2. AI agent creates a post via HTTP with Idempotency-Key
    const aiCreateRes = await fetch(`${WEB_URL}/api/v1/content/blog/posts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'Idempotency-Key': idemKey,
      },
      body: JSON.stringify({
        title: `AI Generated Article ${stamp}`,
        slug: `ai-generated-article-${stamp}`,
        primaryCategoryId: testCategoryId,
        contentHtml: '<p>Content written by AI</p>',
        featuredImage: 'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b',
        featuredImageAlt: 'AI Image',
        seoDescription: 'SEO description generated by AI',
      }),
    })
    expect(aiCreateRes.status).toBe(201)
    const aiCreateJson = await aiCreateRes.json()
    const aiPostId = aiCreateJson.post.id

    // 3. Replay with identical Idempotency-Key -> returns identical post without duplicate
    const replayRes = await fetch(`${WEB_URL}/api/v1/content/blog/posts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'Idempotency-Key': idemKey,
      },
      body: JSON.stringify({
        title: `Attempted Duplicate ${stamp}`,
        slug: `attempted-duplicate-${stamp}`,
        primaryCategoryId: testCategoryId,
      }),
    })
    expect(replayRes.status).toBe(201)
    const replayJson = await replayRes.json()
    expect(replayJson.post.id).toBe(aiPostId)
    expect(replayJson.post.title).toBe(`AI Generated Article ${stamp}`)

    // 4. Update post via HTTP API
    const aiUpdateRes = await fetch(`${WEB_URL}/api/v1/content/blog/posts/${aiPostId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        title: `AI Generated Article ${stamp} Enhanced`,
      }),
    })
    expect(aiUpdateRes.status).toBe(200)

    // 5. Attempt to PUBLISH using restricted token (missing blog:publish) -> MUST RETURN 403
    const forbiddenPublishRes = await fetch(
      `${WEB_URL}/api/v1/content/blog/posts/${aiPostId}/publish`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }
    )
    expect(forbiddenPublishRes.status).toBe(403)
    const forbiddenJson = await forbiddenPublishRes.json()
    expect(forbiddenJson.error).toContain('Không có quyền thực hiện')

    // 6. Revoke API Key via Admin HTTP
    const revokeRes = await fetch(`${ADMIN_URL}/api/admin/blog/api-keys/${keyId}`, {
      method: 'DELETE',
      headers: { Cookie: adminCookie },
    })
    expect(revokeRes.status).toBe(200)

    // 7. Verify revoked key returns 401
    const revokedCheckRes = await fetch(`${WEB_URL}/api/v1/content/blog/posts/${aiPostId}`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    expect(revokedCheckRes.status).toBe(401)

    // 8. Create full-access API Key with blog:publish
    const fullKeyRes = await fetch(`${ADMIN_URL}/api/admin/blog/api-keys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
      },
      body: JSON.stringify({
        name: 'Publisher AI Key',
        scopes: ['blog:publish', 'blog:read'],
      }),
    })
    const fullKeyJson = await fullKeyRes.json()
    const fullToken = fullKeyJson.apiKey.token

    // 9. Publish using authorized key -> 200 OK
    const authorizedPublishRes = await fetch(
      `${WEB_URL}/api/v1/content/blog/posts/${aiPostId}/publish`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${fullToken}` },
      }
    )
    expect(authorizedPublishRes.status).toBe(200)
    const authorizedPublishJson = await authorizedPublishRes.json()
    expect(authorizedPublishJson.success).toBe(true)
    expect(authorizedPublishJson.post.status).toBe('PUBLISHED')

    // Cleanup
    await deleteBlogPost(aiPostId)
    await prisma.platformApiKey.deleteMany({ where: { id: { in: [keyId, fullKeyJson.apiKey.id] } } })
  }, 45000)

  // ------------------------------------------------------------
  // SECTION 10: CATEGORY & TAG API END-TO-END
  // ------------------------------------------------------------
  liveHttpIt('supports full CRUD on Categories and Tags via Public/AI API', async () => {
    // Create admin API key with all scopes
    const keyRes = await fetch(`${ADMIN_URL}/api/admin/blog/api-keys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
      },
      body: JSON.stringify({
        name: 'CRUD Category/Tag Key',
        scopes: ['blog:read', 'blog:create', 'blog:update', 'blog:delete'],
      }),
    })
    const { apiKey } = await keyRes.json()
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey.token}`,
    }

    const stamp = Date.now()

    // 1. Create Category
    const catPostRes = await fetch(`${WEB_URL}/api/v1/content/blog/categories`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        name: `New Category ${stamp}`,
        slug: `new-category-${stamp}`,
        description: 'Testing category creation',
      }),
    })
    expect(catPostRes.status).toBe(201)
    const catJson = await catPostRes.json()
    const catId = catJson.category.id

    // 2. Get Category
    const catGetRes = await fetch(`${WEB_URL}/api/v1/content/blog/categories/${catId}`, {
      headers: authHeaders,
    })
    expect(catGetRes.status).toBe(200)

    // 3. Update Category
    const catPatchRes = await fetch(`${WEB_URL}/api/v1/content/blog/categories/${catId}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ name: `New Category ${stamp} Updated` }),
    })
    expect(catPatchRes.status).toBe(200)

    // 4. Delete Category
    const catDelRes = await fetch(`${WEB_URL}/api/v1/content/blog/categories/${catId}`, {
      method: 'DELETE',
      headers: authHeaders,
    })
    expect(catDelRes.status).toBe(200)

    // 5. Create Tag
    const tagPostRes = await fetch(`${WEB_URL}/api/v1/content/blog/tags`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ name: `Tag-${stamp}`, slug: `tag-${stamp}` }),
    })
    expect(tagPostRes.status).toBe(201)
    const tagJson = await tagPostRes.json()
    const tagId = tagJson.tag.id

    // 6. Delete Tag
    const tagDelRes = await fetch(`${WEB_URL}/api/v1/content/blog/tags/${tagId}`, {
      method: 'DELETE',
      headers: authHeaders,
    })
    expect(tagDelRes.status).toBe(200)

    // Cleanup API Key
    await prisma.platformApiKey.delete({ where: { id: apiKey.id } })
  }, 45000)

  // ------------------------------------------------------------
  // SECTION 11: ADMIN AUTHORIZATION & SECURITY GATING
  // ------------------------------------------------------------
  liveHttpIt('blocks unauthenticated and invalid admin requests with 401', async () => {
    // No cookie
    const noCookieRes = await fetch(`${ADMIN_URL}/api/admin/blog/posts`)
    expect(noCookieRes.status).toBe(401)

    // Bogus cookie
    const badCookieRes = await fetch(`${ADMIN_URL}/api/admin/blog/posts`, {
      headers: { Cookie: 'admin_session=invalid-session-uuid-12345' },
    })
    expect(badCookieRes.status).toBe(401)
  })

  // ------------------------------------------------------------
  // SECTION 12: UPLOAD SECURITY & SANITIZATION
  // ------------------------------------------------------------
  liveHttpIt('rejects executable/malicious uploads and accepts valid images with safe UUID filenames', async () => {
    // 1. Non-image MIME type rejection
    const txtFormData = new FormData()
    txtFormData.append('file', new Blob(['console.log("hacked")'], { type: 'text/javascript' }), 'malware.js')

    const badMimeRes = await fetch(`${ADMIN_URL}/api/admin/blog/upload`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
      body: txtFormData,
    })
    expect(badMimeRes.status).toBe(400)
    const badMimeJson = await badMimeRes.json()
    expect(badMimeJson.error).toContain('Định dạng tệp không được hỗ trợ')

    // 2. SVG with embedded script rejection
    const svgPayload = `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`
    const svgFormData = new FormData()
    svgFormData.append('file', new Blob([svgPayload], { type: 'image/svg+xml' }), 'xss.svg')

    const svgRes = await fetch(`${ADMIN_URL}/api/admin/blog/upload`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
      body: svgFormData,
    })
    expect(svgRes.status).toBe(400)
    const svgJson = await svgRes.json()
    expect(svgJson.error).toContain('không an toàn')

    // 3. Valid PNG upload
    const validPngBuffer = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13])
    const pngFormData = new FormData()
    pngFormData.append('file', new Blob([validPngBuffer], { type: 'image/png' }), 'test-banner.png')

    const pngRes = await fetch(`${ADMIN_URL}/api/admin/blog/upload`, {
      method: 'POST',
      headers: { Cookie: adminCookie },
      body: pngFormData,
    })
    expect(pngRes.status).toBe(200)
    const pngJson = await pngRes.json()
    expect(pngJson.success).toBe(true)
    expect(pngJson.url).toMatch(/^\/uploads\/blog\/[0-9a-zA-Z_-]+\.png$/)
  }, 45000)

  // ------------------------------------------------------------
  // SECTION 14: SEO & SITEMAP VALIDATION
  // ------------------------------------------------------------
  liveHttpIt('validates OpenGraph tags, canonical links, JSON-LD schema, and sitemap.xml', async () => {
    // Fetch a known sample post
    const samplePost = await prisma.blogPost.findFirst({
      where: { status: 'PUBLISHED', deletedAt: null },
    })
    expect(samplePost).not.toBeNull()
    if (!samplePost) return

    // Fetch HTML page
    const pageRes = await fetch(`${WEB_URL}/blog/${samplePost.slug}`)
    expect(pageRes.status).toBe(200)
    const html = await pageRes.text()

    // OpenGraph & Meta verification
    expect(html).toContain('property="og:title"')
    expect(html).toContain('name="twitter:card"')
    expect(html).toContain('rel="canonical"')

    // Schema.org JSON-LD verification
    expect(html).toContain('"@type":"BlogPosting"')
    expect(html).toContain('"publisher"')

    // Sitemap.xml verification
    const sitemapRes = await fetch(`${WEB_URL}/sitemap.xml`)
    expect(sitemapRes.status).toBe(200)
    const sitemapXml = await sitemapRes.text()

    expect(sitemapXml).toContain('<loc>http://localhost:4000/blog</loc>')
    expect(sitemapXml).toContain(`<loc>http://localhost:4000/blog/${samplePost.slug}</loc>`)
  }, 45000)

  // ------------------------------------------------------------
  // SECTION 17: 404 AND EDGE CASES
  // ------------------------------------------------------------
  liveHttpIt('properly returns 404 for non-existent category and tag pages', async () => {
    const nonExistentCatRes = await fetch(`${WEB_URL}/blog/category/this-category-does-not-exist-xyz`)
    expect(nonExistentCatRes.status).toBe(404)

    const nonExistentTagRes = await fetch(`${WEB_URL}/blog/tag/this-tag-does-not-exist-xyz`)
    expect(nonExistentTagRes.status).toBe(404)
  }, 45000)

  // ------------------------------------------------------------
  // SECTION 18: ADMIN UI PAGE RENDERING & ROUTE INTEGRITY
  // ------------------------------------------------------------
  liveHttpIt('renders all Admin Blog UI pages cleanly with HTTP 200 and no redirects', async () => {
    const pages = [
      { path: '/blog', titleSubstring: 'Blog' },
      { path: '/blog/posts', titleSubstring: 'Bài viết' },
      { path: '/blog/posts/new', titleSubstring: 'Soạn thảo' },
      { path: '/blog/categories', titleSubstring: 'Chuyên mục' },
      { path: '/blog/tags', titleSubstring: 'Thẻ' },
      { path: '/blog/api-keys', titleSubstring: 'API Keys' },
    ]

    for (const p of pages) {
      const res = await fetch(`${ADMIN_URL}${p.path}`, {
        headers: { Cookie: adminCookie },
        redirect: 'manual',
      })
      if (p.path === '/blog') {
        expect([307, 308]).toContain(res.status)
        expect(res.headers.get('location')).toBe('/blog/posts')
      } else {
        expect(res.status).toBe(200)
        const html = await res.text()
        expect(html.toLowerCase()).toContain(p.titleSubstring.toLowerCase())
      }
    }
  }, 45000)
})
