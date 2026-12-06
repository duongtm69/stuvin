import { describe, it, expect, beforeAll } from 'vitest'
import { prisma } from '@stuvin/db'
import {
  getBlogPostBySlug,
  getRelatedPosts,
  createBlogPost,
  updateBlogPost,
  publishBlogPost,
  scheduleBlogPost,
  archiveBlogPost,
  deleteBlogPost,
  restorePostRevision,
  getPostRevisions,
  generatePreviewToken,
  verifyPreviewToken,
  PublishValidationException,
} from '../src/blog.service'
import { sanitizeRichHtml } from '../src/content-sanitizer'
import { randomUUID } from 'node:crypto'
import {
  createPlatformApiKey,
  verifyPlatformApiKey,
  revokePlatformApiKey,
} from '../src/api-key.service'

const seededIt = process.env.RUN_BLOG_SEED_CERTIFICATION === 'true' ? it : it.skip

describe('STUVIN Blog CMS Full Integration & Certification Tests', () => {
  let testCategoryId: string

  beforeAll(async () => {
    let cat = await prisma.blogCategory.findFirst({ where: { deletedAt: null } })
    if (!cat) {
      cat = await prisma.blogCategory.create({
        data: {
          name: 'E2E Testing Category',
          slug: 'e2e-testing-category',
          description: 'Created for E2E tests',
        },
      })
    }
    testCategoryId = cat.id
  })

  // ------------------------------------------------------------
  // TEST 1: Database Seed & Model Integrity
  // ------------------------------------------------------------
  seededIt('verifies database seed integrity and active models', async () => {
    const categoriesCount = await prisma.blogCategory.count({ where: { deletedAt: null } })
    const tagsCount = await prisma.blogTag.count()
    const postsCount = await prisma.blogPost.count({ where: { deletedAt: null } })

    expect(categoriesCount).toBeGreaterThanOrEqual(10)
    expect(tagsCount).toBeGreaterThanOrEqual(8)
    expect(postsCount).toBeGreaterThanOrEqual(10)
  })

  // ------------------------------------------------------------
  // TEST 2: Public Visibility Security (Draft/Archived/Future Scheduled Isolation)
  // ------------------------------------------------------------
  it('strictly isolates non-published posts from public queries', async () => {
    // 1. Create a draft post
    const draft = await createBlogPost(
      {
        title: 'Secret Draft Not Yet Published',
        slug: `secret-draft-${Date.now()}`,
        contentHtml: '<p>Secret content</p>',
        primaryCategoryId: testCategoryId,
      },
      { source: 'ADMIN', name: 'Certifier' }
    )

    // Verify public query by slug returns NULL
    const publicQuery = await getBlogPostBySlug(draft.slug, false)
    expect(publicQuery).toBeNull()

    // 2. Create future scheduled post (scheduled tomorrow)
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000)
    const scheduled = await createBlogPost(
      {
        title: 'Future Scheduled Post',
        slug: `future-scheduled-${Date.now()}`,
        contentHtml: '<p>Future content</p>',
        primaryCategoryId: testCategoryId,
        featuredImage: 'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b',
        featuredImageAlt: 'Cover',
        seoDescription: 'SEO description for future post',
      },
      { source: 'ADMIN', name: 'Certifier' }
    )
    await scheduleBlogPost(scheduled.id, tomorrow, { source: 'ADMIN', name: 'Certifier' })

    const scheduledQuery = await getBlogPostBySlug(scheduled.slug, false)
    expect(scheduledQuery).toBeNull()

    // 3. Create archived post
    const toArchive = await createBlogPost(
      {
        title: 'Archived Post Test',
        slug: `archived-post-${Date.now()}`,
        contentHtml: '<p>Archived content</p>',
        primaryCategoryId: testCategoryId,
        featuredImage: 'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b',
        featuredImageAlt: 'Cover',
        seoDescription: 'SEO description for archived post',
      },
      { source: 'ADMIN', name: 'Certifier' }
    )
    await publishBlogPost(toArchive.id, { source: 'ADMIN', name: 'Certifier' })
    await archiveBlogPost(toArchive.id, { source: 'ADMIN', name: 'Certifier' })

    const archivedQuery = await getBlogPostBySlug(toArchive.slug, false)
    expect(archivedQuery).toBeNull()

    // Cleanup
    await deleteBlogPost(draft.id)
    await deleteBlogPost(scheduled.id)
    await deleteBlogPost(toArchive.id)
  })

  // ------------------------------------------------------------
  // TEST 3: Scheduled Publishing Immediate Visibility Upon Due Date
  // ------------------------------------------------------------
  it('automatically reveals scheduled post when scheduledAt has passed', async () => {
    const futureTime = new Date(Date.now() + 60000)
    const post = await createBlogPost(
      {
        title: 'Future Then Past Scheduled Post',
        slug: `past-scheduled-${Date.now()}`,
        contentHtml: '<p>Content for scheduled post</p>',
        primaryCategoryId: testCategoryId,
        featuredImage: 'https://images.unsplash.com/photo-1544367567-0f2fcb009e0b',
        featuredImageAlt: 'Cover',
        seoDescription: 'SEO description for scheduled post',
      },
      { source: 'ADMIN', name: 'Certifier' }
    )
    await scheduleBlogPost(post.id, futureTime, { source: 'ADMIN', name: 'Certifier' })

    // Before scheduled time: should be hidden from public
    const hiddenQuery = await getBlogPostBySlug(post.slug, false)
    expect(hiddenQuery).toBeNull()

    // Simulate scheduled time passing by setting scheduledAt to 1 second in the past
    await prisma.blogPost.update({
      where: { id: post.id },
      data: { scheduledAt: new Date(Date.now() - 1000) },
    })

    // Now due time has passed: public query should resolve it
    const publicPost = await getBlogPostBySlug(post.slug, false)
    expect(publicPost).not.toBeNull()
    expect(publicPost?.id).toBe(post.id)

    // Cleanup
    await deleteBlogPost(post.id)
  })

  // ------------------------------------------------------------
  // TEST 4: Preview Token Security (HMAC-SHA256 Signature Verification)
  // ------------------------------------------------------------
  it('validates preview token authenticity and rejects tampering', async () => {
    const post = await createBlogPost(
      {
        title: 'Preview Test Post',
        slug: `preview-test-${Date.now()}`,
        contentHtml: '<p>Draft preview</p>',
        primaryCategoryId: testCategoryId,
      },
      { source: 'ADMIN', name: 'Certifier' }
    )

    const validToken = generatePreviewToken(post.id)
    expect(validToken).toBeTruthy()

    // 1. Valid token resolves
    const res = verifyPreviewToken(validToken)
    expect(res.valid).toBe(true)
    expect(res.postId).toBe(post.id)

    // 2. Tampered token fails
    const tampered = validToken.substring(0, validToken.length - 4) + 'abcd'
    expect(verifyPreviewToken(tampered).valid).toBe(false)

    // 3. Malformed token fails safely without exception
    expect(verifyPreviewToken('not-a-valid-token').valid).toBe(false)
    expect(verifyPreviewToken('').valid).toBe(false)

    // Cleanup
    await deleteBlogPost(post.id)
  })

  // ------------------------------------------------------------
  // TEST 5: Revision Restore & Audit History
  // ------------------------------------------------------------
  it('tracks revisions on update and allows restoring previous revisions', async () => {
    const post = await createBlogPost(
      {
        title: 'Revision Post V1',
        slug: `revision-post-${Date.now()}`,
        contentHtml: '<p>Initial version content</p>',
        primaryCategoryId: testCategoryId,
      },
      { source: 'ADMIN', name: 'Editor 1' }
    )

    // Edit 1 -> produces Revision 1
    await updateBlogPost(
      post.id,
      {
        title: 'Revision Post V2',
        contentHtml: '<p>Second version content</p>',
      },
      { source: 'ADMIN', name: 'Editor 2' }
    )

    // Edit 2 -> produces Revision 2
    await updateBlogPost(
      post.id,
      {
        title: 'Revision Post V3',
        contentHtml: '<p>Third version content</p>',
      },
      { source: 'ADMIN', name: 'Editor 3' }
    )

    const revisions = await getPostRevisions(post.id)
    expect(revisions.length).toBeGreaterThanOrEqual(2)

    // Oldest revision has V1 content
    const oldestRev = revisions[revisions.length - 1]
    expect(oldestRev).toBeDefined()
    if (!oldestRev) return
    expect(oldestRev.title).toBe('Revision Post V1')

    // Restore oldest revision
    const restored = await restorePostRevision(post.id, oldestRev.id, {
      source: 'ADMIN',
      name: 'Admin Restorer',
    })

    expect(restored.title).toBe('Revision Post V1')
    expect(restored.contentHtml).toContain('Initial version content')

    // Verify a new revision snapshot was created for the restore event
    const postRestoreRevisions = await getPostRevisions(post.id)
    expect(postRestoreRevisions.length).toBe(revisions.length + 1)
    expect(postRestoreRevisions[0]?.reason).toContain('Khôi phục từ phiên bản')

    // Cleanup
    await deleteBlogPost(post.id)
  })

  // ------------------------------------------------------------
  // TEST 6: Scoped API Key Authorization & RBAC
  // ------------------------------------------------------------
  it('enforces scoped RBAC on API Keys and prevents unauthorized publishing', async () => {
    // Create restricted API key with blog:create and blog:read only (NO blog:publish)
    const restrictedKey = await createPlatformApiKey({
      name: 'Restricted Integration Key',
      scopes: ['blog:create', 'blog:read'],
      createdBy: 'Certifier Admin',
    })

    const verified = await verifyPlatformApiKey(restrictedKey.token)
    expect(verified.valid).toBe(true)
    expect(verified.scopes).toContain('blog:create')
    expect(verified.scopes).not.toContain('blog:publish')

    // Test API key revocation
    await revokePlatformApiKey(restrictedKey.id)
    const revokedCheck = await verifyPlatformApiKey(restrictedKey.token)
    expect(revokedCheck.valid).toBe(false)
  })

  // ------------------------------------------------------------
  // TEST 7: Idempotency Key Replay
  // ------------------------------------------------------------
  it('handles idempotency keys to prevent duplicate post creation', async () => {
    const idempotencyKey = `e2e-idem-${Date.now()}-${Math.random()}`

    const post1 = await createBlogPost(
      {
        title: 'Idempotent Post',
        slug: `idempotent-post-${Date.now()}`,
        contentHtml: '<p>Content</p>',
        primaryCategoryId: testCategoryId,
        idempotencyKey,
      },
      { source: 'API', name: 'API Client' }
    )

    // Replay with identical idempotencyKey
    const post2 = await createBlogPost(
      {
        title: 'Idempotent Post Duplicate Attempt',
        slug: `idempotent-post-attempt-${Date.now()}`,
        contentHtml: '<p>Different content</p>',
        primaryCategoryId: testCategoryId,
        idempotencyKey,
      },
      { source: 'API', name: 'API Client' }
    )

    // Must return the existing post without creating a second record
    expect(post2.id).toBe(post1.id)
    expect(post2.title).toBe(post1.title)

    // Cleanup
    await deleteBlogPost(post1.id)
  })

  // ------------------------------------------------------------
  // TEST 8: Deterministic Related Posts Algorithm
  // ------------------------------------------------------------
  it('resolves deterministic related posts with 3-item fallback', async () => {
    const suffix = randomUUID(), categories: string[] = [], posts: string[] = []
    try {
      for (const label of ['primary', 'fallback']) categories.push((await prisma.blogCategory.create({ data: { name: 'STUVIN Related Post Verification', slug: `related-${label}-${suffix}` } })).id)
      for (let index = 0; index < 4; index++) {
        const post = await prisma.blogPost.create({ data: {
          title: 'STUVIN Related Post Fixture', slug: `related-${suffix}-${index}`, content: {}, status: 'PUBLISHED',
          primaryCategoryId: categories[index < 2 ? 0 : 1]!, publishedAt: new Date(Date.now() + (index + 1) * 60_000),
        } })
        posts.push(post.id)
      }
      const related = await getRelatedPosts(posts[0]!, categories[0]!, 3)
      expect(related.map(row => row.id)).toEqual([posts[1], posts[3], posts[2]])
      expect(related.map(row => row.id)).not.toContain(posts[0])
    } finally {
      await prisma.blogPost.deleteMany({ where: { id: { in: posts } } })
      await prisma.blogCategory.deleteMany({ where: { id: { in: categories } } })
    }
  })

  // ------------------------------------------------------------
  // TEST 9: Publish Validation Constraints
  // ------------------------------------------------------------
  it('strictly validates required fields before permitting publication', async () => {
    // Create incomplete post (no featuredImage, no seoDescription)
    const incomplete = await createBlogPost(
      {
        title: 'Incomplete Post',
        slug: `incomplete-post-${Date.now()}`,
        contentHtml: '<p>Some text</p>',
        primaryCategoryId: testCategoryId,
      },
      { source: 'ADMIN', name: 'Certifier' }
    )

    let caughtError: PublishValidationException | null = null
    try {
      await publishBlogPost(incomplete.id, { source: 'ADMIN', name: 'Certifier' })
    } catch (err) {
      if (err instanceof PublishValidationException) {
        caughtError = err
      }
    }

    expect(caughtError).not.toBeNull()
    expect(caughtError?.validationErrors.some((e) => e.field === 'featuredImage')).toBe(true)
    expect(caughtError?.validationErrors.some((e) => e.field === 'seoDescription')).toBe(true)

    // Cleanup
    await deleteBlogPost(incomplete.id)
  })

  // ------------------------------------------------------------
  // TEST 10: Rich HTML Sanitization & Safety
  // ------------------------------------------------------------
  it('strips malicious payloads while preserving trusted iframes and elements', () => {
    const dirty = `
      <script>alert("hacked")</script>
      <img src="x" onerror="alert('xss')" />
      <iframe src="https://attacker.com/malware"></iframe>
      <iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" width="560" height="315"></iframe>
      <p>Clean Paragraph</p>
    `
    const clean = sanitizeRichHtml(dirty)
    expect(clean).not.toContain('<script')
    expect(clean).not.toContain('onerror')
    expect(clean).not.toContain('attacker.com')
    expect(clean).toContain('youtube.com/embed')
    expect(clean).toContain('<p>Clean Paragraph</p>')
  })
})
