import { prisma } from '@stuvin/db'
import {
  listBlogPosts,
  getBlogPostBySlug,
  getRelatedPosts,
  createBlogPost,
  updateBlogPost,
  publishBlogPost,
  deleteBlogPost,
  generatePreviewToken,
  verifyPreviewToken,
  calculateReadingTime,
} from '../src/blog.service'
import { sanitizeRichHtml } from '../src/content-sanitizer'
import {
  createPlatformApiKey,
  verifyPlatformApiKey,
  revokePlatformApiKey,
} from '../src/api-key.service'

async function runE2EVerification() {
  console.log('============================================================')
  console.log('🚀 RUNNING STUVIN BLOG CMS END-TO-END VERIFICATION')
  console.log('============================================================\n')

  let passedTests = 0
  let totalTests = 0

  function assert(condition: boolean, message: string) {
    totalTests++
    if (condition) {
      console.log(`  ✓ PASS: ${message}`)
      passedTests++
    } else {
      console.error(`  ✗ FAIL: ${message}`)
      throw new Error(`Assertion failed: ${message}`)
    }
  }

  // ------------------------------------------------------------
  // TEST 1: Database Seed Integrity
  // ------------------------------------------------------------
  console.log('--- TEST 1: Database Seed & Model Integrity ---')
  const categoriesCount = await prisma.blogCategory.count({ where: { deletedAt: null } })
  const tagsCount = await prisma.blogTag.count()
  const postsCount = await prisma.blogPost.count({ where: { deletedAt: null } })

  console.log(`  Categories in DB: ${categoriesCount}`)
  console.log(`  Tags in DB: ${tagsCount}`)
  console.log(`  Posts in DB: ${postsCount}`)

  assert(categoriesCount >= 10, 'At least 10 active categories exist in database')
  assert(tagsCount >= 8, 'At least 8 tags exist in database')
  assert(postsCount >= 10, 'At least 10 sample blog posts exist in database')

  // ------------------------------------------------------------
  // TEST 2: Slug Resolution & Public Queries
  // ------------------------------------------------------------
  console.log('\n--- TEST 2: Slug Resolution & Public Query Filter ---')
  const sampleSlug = 'bsport-vs-mindbody-switch-to-modern-alternative'
  const postBySlug = await getBlogPostBySlug(sampleSlug, false)

  assert(!!postBySlug, `Found published post by slug "${sampleSlug}"`)
  assert(postBySlug?.category?.name === 'Product', 'Post category relation correctly populated')
  assert(postBySlug?.tags && postBySlug.tags.length > 0, 'Post tags relations correctly populated')
  assert(typeof postBySlug?.readingTimeMinutes === 'number', 'Reading time is calculated')

  // ------------------------------------------------------------
  // TEST 3: Deterministic Related Posts
  // ------------------------------------------------------------
  console.log('\n--- TEST 3: Deterministic Related Posts ---')
  if (postBySlug) {
    const related = await getRelatedPosts(postBySlug.id, postBySlug.primaryCategoryId, 3)
    console.log(`  Found ${related.length} related posts for "${postBySlug.title}"`)
    assert(related.length === 3, 'Returns exactly 3 related posts')
    assert(!related.some((r) => r.id === postBySlug.id), 'Does not include the active post itself')
  }

  // ------------------------------------------------------------
  // TEST 4: Secure Preview Token Generation & Verification
  // ------------------------------------------------------------
  console.log('\n--- TEST 4: Secure Preview Token Authentication ---')
  const testPostId = 'test_post_preview_123'
  const previewToken = generatePreviewToken(testPostId)
  console.log(`  Generated preview token: ${previewToken.slice(0, 20)}...`)

  const validResult = verifyPreviewToken(previewToken)
  assert(validResult.valid === true, 'Preview token validates successfully')
  assert(validResult.postId === testPostId, 'Preview token extracts correct postId')

  const tamperedToken = `${previewToken.slice(0, -5)}abcde`
  const invalidResult = verifyPreviewToken(tamperedToken)
  assert(invalidResult.valid === false, 'Tampered token is rejected')

  // ------------------------------------------------------------
  // TEST 5: Scoped API Key RBAC & Strict blog:publish Protection
  // ------------------------------------------------------------
  console.log('\n--- TEST 5: API Key Scope Enforcement & Publish Guard ---')

  // 5A: Create a restricted writer key (NO blog:publish)
  const restrictedKey = await createPlatformApiKey({
    name: 'AI Drafter Bot',
    scopes: ['blog:read', 'blog:create', 'blog:update'],
    createdBy: 'Automated Test',
  })
  console.log(`  Created Restricted Key: prefix=${restrictedKey.keyPrefix}`)

  // Verify read & create are allowed
  const readCheck = await verifyPlatformApiKey(restrictedKey.token, 'blog:read')
  assert(readCheck.valid === true, 'Restricted key has "blog:read" permission')

  const createCheck = await verifyPlatformApiKey(restrictedKey.token, 'blog:create')
  assert(createCheck.valid === true, 'Restricted key has "blog:create" permission')

  // CRITICAL REQUIREMENT: AI credential without blog:publish MUST be denied!
  const publishCheck = await verifyPlatformApiKey(restrictedKey.token, 'blog:publish')
  assert(
    publishCheck.valid === false,
    'CRITICAL: Restricted key without "blog:publish" is DENIED permission to publish!'
  )
  assert(
    publishCheck.error?.includes('blog:publish') === true,
    'Error specifies missing "blog:publish" scope'
  )

  // 5B: Create a publisher key WITH blog:publish
  const publisherKey = await createPlatformApiKey({
    name: 'Executive Publisher Agent',
    scopes: ['blog:read', 'blog:publish'],
    createdBy: 'Automated Test',
  })
  const publisherCheck = await verifyPlatformApiKey(publisherKey.token, 'blog:publish')
  assert(publisherCheck.valid === true, 'Publisher key has "blog:publish" permission')

  // Clean up keys
  await revokePlatformApiKey(restrictedKey.id)
  await revokePlatformApiKey(publisherKey.id)
  const revokedCheck = await verifyPlatformApiKey(restrictedKey.token, 'blog:read')
  assert(revokedCheck.valid === false, 'Revoked key is immediately rejected')

  // ------------------------------------------------------------
  // TEST 6: Idempotency Replay Protection
  // ------------------------------------------------------------
  console.log('\n--- TEST 6: Idempotent API Post Ingestion ---')
  const testCategory = await prisma.blogCategory.findFirst({ where: { deletedAt: null } })
  if (!testCategory) throw new Error('No test category available')

  const uniqueIdempotencyKey = `idempotency-test-${Date.now()}`
  const actor = { name: 'E2E Tester', source: 'AI' as const }

  const post1 = await createBlogPost(
    {
      title: 'Automated Post for Idempotency Test',
      slug: `idempotency-test-slug-${Date.now()}`,
      contentHtml: '<p>Initial content</p>',
      primaryCategoryId: testCategory.id,
      idempotencyKey: uniqueIdempotencyKey,
    },
    actor
  )

  // Re-submit identical idempotencyKey
  const post2 = await createBlogPost(
    {
      title: 'Automated Post for Idempotency Test (Duplicate Payload)',
      slug: `idempotency-test-slug-${Date.now()}-dup`,
      contentHtml: '<p>Different content but same key</p>',
      primaryCategoryId: testCategory.id,
      idempotencyKey: uniqueIdempotencyKey,
    },
    actor
  )

  assert(post1.id === post2.id, 'Idempotent replay returns identical post ID')
  assert((post2 as any).isIdempotentReplay === true, 'Response marks isIdempotentReplay = true')

  // Clean up test post
  await deleteBlogPost(post1.id, actor)

  // ------------------------------------------------------------
  // TEST 7: XSS Sanitization Defense
  // ------------------------------------------------------------
  console.log('\n--- TEST 7: XSS Sanitization & HTML Security ---')
  const maliciousInput = `
    <h1>Title</h1>
    <p>Safe paragraph</p>
    <script>evilCode()</script>
    <img src="valid.jpg" onerror="stealCookies()" />
    <a href="javascript:alert(1)">Exploit</a>
    <iframe src="http://attacker.com"></iframe>
  `
  const sanitized = sanitizeRichHtml(maliciousInput)
  assert(!sanitized.includes('<script'), 'Sanitization removes <script> tags')
  assert(!sanitized.includes('evilCode'), 'Sanitization removes evil code content')
  assert(!sanitized.includes('onerror'), 'Sanitization removes inline onerror handlers')
  assert(!sanitized.includes('javascript:'), 'Sanitization removes javascript: protocol links')
  assert(!sanitized.includes('<iframe'), 'Sanitization removes unsafe iframes')
  assert(sanitized.includes('Safe paragraph'), 'Sanitization preserves safe content')

  // ------------------------------------------------------------
  // SUMMARY
  // ------------------------------------------------------------
  console.log('\n============================================================')
  console.log(`🎉 ALL ${passedTests}/${totalTests} E2E VERIFICATION CHECKS PASSED SUCCESSFULLY!`)
  console.log('============================================================\n')
}

runE2EVerification()
  .catch((err) => {
    console.error('E2E Verification Failed:', err)
    process.exit(1)
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
