/**
 * apps/web/lib/customer-stories-cms.ts
 *
 * Maps live PostgreSQL Blog CMS records (category `customer-stories`) into the
 * rich Customer Stories layout (Video Testimonials + Studio Stories + Hero Mosaic).
 * Supports both structured CMS stories (with `content.attrs.customerStory`) and
 * standard editorial BlogPosts authored directly in STUVIN Admin CMS.
 */

export interface CmsVideoStory {
  id: string
  slug: string
  image: string
  youtubeId: string | null
  founderName: string
  role: string
  studioName: string
  location: string
  category: string
  quote: string
  fullStory: string
  metric: string
  metricLabel: string
}

export interface CmsStudioStory {
  id: string
  slug: string
  name: string
  logoText: string
  image: string | null
  categoryLabel: string
  location: string
  quote: string
  founderName: string
  founderRole: string
  metricValue: string
  metricLabel: string
  highlights: string[]
}

export interface CmsCustomerStoriesViewModel {
  videoStories: CmsVideoStory[]
  studioStories: CmsStudioStory[]
  mosaicPhotos: string[]
  totalCount: number
}

interface RawCmsTranslation {
  locale: string
  title: string
  excerpt: string | null
  content: unknown
}

export interface RawCmsBlogPost {
  id: string
  slug: string
  title: string
  excerpt: string | null
  content: unknown
  featuredImage: string | null
  authorName: string | null
  isFeatured: boolean
  author?: { name: string | null } | null
  tags?: Array<{ name: string; slug: string }>
  translations?: RawCmsTranslation[]
}

interface StructuredStoryMeta {
  kind?: 'video' | 'studio'
  studioName?: string
  logoText?: string
  founderName?: string
  founderRole?: string
  location?: string
  categoryLabel?: string
  quote?: string
  fullStory?: string
  metricValue?: string
  metricLabel?: string
  youtubeId?: string
  highlights?: string[]
}

interface ProseNode {
  type?: string
  text?: string
  attrs?: Record<string, unknown>
  content?: ProseNode[]
}

function extractNodeText(node: ProseNode | undefined): string {
  if (!node) return ''
  if (typeof node.text === 'string') return node.text
  if (!Array.isArray(node.content)) return ''
  return node.content.map((child) => extractNodeText(child)).join('').trim()
}

function extractStructuredMeta(content: unknown): StructuredStoryMeta | null {
  if (!content || typeof content !== 'object') return null
  const attrs = (content as ProseNode).attrs
  if (!attrs || typeof attrs !== 'object') return null
  const meta = attrs.customerStory
  if (!meta || typeof meta !== 'object') return null
  return meta as StructuredStoryMeta
}

function extractFallbackTextFromDoc(content: unknown): {
  quote: string
  fullStory: string
  highlights: string[]
} {
  if (!content || typeof content !== 'object') {
    return { quote: '', fullStory: '', highlights: [] }
  }
  const nodes = Array.isArray((content as ProseNode).content)
    ? ((content as ProseNode).content ?? [])
    : []

  let quote = ''
  const paragraphs: string[] = []
  const highlights: string[] = []

  for (const node of nodes) {
    if (node.type === 'blockquote' && !quote) {
      quote = extractNodeText(node)
    } else if (node.type === 'paragraph') {
      const txt = extractNodeText(node)
      if (txt) paragraphs.push(txt)
    } else if (node.type === 'bulletList' && Array.isArray(node.content)) {
      for (const li of node.content) {
        const txt = extractNodeText(li)
        if (txt) highlights.push(txt)
      }
    }
  }

  return {
    quote: quote || paragraphs[0] || '',
    fullStory: paragraphs.join(' ') || quote,
    highlights,
  }
}

function sanitizeYoutubeId(raw?: string | null): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  return /^[A-Za-z0-9_-]{6,20}$/.test(trimmed) ? trimmed : null
}

export function mapCmsPostsToCustomerStories(
  posts: RawCmsBlogPost[],
  locale: 'vi' | 'en',
): CmsCustomerStoriesViewModel {
  const videoStories: CmsVideoStory[] = []
  const studioStories: CmsStudioStory[] = []
  const uniqueImages: string[] = []

  for (const post of posts) {
    const translation = post.translations?.find(
      (t) => t.locale.toLowerCase() === locale.toLowerCase(),
    )
    const activeTitle = translation?.title || post.title
    const activeExcerpt = translation?.excerpt ?? post.excerpt ?? ''
    const activeContent = translation?.content ?? post.content

    const meta = extractStructuredMeta(activeContent) ?? extractStructuredMeta(post.content)
    const fallbackDoc = extractFallbackTextFromDoc(activeContent)
    const tagSlugs = new Set((post.tags ?? []).map((t) => t.slug.toLowerCase()))
    const firstDisplayTag = (post.tags ?? []).find((t) => t.slug.toLowerCase() !== 'video-story')?.name

    if (post.featuredImage && !uniqueImages.includes(post.featuredImage)) {
      uniqueImages.push(post.featuredImage)
    }

    const isVideo =
      meta?.kind === 'video' ||
      Boolean(meta?.youtubeId) ||
      (tagSlugs.has('video-story') && Boolean(post.featuredImage))

    const quote = meta?.quote?.trim() || activeExcerpt.trim() || fallbackDoc.quote
    const founderName =
      meta?.founderName?.trim() ||
      post.authorName?.trim() ||
      post.author?.name?.trim() ||
      'STUVIN Studio'

    if (isVideo) {
      videoStories.push({
        id: post.id,
        slug: post.slug,
        image: post.featuredImage || '/images/4-reformer-coach.jpg',
        youtubeId: sanitizeYoutubeId(meta?.youtubeId),
        founderName,
        role: meta?.founderRole?.trim() || (locale === 'vi' ? 'Nhà sáng lập' : 'Founder'),
        studioName: meta?.studioName?.trim() || activeTitle,
        location: meta?.location?.trim() || '',
        category: meta?.categoryLabel?.trim() || firstDisplayTag || 'STUVIN Studio',
        quote,
        fullStory: meta?.fullStory?.trim() || fallbackDoc.fullStory || quote,
        metric: meta?.metricValue?.trim() || '',
        metricLabel: meta?.metricLabel?.trim() || '',
      })
    } else {
      const studioName = meta?.studioName?.trim() || activeTitle
      studioStories.push({
        id: post.id,
        slug: post.slug,
        name: studioName,
        logoText: meta?.logoText?.trim() || studioName,
        image: post.featuredImage,
        categoryLabel: meta?.categoryLabel?.trim() || firstDisplayTag || 'STUVIN Studio',
        location: meta?.location?.trim() || '',
        quote,
        founderName,
        founderRole: meta?.founderRole?.trim() || (locale === 'vi' ? 'Chủ Studio' : 'Studio Owner'),
        metricValue: meta?.metricValue?.trim() || '',
        metricLabel: meta?.metricLabel?.trim() || '',
        highlights:
          Array.isArray(meta?.highlights) && meta.highlights.length > 0
            ? meta.highlights.filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
            : fallbackDoc.highlights,
      })
    }
  }

  return {
    videoStories,
    studioStories,
    mosaicPhotos: uniqueImages,
    totalCount: posts.length,
  }
}
