import { describe, it, expect } from 'vitest'
import { slugify, generateUniqueSlug } from '../src/slug'
import { calculateReadingTime } from '../src/reading-time'
import { sanitizeRichHtml, renderStructuredDocToHtml } from '../src/content-sanitizer'
import { validatePublishRequirements, generatePreviewToken, verifyPreviewToken } from '../src/blog.service'
import { hashApiKey } from '../src/api-key.service'

describe('Slug Generation', () => {
  it('converts Vietnamese accented string into clean URL slug', () => {
    const title = 'Cách Mở Studio Pilates & Yoga Chuyên Nghiệp 2026!'
    expect(slugify(title)).toBe('cach-mo-studio-pilates-yoga-chuyen-nghiep-2026')
  })

  it('handles special characters and consecutive dashes cleanly', () => {
    const title = 'bsport vs Mindbody: Switch to the modern alternative??? --- #1'
    expect(slugify(title)).toBe('bsport-vs-mindbody-switch-to-the-modern-alternative-1')
  })

  it('generates unique slugs when duplicates exist', async () => {
    const existing = new Set(['studio-cost', 'studio-cost-2'])
    const unique = await generateUniqueSlug('studio-cost', async (s) => existing.has(s))
    expect(unique).toBe('studio-cost-3')
  })
})

describe('Reading Time Calculation', () => {
  it('returns 1 minute minimum for short texts', () => {
    expect(calculateReadingTime('Hello world')).toBe(1)
  })

  it('calculates approximately 220 words per minute', () => {
    const words = new Array(440).fill('word').join(' ')
    expect(calculateReadingTime(words)).toBe(2)
  })

  it('strips HTML tags and calculates from text only', () => {
    const html = `<p>${new Array(660).fill('fitness').join(' ')}</p>`
    expect(calculateReadingTime(html)).toBe(3)
  })
})

describe('Content Security & Sanitization', () => {
  it('strips <script> tags completely', () => {
    const malicious = '<p>Hello <script>alert("hack")</script>world</p>'
    const clean = sanitizeRichHtml(malicious)
    expect(clean).not.toContain('<script')
    expect(clean).not.toContain('alert')
    expect(clean).toBe('<p>Hello world</p>')
  })

  it('strips inline event handlers (onerror, onclick, onload)', () => {
    const malicious = '<img src="invalid.jpg" onerror="alert(1)" /><button onclick="fetch()">Click</button>'
    const clean = sanitizeRichHtml(malicious)
    expect(clean).not.toContain('onerror')
    expect(clean).not.toContain('onclick')
  })

  it('strips javascript: protocol in links', () => {
    const malicious = '<a href="javascript:alert(1)">Click me</a>'
    const clean = sanitizeRichHtml(malicious)
    expect(clean).not.toContain('javascript:')
  })

  it('renders structured TipTap JSON doc into valid sanitized HTML', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: 'Bí quyết tăng trưởng Studio' }],
        },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Chào mừng bạn đến với ' },
            { type: 'text', marks: [{ type: 'bold' }], text: 'STUVIN' },
          ],
        },
      ],
    }
    const html = renderStructuredDocToHtml(doc)
    expect(html).toContain('<h2>Bí quyết tăng trưởng Studio</h2>')
    expect(html).toContain('<strong>STUVIN</strong>')
  })
})

describe('Publish Validation Rules', () => {
  it('fails if required fields are missing', () => {
    const errors = validatePublishRequirements({
      title: '',
      slug: '',
      content: null,
      primaryCategoryId: null,
      featuredImage: null,
      featuredImageAlt: null,
      seoDescription: null,
    })
    expect(errors.length).toBe(7)
    expect(errors.map((e) => e.field)).toContain('title')
    expect(errors.map((e) => e.field)).toContain('featuredImage')
    expect(errors.map((e) => e.field)).toContain('seoDescription')
  })

  it('passes when all requirements are satisfied', () => {
    const errors = validatePublishRequirements({
      title: 'Valid Title',
      slug: 'valid-title',
      content: { type: 'doc', content: [] },
      primaryCategoryId: 'cat_123',
      featuredImage: 'https://example.com/image.jpg',
      featuredImageAlt: 'Alt description',
      seoDescription: 'SEO description for search engines',
    })
    expect(errors.length).toBe(0)
  })
})

describe('API Key Cryptographic Hashing', () => {
  it('hashes token deterministically using SHA-256', () => {
    const key = 'stv_live_test_token_123'
    const hash1 = hashApiKey(key)
    const hash2 = hashApiKey(key)
    expect(hash1).toBe(hash2)
    expect(hash1).toHaveLength(64)
  })
})

describe('Preview Token Security', () => {
  it('generates and successfully validates a secure HMAC preview token', () => {
    const postId = 'post_test_456'
    const token = generatePreviewToken(postId)
    expect(typeof token).toBe('string')
    expect(token.length).toBeGreaterThan(20)

    const verification = verifyPreviewToken(token)
    expect(verification.valid).toBe(true)
    expect(verification.postId).toBe(postId)
  })

  it('rejects tampered or malformed tokens', () => {
    expect(verifyPreviewToken('malicious_invalid_token').valid).toBe(false)
    expect(verifyPreviewToken('').valid).toBe(false)
  })
})

