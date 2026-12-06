import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { prisma } from '@stuvin/db'
import {
  createBlogPost,
  updateBlogPost,
  publishBlogPost,
  archiveBlogPost,
  deleteBlogPost,
  generatePreviewToken,
  listBlogPosts,
  reconcileDueScheduledPosts,
} from '../src/blog.service'

const WEB_URL = 'http://localhost:4000'
const ADMIN_URL = 'http://localhost:4001'
const liveHttpDescribe = process.env.RUN_LIVE_BLOG_CERTIFICATION === 'true' ? describe : describe.skip

describe('STUVIN Blog CMS Closing Gates: Preview Expiration, Admin RBAC & Scheduled Semantics', () => {
  let superAdminCookie: string
  let restrictedAdminCookie: string
  let testCategoryId: string
  let restrictedUserId: string
  let superAdminUserId: string
  let superAdminSessionId: string
  let restrictedSessionId: string
  let testRoleAssignmentId: string

  beforeAll(async () => {
    // 1. Ensure a category exists
    let cat = await prisma.blogCategory.findFirst({ where: { deletedAt: null } })
    if (!cat) {
      cat = await prisma.blogCategory.create({
        data: {
          name: 'Closing Gate Test Category',
          slug: 'closing-gate-test-category',
          description: 'Category for closing gate certification',
        },
      })
    }
    testCategoryId = cat.id

    // 2. Setup SuperAdmin user & session
    let superAdmin = await prisma.user.findFirst({
      where: { isSuperAdmin: true, disabledAt: null },
    })
    if (!superAdmin) {
      superAdmin = await prisma.user.create({
        data: {
          name: 'SuperAdmin Gate Certifier',
          email: `superadmin-gate-${Date.now()}@stuvin.internal`,
          isSuperAdmin: true,
        },
      })
    }
    superAdminUserId = superAdmin.id

    const superSession = await prisma.adminSession.create({
      data: {
        userId: superAdminUserId,
        twoFactorVerified: true,
        pendingTwoFactor: false,
        expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000),
      },
    })
    superAdminSessionId = superSession.id
    superAdminCookie = `admin_session=${superSession.id}`

    // 3. Ensure Blog Permissions exist in platform_permissions
    const permKeys = [
      { key: 'blog.read', name: 'Xem bài viết Blog', category: 'CONTENT' },
      { key: 'blog.create', name: 'Tạo bài viết Blog', category: 'CONTENT' },
      { key: 'blog.edit', name: 'Chỉnh sửa bài viết Blog', category: 'CONTENT' },
      { key: 'blog.publish', name: 'Xuất bản bài viết Blog', category: 'CONTENT' },
      { key: 'blog.delete', name: 'Xóa bài viết Blog', category: 'CONTENT' },
      { key: 'blog.settings', name: 'Cài đặt Blog & API Keys', category: 'CONTENT' },
    ]
    for (const p of permKeys) {
      await prisma.platformPermission.upsert({
        where: { key: p.key },
        update: {},
        create: p,
      })
    }

    // 4. Create a restricted PlatformRole (ONLY read, create, edit — NO publish, delete, settings)
    const restrictedRole = await prisma.platformRole.upsert({
      where: { name: 'BLOG_RESTRICTED_EDITOR' },
      update: {},
      create: {
        name: 'BLOG_RESTRICTED_EDITOR',
        description: 'Role with blog read, create, and edit only',
      },
    })

    // Attach permissions to restricted role
    const allowedPerms = await prisma.platformPermission.findMany({
      where: { key: { in: ['blog.read', 'blog.create', 'blog.edit'] } },
    })
    for (const perm of allowedPerms) {
      await prisma.platformRolePermission.upsert({
        where: {
          roleId_permissionId: {
            roleId: restrictedRole.id,
            permissionId: perm.id,
          },
        },
        update: {},
        create: {
          roleId: restrictedRole.id,
          permissionId: perm.id,
        },
      })
    }

    // 5. Create restricted user (isSuperAdmin = false)
    const restrictedUser = await prisma.user.create({
      data: {
        name: 'Restricted Editor Certifier',
        email: `restricted-editor-${Date.now()}@stuvin.internal`,
        isSuperAdmin: false,
      },
    })
    restrictedUserId = restrictedUser.id

    // Assign restricted role to user
    const assignment = await prisma.platformRoleAssignment.create({
      data: {
        userId: restrictedUserId,
        roleId: restrictedRole.id,
      },
    })
    testRoleAssignmentId = assignment.id

    // Create session for restricted user
    const restrictedSession = await prisma.adminSession.create({
      data: {
        userId: restrictedUserId,
        twoFactorVerified: true,
        pendingTwoFactor: false,
        expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000),
      },
    })
    restrictedSessionId = restrictedSession.id
    restrictedAdminCookie = `admin_session=${restrictedSession.id}`
  })

  afterAll(async () => {
    // Cleanup sessions and assignments
    if (superAdminSessionId) {
      await prisma.adminSession.deleteMany({ where: { id: superAdminSessionId } })
    }
    if (restrictedSessionId) {
      await prisma.adminSession.deleteMany({ where: { id: restrictedSessionId } })
    }
    if (testRoleAssignmentId) {
      await prisma.platformRoleAssignment.deleteMany({ where: { id: testRoleAssignmentId } })
    }
    if (restrictedUserId) {
      await prisma.user.deleteMany({ where: { id: restrictedUserId } })
    }
  })

  // ============================================================
  // CLOSING GATE 2: ADMIN USER SERVER-SIDE RBAC
  // ============================================================
  liveHttpDescribe('Gate 2: Admin User Server-Side RBAC Enforcement', () => {
    it('allows restricted user to create and edit, but strictly denies publish, delete, and api-key settings with 403', async () => {
      const stamp = Date.now()
      const title = `RBAC Test Article ${stamp}`
      const slug = `rbac-test-article-${stamp}`

      // 1. Restricted user creates draft -> SUCCESS (201)
      const createRes = await fetch(`${ADMIN_URL}/api/admin/blog/posts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: restrictedAdminCookie,
        },
        body: JSON.stringify({
          title,
          slug,
          primaryCategoryId: testCategoryId,
          excerpt: 'Excerpt for RBAC test',
          contentHtml: '<p>Initial content by restricted editor</p>',
          featuredImage: 'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b',
          featuredImageAlt: 'Cover',
          seoDescription: 'SEO description for RBAC test',
        }),
      })
      expect(createRes.status).toBe(201)
      const { post } = await createRes.json()
      const postId = post.id

      // 2. Restricted user edits draft -> SUCCESS (200)
      const editRes = await fetch(`${ADMIN_URL}/api/admin/blog/posts/${postId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: restrictedAdminCookie,
        },
        body: JSON.stringify({
          title: `${title} - Edited`,
        }),
      })
      expect(editRes.status).toBe(200)

      // 3. Restricted user attempts to PUBLISH -> FORBIDDEN (403)
      const publishRes = await fetch(`${ADMIN_URL}/api/admin/blog/posts/${postId}/publish`, {
        method: 'POST',
        headers: { Cookie: restrictedAdminCookie },
      })
      expect(publishRes.status).toBe(403)
      const pubJson = await publishRes.json()
      expect(pubJson.error).toContain('blog.publish')

      // 4. Restricted user attempts to DELETE post -> FORBIDDEN (403)
      const delPostRes = await fetch(`${ADMIN_URL}/api/admin/blog/posts/${postId}`, {
        method: 'DELETE',
        headers: { Cookie: restrictedAdminCookie },
      })
      expect(delPostRes.status).toBe(403)
      const delJson = await delPostRes.json()
      expect(delJson.error).toContain('blog.delete')

      // 5. Restricted user attempts to CREATE API KEY (settings) -> FORBIDDEN (403)
      const apiKeyRes = await fetch(`${ADMIN_URL}/api/admin/blog/api-keys`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: restrictedAdminCookie,
        },
        body: JSON.stringify({
          name: 'Unauthorized Key Attempt',
          scopes: ['blog:read'],
        }),
      })
      expect(apiKeyRes.status).toBe(403)
      const keyJson = await apiKeyRes.json()
      expect(keyJson.error).toContain('blog.settings')

      // 6. Authorized SuperAdmin performs PUBLISH -> SUCCESS (200)
      const authPublishRes = await fetch(`${ADMIN_URL}/api/admin/blog/posts/${postId}/publish`, {
        method: 'POST',
        headers: { Cookie: superAdminCookie },
      })
      expect(authPublishRes.status).toBe(200)
      const authPubJson = await authPublishRes.json()
      expect(authPubJson.post.status).toBe('PUBLISHED')

      // 7. Authorized SuperAdmin creates API Key -> SUCCESS (201)
      const authKeyRes = await fetch(`${ADMIN_URL}/api/admin/blog/api-keys`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: superAdminCookie,
        },
        body: JSON.stringify({
          name: 'SuperAdmin Test Key',
          scopes: ['blog:read'],
        }),
      })
      expect(authKeyRes.status).toBe(201)
      const { apiKey } = await authKeyRes.json()

      // 8. Authorized SuperAdmin deletes API Key -> SUCCESS (200)
      const authDelKeyRes = await fetch(`${ADMIN_URL}/api/admin/blog/api-keys/${apiKey.id}`, {
        method: 'DELETE',
        headers: { Cookie: superAdminCookie },
      })
      expect(authDelKeyRes.status).toBe(200)

      // 9. Authorized SuperAdmin DELETES post -> SUCCESS (200)
      const authDelPostRes = await fetch(`${ADMIN_URL}/api/admin/blog/posts/${postId}`, {
        method: 'DELETE',
        headers: { Cookie: superAdminCookie },
      })
      expect(authDelPostRes.status).toBe(200)
    })
  })

  // ============================================================
  // CLOSING GATE 3: PREVIEW EXPIRATION & TAMPER INTEGRITY
  // ============================================================
  liveHttpDescribe('Gate 3: Preview Expiration and Tamper Resistance', () => {
    it('verifies all 6 preview token lifecycle and edge case scenarios', async () => {
      const stamp = Date.now()
      const post = await createBlogPost({
        title: `Preview Gate Post ${stamp}`,
        slug: `preview-gate-post-${stamp}`,
        primaryCategoryId: testCategoryId,
        status: 'DRAFT',
        contentHtml: '<p>Confidential Draft Content</p>',
      })

      // 1. Valid Token -> HTTP 200
      const validToken = generatePreviewToken(post.id)
      const validRes = await fetch(`${WEB_URL}/blog/preview/${validToken}`)
      expect(validRes.status).toBe(200)
      const validHtml = await validRes.text()
      expect(validHtml).toContain(`Preview Gate Post ${stamp}`)
      expect(validHtml).toContain('CHẾ ĐỘ XEM TRƯỚC')

      // 2. Tampered Token -> HTTP 404
      const tamperedToken = validToken.slice(0, -6) + 'abcxyz'
      const tamperedRes = await fetch(`${WEB_URL}/blog/preview/${tamperedToken}`)
      expect(tamperedRes.status).toBe(404)

      // 3. Malformed Token -> HTTP 404
      const malformedRes = await fetch(`${WEB_URL}/blog/preview/invalid%3Anot%3Abase64url`)
      expect(malformedRes.status).toBe(404)

      // 4. Expired Token -> HTTP 404 (generated with negative TTL = expired in past)
      const expiredToken = generatePreviewToken(post.id, -60000) // expired 1 minute ago
      const expiredRes = await fetch(`${WEB_URL}/blog/preview/${expiredToken}`)
      expect(expiredRes.status).toBe(404)

      // 5. Token referencing Non-existent Post -> HTTP 404
      const nonExistentToken = generatePreviewToken('cuid_nonexistent_post_999999999')
      const nonExistentRes = await fetch(`${WEB_URL}/blog/preview/${nonExistentToken}`)
      expect(nonExistentRes.status).toBe(404)

      // 6. Token referencing Deleted Post -> HTTP 404
      await deleteBlogPost(post.id)
      const deletedPostToken = generatePreviewToken(post.id)
      const deletedRes = await fetch(`${WEB_URL}/blog/preview/${deletedPostToken}`)
      expect(deletedRes.status).toBe(404)
    })
  })

  // ============================================================
  // CLOSING GATE 7: SCHEDULED STATUS SEMANTICS
  // ============================================================
  describe('Gate 7: Scheduled Publishing Query Semantics and Reconciliation', () => {
    it('properly distinguishes future scheduled posts and unifies past-due scheduled posts into PUBLISHED queries', async () => {
      const stamp = Date.now()
      const futurePost = await createBlogPost({
        title: `Future Scheduled Post ${stamp}`,
        slug: `future-scheduled-post-${stamp}`,
        primaryCategoryId: testCategoryId,
        status: 'SCHEDULED',
        scheduledAt: new Date(Date.now() + 86400000), // tomorrow
        contentHtml: '<p>Future content</p>',
        featuredImage: 'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b',
        featuredImageAlt: 'Cover',
        seoDescription: 'SEO description',
      })

      // Future scheduled post:
      // - Must NOT appear in public filter
      const publicSearchBefore = await listBlogPosts({ search: `Future Scheduled Post ${stamp}` })
      expect(publicSearchBefore.posts.some((p) => p.id === futurePost.id)).toBe(false)

      // - Must NOT appear in explicit status=PUBLISHED
      const publishedSearchBefore = await listBlogPosts({
        status: 'PUBLISHED',
        search: `Future Scheduled Post ${stamp}`,
      })
      expect(publishedSearchBefore.posts.some((p) => p.id === futurePost.id)).toBe(false)

      // - MUST appear in explicit status=SCHEDULED (upcoming)
      const scheduledSearchBefore = await listBlogPosts({
        status: 'SCHEDULED',
        search: `Future Scheduled Post ${stamp}`,
      })
      expect(scheduledSearchBefore.posts.some((p) => p.id === futurePost.id)).toBe(true)

      // Simulate time passing: move scheduledAt into past
      await prisma.blogPost.update({
        where: { id: futurePost.id },
        data: { scheduledAt: new Date(Date.now() - 10000) }, // 10s ago
      })

      // Past-due scheduled post:
      // - MUST immediately appear in public queries (worker-free)
      const publicSearchAfter = await listBlogPosts({ search: `Future Scheduled Post ${stamp}` })
      expect(publicSearchAfter.posts.some((p) => p.id === futurePost.id)).toBe(true)

      // - MUST immediately appear in status=PUBLISHED queries
      const publishedSearchAfter = await listBlogPosts({
        status: 'PUBLISHED',
        search: `Future Scheduled Post ${stamp}`,
      })
      expect(publishedSearchAfter.posts.some((p) => p.id === futurePost.id)).toBe(true)

      // - MUST no longer appear in upcoming status=SCHEDULED queries
      const scheduledSearchAfter = await listBlogPosts({
        status: 'SCHEDULED',
        search: `Future Scheduled Post ${stamp}`,
      })
      expect(scheduledSearchAfter.posts.some((p) => p.id === futurePost.id)).toBe(false)

      // Run reconcileDueScheduledPosts() to transition database record
      const reconciledCount = await reconcileDueScheduledPosts()
      expect(reconciledCount).toBeGreaterThanOrEqual(1)

      const dbPost = await prisma.blogPost.findUnique({ where: { id: futurePost.id } })
      expect(dbPost?.status).toBe('PUBLISHED')
      expect(dbPost?.publishedAt).not.toBeNull()

      // Cleanup
      await deleteBlogPost(futurePost.id)
    })
  })

  liveHttpDescribe('GATE 5: Production Cache & Immediate Revalidation', () => {
    const PROD_URL = process.env.BLOG_PROD_URL || 'http://localhost:4000'
    const stamp = Date.now()
    const testSlug = `cache-gate-${stamp}`
    const initialTitle = `Cache Test Post Initial ${stamp}`
    const updatedTitle = `Cache Test Post Updated ${stamp}`
    let postId: string

    afterAll(async () => {
      if (postId) {
        await prisma.blogPost.deleteMany({ where: { id: postId } })
      }
    })

    it('1. Immediately reflects newly published post on /blog, /blog/[slug], and /sitemap.xml without stale cache', async () => {
      // Create draft
      const post = await createBlogPost({
        title: initialTitle,
        slug: testSlug,
        excerpt: 'Testing zero stale cache on production build',
        content: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Production cache test initial content.' }] }],
        },
        primaryCategoryId: testCategoryId,
        featuredImage: 'https://images.unsplash.com/photo-1518611012118-696072aa579a',
        featuredImageAlt: 'Featured image alt text for SEO',
        seoTitle: initialTitle,
        seoDescription: 'SEO description for cache test',
      })
      postId = post.id

      // Publish
      const published = await publishBlogPost(postId)
      expect(published.status).toBe('PUBLISHED')

      // Query production server /blog
      const blogRes = await fetch(`${PROD_URL}/blog`)
      expect(blogRes.status).toBe(200)
      const blogHtml = await blogRes.text()
      expect(blogHtml).toContain(testSlug)
      expect(blogHtml).toContain(initialTitle)

      // Query production server /blog/[slug]
      const detailRes = await fetch(`${PROD_URL}/blog/${testSlug}`)
      expect(detailRes.status).toBe(200)
      const detailHtml = await detailRes.text()
      expect(detailHtml).toContain(initialTitle)
      expect(detailHtml).toContain('Production cache test initial content')

      // Query production server /sitemap.xml
      const sitemapRes = await fetch(`${PROD_URL}/sitemap.xml`)
      expect(sitemapRes.status).toBe(200)
      const sitemapXml = await sitemapRes.text()
      expect(sitemapXml).toContain(testSlug)
    })

    it('2. Immediately reflects updated content upon edit on /blog/[slug]', async () => {
      await updateBlogPost(postId, {
        title: updatedTitle,
        content: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Updated content for cache revalidation test.' }] }],
        },
      })

      const detailRes = await fetch(`${PROD_URL}/blog/${testSlug}`)
      expect(detailRes.status).toBe(200)
      const detailHtml = await detailRes.text()
      expect(detailHtml).toContain(updatedTitle)
      expect(detailHtml).toContain('Updated content for cache revalidation test')
    })

    it('3. Immediately unpublishes post on archive (404 on detail, removed from /blog & sitemap)', async () => {
      const archived = await archiveBlogPost(postId)
      expect(archived.status).toBe('ARCHIVED')

      // Detail page must return 404
      const detailRes = await fetch(`${PROD_URL}/blog/${testSlug}`)
      expect(detailRes.status).toBe(404)

      // /blog must not list the post
      const blogRes = await fetch(`${PROD_URL}/blog`)
      expect(blogRes.status).toBe(200)
      const blogHtml = await blogRes.text()
      expect(blogHtml).not.toContain(testSlug)

      // sitemap.xml must not contain the slug
      const sitemapRes = await fetch(`${PROD_URL}/sitemap.xml`)
      expect(sitemapRes.status).toBe(200)
      const sitemapXml = await sitemapRes.text()
      expect(sitemapXml).not.toContain(testSlug)
    })
  })
})
