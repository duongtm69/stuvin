import crypto from 'node:crypto'
import { prisma, Prisma } from '@stuvin/db'
import {
  type CreateBlogPostInput,
  type UpdateBlogPostInput,
  type BlogPostFilter,
  type CreateBlogCategoryInput,
  type UpdateBlogCategoryInput,
  type CreateBlogTagInput,
  type PublishValidationError,
  type BlogAuditSource,
} from './types'
import { slugify, generateUniqueSlug } from './slug'
import { calculateReadingTime } from './reading-time'
import { sanitizeRichHtml, renderStructuredDocToHtml } from './content-sanitizer'

export interface BlogActorContext {
  id?: string | null
  name?: string | null
  source: BlogAuditSource // ADMIN | API | AI | SYSTEM
}

export class PublishValidationException extends Error {
  validationErrors: PublishValidationError[]
  constructor(message: string, errors: PublishValidationError[]) {
    super(message)
    this.name = 'PublishValidationException'
    this.validationErrors = errors
  }
}

/**
 * Validates requirements before an article can transition to PUBLISHED.
 */
export function validatePublishRequirements(post: {
  title?: string | null
  slug?: string | null
  content?: unknown
  primaryCategoryId?: string | null
  featuredImage?: string | null
  featuredImageAlt?: string | null
  seoDescription?: string | null
}): PublishValidationError[] {
  const errors: PublishValidationError[] = []

  if (!post.title || post.title.trim().length === 0) {
    errors.push({ field: 'title', message: 'Tiêu đề bài viết là bắt buộc' })
  }
  if (!post.slug || post.slug.trim().length === 0) {
    errors.push({ field: 'slug', message: 'Đường dẫn (slug) bài viết là bắt buộc' })
  }
  if (!post.primaryCategoryId) {
    errors.push({ field: 'primaryCategoryId', message: 'Chuyên mục bài viết là bắt buộc' })
  }
  if (!post.content) {
    errors.push({ field: 'content', message: 'Nội dung bài viết không được để trống' })
  }
  if (!post.featuredImage) {
    errors.push({ field: 'featuredImage', message: 'Ảnh đại diện (featured image) là bắt buộc khi xuất bản' })
  }
  if (!post.featuredImageAlt || post.featuredImageAlt.trim().length === 0) {
    errors.push({ field: 'featuredImageAlt', message: 'Văn bản thay thế (alt text) cho ảnh là bắt buộc để tối ưu SEO' })
  }
  if (!post.seoDescription || post.seoDescription.trim().length === 0) {
    errors.push({ field: 'seoDescription', message: 'Mô tả SEO (Meta Description) là bắt buộc khi xuất bản' })
  }

  return errors
}

// =========================================================================
// BLOG POST SERVICES
// =========================================================================

export async function listBlogPosts(filter: BlogPostFilter = {}) {
  const page = Math.max(1, filter.page ?? 1)
  const limit = Math.min(100, Math.max(1, filter.limit ?? 12))
  const skip = (page - 1) * limit

  const where: Prisma.BlogPostWhereInput = {
    deletedAt: null,
  }

  const now = new Date()

  // Status & Scheduled Visibility logic
  if (filter.status === 'PUBLISHED') {
    where.OR = [
      { status: 'PUBLISHED' },
      { status: 'SCHEDULED', scheduledAt: { lte: now } },
    ]
  } else if (filter.status === 'SCHEDULED') {
    where.status = 'SCHEDULED'
    where.scheduledAt = { gt: now }
  } else if (filter.status) {
    where.status = filter.status
  } else if (!filter.includeScheduledPast) {
    // Public mode (no explicit status filter): only PUBLISHED or past-due SCHEDULED
    where.OR = [
      { status: 'PUBLISHED' },
      { status: 'SCHEDULED', scheduledAt: { lte: now } },
    ]
  }

  if (filter.categorySlug) {
    where.category = { slug: filter.categorySlug }
  }

  if (filter.categoryId) {
    where.primaryCategoryId = filter.categoryId
  }

  if (filter.tagSlug) {
    where.tags = {
      some: {
        tag: { slug: filter.tagSlug },
      },
    }
  }

  if (filter.isFeatured !== undefined) {
    where.isFeatured = filter.isFeatured
  }

  if (filter.authorId) {
    where.authorId = filter.authorId
  }

  if (filter.search && filter.search.trim()) {
    const searchTerm = filter.search.trim()
    where.AND = [
      {
        OR: [
          { title: { contains: searchTerm, mode: 'insensitive' } },
          { excerpt: { contains: searchTerm, mode: 'insensitive' } },
        ],
      },
    ]
  }

  const [total, posts] = await Promise.all([
    prisma.blogPost.count({ where }),
    prisma.blogPost.findMany({
      where,
      skip,
      take: limit,
      orderBy: [
        { isFeatured: 'desc' },
        { publishedAt: 'desc' },
        { createdAt: 'desc' },
      ],
      include: {
        category: {
          select: { id: true, name: true, slug: true },
        },
        tags: {
          include: {
            tag: { select: { id: true, name: true, slug: true } },
          },
        },
        author: {
          select: { id: true, name: true, image: true },
        },
        translations: true,
      },
    }),
  ])

  return {
    posts: posts.map((p) => {
      let title = p.title
      let excerpt = p.excerpt
      let seoTitle = p.seoTitle
      let seoDescription = p.seoDescription

      if (filter.locale) {
        const trans = p.translations?.find(
          (t) => t.locale.toLowerCase() === filter.locale?.toLowerCase()
        )
        if (trans) {
          if (trans.title) title = trans.title
          if (trans.excerpt !== undefined && trans.excerpt !== null) excerpt = trans.excerpt
          if (trans.seoTitle) seoTitle = trans.seoTitle
          if (trans.seoDescription) seoDescription = trans.seoDescription
        }
      }

      return {
        ...p,
        title,
        excerpt,
        seoTitle,
        seoDescription,
        tags: p.tags.map((t) => t.tag),
      }
    }),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
      hasMore: skip + posts.length < total,
    },
  }
}

export async function getBlogPostBySlug(
  slug: string,
  isPreviewOrAdmin = false,
  locale?: string
) {
  const post = await prisma.blogPost.findFirst({
    where: {
      slug,
      deletedAt: null,
      ...(isPreviewOrAdmin
        ? {}
        : {
            OR: [
              { status: 'PUBLISHED' },
              { status: 'SCHEDULED', scheduledAt: { lte: new Date() } },
            ],
          }),
    },
    include: {
      category: true,
      translations: true,
      tags: {
        include: {
          tag: true,
        },
      },
      author: {
        select: { id: true, name: true, image: true },
      },
    },
  })

  if (!post) return null

  let title = post.title
  let excerpt = post.excerpt
  let content = post.content
  let contentHtml = post.contentHtml
  let seoTitle = post.seoTitle
  let seoDescription = post.seoDescription

  if (locale) {
    const trans = post.translations?.find(
      (t) => t.locale.toLowerCase() === locale.toLowerCase()
    )
    if (trans) {
      if (trans.title) title = trans.title
      if (trans.excerpt !== undefined && trans.excerpt !== null) excerpt = trans.excerpt
      if (trans.content) content = trans.content
      if (trans.contentHtml) {
        contentHtml = trans.contentHtml
      } else if (trans.content && typeof trans.content === 'object') {
        contentHtml = renderStructuredDocToHtml(trans.content)
      }
      if (trans.seoTitle) seoTitle = trans.seoTitle
      if (trans.seoDescription) seoDescription = trans.seoDescription
    }
  }

  return {
    ...post,
    title,
    excerpt,
    content,
    contentHtml,
    seoTitle,
    seoDescription,
    tags: post.tags.map((t) => t.tag),
  }
}

export async function getBlogPostById(id: string) {
  const post = await prisma.blogPost.findUnique({
    where: { id },
    include: {
      category: true,
      translations: true,
      tags: {
        include: {
          tag: true,
        },
      },
      author: {
        select: { id: true, name: true, image: true },
      },
    },
  })

  if (!post || post.deletedAt) return null

  return {
    ...post,
    tags: post.tags.map((t) => t.tag),
  }
}

export async function createBlogPost(
  input: CreateBlogPostInput,
  actor?: BlogActorContext,
) {
  // 1. Check Idempotency for AI / API callers
  if (input.idempotencyKey) {
    const existing = await prisma.blogPost.findFirst({
      where: { idempotencyKey: input.idempotencyKey },
      include: { category: true, tags: { include: { tag: true } } },
    })
    if (existing) {
      return { ...existing, tags: existing.tags.map((t) => t.tag), isIdempotentReplay: true }
    }
  }

  if (input.externalId) {
    const existing = await prisma.blogPost.findFirst({
      where: { externalId: input.externalId },
      include: { category: true, tags: { include: { tag: true } } },
    })
    if (existing) {
      return { ...existing, tags: existing.tags.map((t) => t.tag), isIdempotentReplay: true }
    }
  }

  // 2. Validate category exists
  const category = await prisma.blogCategory.findUnique({
    where: { id: input.primaryCategoryId },
  })
  if (!category || category.deletedAt) {
    throw new Error(`Category not found: ${input.primaryCategoryId}`)
  }

  // 3. Resolve or generate unique slug
  const baseSlug = input.slug ? slugify(input.slug) : slugify(input.title)
  const uniqueSlug = await generateUniqueSlug(baseSlug, async (s) => {
    const found = await prisma.blogPost.findUnique({ where: { slug: s } })
    return !!found
  })

  // 4. Calculate reading time & render sanitized HTML
  const contentObj =
    typeof input.content === 'string'
      ? JSON.parse(input.content)
      : input.content ?? (input.contentHtml ? { html: input.contentHtml } : { type: 'doc', content: [] })
  const renderedHtml = input.contentHtml ? sanitizeRichHtml(input.contentHtml) : renderStructuredDocToHtml(contentObj)
  const readingTime = calculateReadingTime(renderedHtml || contentObj)

  // 5. Handle tag names if supplied (e.g. from AI)
  const finalTagIds = new Set<string>(input.tagIds || [])
  if (Array.isArray(input.tagNames)) {
    for (const tagName of input.tagNames) {
      const trimmed = tagName.trim()
      if (!trimmed) continue
      const tagSlug = slugify(trimmed)
      const tag = await prisma.blogTag.upsert({
        where: { slug: tagSlug },
        update: {},
        create: { name: trimmed, slug: tagSlug },
      })
      finalTagIds.add(tag.id)
    }
  }

  // 6. Fallback SEO & OG fields
  const seoTitle = input.seoTitle?.trim() || input.title.trim()
  const seoDesc = input.seoDescription?.trim() || input.excerpt?.trim() || ''
  const ogTitle = input.ogTitle?.trim() || seoTitle
  const ogDesc = input.ogDescription?.trim() || seoDesc
  const ogImage = input.ogImage || input.featuredImage || null

  const scheduledAtDate = input.scheduledAt ? new Date(input.scheduledAt) : null
  const initialStatus = input.status || 'DRAFT'
  const publishedAt = initialStatus === 'PUBLISHED' ? new Date() : null

  const safeActor: BlogActorContext = actor ?? { source: 'SYSTEM' }

  // Ensure authorId references a valid User if supplied, otherwise null
  let resolvedAuthorId: string | null = null
  const candidateAuthorId =
    input.authorId ??
    (safeActor.source === 'ADMIN' ? safeActor.id : null)
  if (candidateAuthorId) {
    const existingUser = await prisma.user.findUnique({ where: { id: candidateAuthorId } })
    if (existingUser) {
      resolvedAuthorId = candidateAuthorId
    }
  }

  // 7. Create Post in Database
  const post = await prisma.blogPost.create({
    data: {
      title: input.title.trim(),
      slug: uniqueSlug,
      excerpt: input.excerpt?.trim() || null,
      content: (contentObj ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      contentHtml: renderedHtml,
      featuredImage: input.featuredImage || null,
      featuredImageAlt: input.featuredImageAlt?.trim() || null,
      featuredImageCaption: input.featuredImageCaption?.trim() || null,
      status: initialStatus,
      authorId: resolvedAuthorId,
      authorName: input.authorName?.trim() || safeActor.name || 'STUVIN Editorial',
      authorAvatar: input.authorAvatar || null,
      primaryCategoryId: input.primaryCategoryId,
      isFeatured: input.isFeatured ?? false,
      readingTimeMinutes: readingTime,
      seoTitle,
      seoDescription: seoDesc,
      canonicalUrl: input.canonicalUrl || null,
      ogTitle,
      ogDescription: ogDesc,
      ogImage,
      noIndex: input.noIndex ?? false,
      publishedAt,
      scheduledAt: scheduledAtDate,
      externalId: input.externalId || null,
      idempotencyKey: input.idempotencyKey || null,
      tags: {
        create: Array.from(finalTagIds).map((tagId) => ({ tagId })),
      },
    },
    include: {
      category: true,
      tags: { include: { tag: true } },
      translations: true,
    },
  })

  // 8. Handle Translations (i18n)
  if (input.translations && input.translations.length > 0) {
    for (const tr of input.translations) {
      if (!tr.locale || !tr.title) continue
      const trHtml = tr.contentHtml || (tr.content && typeof tr.content === 'object' ? renderStructuredDocToHtml(tr.content) : null)
      await prisma.blogPostTranslation.create({
        data: {
          postId: post.id,
          locale: tr.locale.toLowerCase(),
          title: tr.title.trim(),
          excerpt: tr.excerpt?.trim() || null,
          content: (tr.content ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          contentHtml: trHtml,
          seoTitle: tr.seoTitle?.trim() || null,
          seoDescription: tr.seoDescription?.trim() || null,
        },
      })
    }
  }

  // 8. Create Initial Revision (support TipTap doc or raw html fallback)
  const initialRevisionContent = (post.content ?? (post.contentHtml ? { html: post.contentHtml } : null))
  await prisma.blogPostRevision.create({
    data: {
      postId: post.id,
      title: post.title,
      excerpt: post.excerpt,
      content: (initialRevisionContent ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      actorId: safeActor.id ?? null,
      actorName: safeActor.name ?? 'Unknown',
      source: safeActor.source,
      reason: 'Bản tạo ban đầu',
    },
  })

  // 9. Write Audit Log
  await logBlogAudit({
    postId: post.id,
    actorId: safeActor.id ?? null,
    actorName: safeActor.name ?? null,
    source: safeActor.source,
    action: 'post.created',
    after: { title: post.title, slug: post.slug, status: post.status },
  })

  return {
    ...post,
    tags: post.tags.map((t) => t.tag),
  }
}

export async function updateBlogPost(
  id: string,
  input: UpdateBlogPostInput,
  actor?: BlogActorContext,
) {
  const existing = await prisma.blogPost.findUnique({
    where: { id },
    include: { tags: true },
  })

  if (!existing || existing.deletedAt) {
    throw new Error('Bài viết không tồn tại')
  }

  // Handle unique slug update if requested
  let targetSlug = existing.slug
  if (input.slug && input.slug !== existing.slug) {
    const baseSlug = slugify(input.slug)
    targetSlug = await generateUniqueSlug(baseSlug, async (s) => {
      const found = await prisma.blogPost.findUnique({ where: { slug: s } })
      return !!found && found.id !== id
    })
  }

  // Re-render HTML and recalculate reading time if content modified
  let contentObj = existing.content
  let renderedHtml = existing.contentHtml
  let readingTime = existing.readingTimeMinutes

  if (input.content) {
    contentObj = typeof input.content === 'string' ? JSON.parse(input.content) : input.content
    renderedHtml = input.contentHtml ? sanitizeRichHtml(input.contentHtml) : renderStructuredDocToHtml(contentObj)
    readingTime = calculateReadingTime(contentObj)
  } else if (input.contentHtml) {
    renderedHtml = sanitizeRichHtml(input.contentHtml)
    contentObj = { html: renderedHtml }
    readingTime = calculateReadingTime(renderedHtml)
  }

  // Update tag relations if specified
  if (input.tagIds || input.tagNames) {
    const finalTagIds = new Set<string>(input.tagIds || [])
    if (Array.isArray(input.tagNames)) {
      for (const tagName of input.tagNames) {
        const trimmed = tagName.trim()
        if (!trimmed) continue
        const tagSlug = slugify(trimmed)
        const tag = await prisma.blogTag.upsert({
          where: { slug: tagSlug },
          update: {},
          create: { name: trimmed, slug: tagSlug },
        })
        finalTagIds.add(tag.id)
      }
    }

    await prisma.blogPostTag.deleteMany({ where: { postId: id } })
    await prisma.blogPostTag.createMany({
      data: Array.from(finalTagIds).map((tagId) => ({ postId: id, tagId })),
    })
  }

  const data: Prisma.BlogPostUpdateInput = {
    title: input.title?.trim() ?? existing.title,
    slug: targetSlug,
    content: (contentObj ?? Prisma.JsonNull) as Prisma.InputJsonValue,
    contentHtml: renderedHtml,
    status: input.status ?? existing.status,
    readingTimeMinutes: readingTime,
    noIndex: input.noIndex !== undefined ? input.noIndex : existing.noIndex,
  }

  if (input.excerpt !== undefined) data.excerpt = input.excerpt?.trim() ?? null
  if (input.featuredImage !== undefined) data.featuredImage = input.featuredImage || null
  if (input.featuredImageAlt !== undefined) data.featuredImageAlt = input.featuredImageAlt?.trim() ?? null
  if (input.featuredImageCaption !== undefined) data.featuredImageCaption = input.featuredImageCaption?.trim() ?? null
  if (input.primaryCategoryId) data.category = { connect: { id: input.primaryCategoryId } }
  if (input.isFeatured !== undefined) data.isFeatured = input.isFeatured
  if (input.seoTitle !== undefined) data.seoTitle = input.seoTitle?.trim() ?? null
  if (input.seoDescription !== undefined) data.seoDescription = input.seoDescription?.trim() ?? null
  if (input.canonicalUrl !== undefined) data.canonicalUrl = input.canonicalUrl || null
  if (input.ogTitle !== undefined) data.ogTitle = input.ogTitle?.trim() ?? null
  if (input.ogDescription !== undefined) data.ogDescription = input.ogDescription?.trim() ?? null
  const safeActor: BlogActorContext = actor ?? { source: 'SYSTEM' }

  const updated = await prisma.blogPost.update({
    where: { id },
    data,
    include: {
      category: true,
      tags: { include: { tag: true } },
      translations: true,
    },
  })

  // Handle Translations (i18n)
  if (input.translations && input.translations.length > 0) {
    for (const tr of input.translations) {
      if (!tr.locale || !tr.title) continue
      const trHtml = tr.contentHtml || (tr.content && typeof tr.content === 'object' ? renderStructuredDocToHtml(tr.content) : null)
      
      const updateData: Prisma.BlogPostTranslationUpdateInput = {
        title: tr.title.trim(),
      }
      if (tr.excerpt !== undefined) updateData.excerpt = tr.excerpt?.trim() || null
      if (tr.content !== undefined) updateData.content = (tr.content ?? Prisma.JsonNull) as Prisma.InputJsonValue
      if (trHtml !== undefined && trHtml !== null) updateData.contentHtml = trHtml
      if (tr.seoTitle !== undefined) updateData.seoTitle = tr.seoTitle?.trim() || null
      if (tr.seoDescription !== undefined) updateData.seoDescription = tr.seoDescription?.trim() || null

      await prisma.blogPostTranslation.upsert({
        where: {
          postId_locale: {
            postId: id,
            locale: tr.locale.toLowerCase(),
          },
        },
        update: updateData,
        create: {
          postId: id,
          locale: tr.locale.toLowerCase(),
          title: tr.title.trim(),
          excerpt: tr.excerpt?.trim() || null,
          content: (tr.content ?? Prisma.JsonNull) as Prisma.InputJsonValue,
          contentHtml: trHtml,
          seoTitle: tr.seoTitle?.trim() || null,
          seoDescription: tr.seoDescription?.trim() || null,
        },
      })
    }
  }

  // Create revision snapshot (support TipTap doc or raw html fallback)
  const revisionContent = (updated.content ?? (updated.contentHtml ? { html: updated.contentHtml } : null))
  await prisma.blogPostRevision.create({
    data: {
      postId: updated.id,
      title: updated.title,
      excerpt: updated.excerpt,
      content: (revisionContent ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      actorId: safeActor.id ?? null,
      actorName: safeActor.name ?? 'Unknown',
      source: safeActor.source,
      reason: 'Cập nhật nội dung',
    },
  })

  // Audit log
  await logBlogAudit({
    postId: updated.id,
    actorId: safeActor.id ?? null,
    actorName: safeActor.name ?? null,
    source: safeActor.source,
    action: 'post.updated',
    before: { title: existing.title, status: existing.status },
    after: { title: updated.title, status: updated.status },
  })

  return {
    ...updated,
    tags: updated.tags.map((t) => t.tag),
  }
}

export async function publishBlogPost(id: string, actor?: BlogActorContext) {
  const post = await prisma.blogPost.findUnique({
    where: { id },
  })

  if (!post || post.deletedAt) {
    throw new Error('Bài viết không tồn tại')
  }

  // Strict publish validation
  const errors = validatePublishRequirements({
    title: post.title,
    slug: post.slug,
    content: post.content,
    primaryCategoryId: post.primaryCategoryId,
    featuredImage: post.featuredImage,
    featuredImageAlt: post.featuredImageAlt,
    seoDescription: post.seoDescription,
  })

  if (errors.length > 0) {
    throw new PublishValidationException(
      `Không đủ điều kiện xuất bản: ${errors.map((e) => e.message).join(', ')}`,
      errors
    )
  }

  const updated = await prisma.blogPost.update({
    where: { id },
    data: {
      status: 'PUBLISHED',
      publishedAt: post.publishedAt || new Date(),
    },
    include: {
      category: true,
      tags: { include: { tag: true } },
    },
  })

  const safeActor: BlogActorContext = actor ?? { source: 'SYSTEM' }

  // Create revision snapshot (support TipTap doc or raw html fallback)
  const revisionContent = (updated.content ?? (updated.contentHtml ? { html: updated.contentHtml } : null))
  await prisma.blogPostRevision.create({
    data: {
      postId: updated.id,
      title: updated.title,
      excerpt: updated.excerpt,
      content: (revisionContent ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      actorId: safeActor.id ?? null,
      actorName: safeActor.name ?? 'Unknown',
      source: safeActor.source,
      reason: 'Xuất bản bài viết',
    },
  })

  await logBlogAudit({
    postId: updated.id,
    actorId: safeActor.id ?? null,
    actorName: safeActor.name ?? null,
    source: safeActor.source,
    action: 'post.published',
    before: { status: post.status },
    after: { status: 'PUBLISHED', publishedAt: updated.publishedAt },
  })

  return {
    ...updated,
    tags: updated.tags.map((t) => t.tag),
  }
}

export async function scheduleBlogPost(
  id: string,
  scheduledAt: Date | string,
  actor?: BlogActorContext,
) {
  const safeActor: BlogActorContext = actor ?? { source: 'SYSTEM' }
  const dateObj = new Date(scheduledAt)
  if (isNaN(dateObj.getTime()) || dateObj <= new Date()) {
    throw new Error('Thời gian lên lịch phải ở tương lai')
  }

  const post = await prisma.blogPost.findUnique({
    where: { id },
  })
  if (!post || post.deletedAt) {
    throw new Error('Bài viết không tồn tại')
  }

  const errors = validatePublishRequirements(post)
  if (errors.length > 0) {
    throw new PublishValidationException(
      `Không đủ điều kiện lên lịch: ${errors.map((e) => e.message).join(', ')}`,
      errors
    )
  }

  const updated = await prisma.blogPost.update({
    where: { id },
    data: {
      status: 'SCHEDULED',
      scheduledAt: dateObj,
    },
    include: {
      category: true,
      tags: { include: { tag: true } },
    },
  })

  await logBlogAudit({
    postId: updated.id,
    actorId: safeActor.id ?? null,
    actorName: safeActor.name ?? null,
    source: safeActor.source,
    action: 'post.scheduled',
    after: { status: 'SCHEDULED', scheduledAt: dateObj },
  })

  return {
    ...updated,
    tags: updated.tags.map((t) => t.tag),
  }
}

export async function archiveBlogPost(id: string, actor?: BlogActorContext) {
  const safeActor: BlogActorContext = actor ?? { source: 'SYSTEM' }
  const post = await prisma.blogPost.update({
    where: { id },
    data: { status: 'ARCHIVED' },
  })

  await logBlogAudit({
    postId: post.id,
    actorId: safeActor.id ?? null,
    actorName: safeActor.name ?? null,
    source: safeActor.source,
    action: 'post.archived',
    after: { status: 'ARCHIVED' },
  })

  return post
}

export async function deleteBlogPost(id: string, actor?: BlogActorContext) {
  const safeActor: BlogActorContext = actor ?? { source: 'SYSTEM' }
  // Soft delete
  const post = await prisma.blogPost.update({
    where: { id },
    data: { deletedAt: new Date() },
  })

  await logBlogAudit({
    postId: post.id,
    actorId: safeActor.id ?? null,
    actorName: safeActor.name ?? null,
    source: safeActor.source,
    action: 'post.deleted',
  })

  return post
}

// =========================================================================
// REVISIONS & PREVIEW
// =========================================================================

export async function getPostRevisions(postId: string) {
  return prisma.blogPostRevision.findMany({
    where: { postId },
    orderBy: { createdAt: 'desc' },
  })
}

export async function restorePostRevision(
  postId: string,
  revisionId: string,
  actor?: BlogActorContext,
) {
  const safeActor: BlogActorContext = actor ?? { source: 'SYSTEM' }
  const revision = await prisma.blogPostRevision.findFirst({
    where: { id: revisionId, postId },
  })
  if (!revision) {
    throw new Error('Bản ghi lịch sử không tồn tại')
  }

  let renderedHtml = ''
  if (
    revision.content &&
    typeof revision.content === 'object' &&
    'html' in (revision.content as Record<string, unknown>)
  ) {
    renderedHtml = sanitizeRichHtml(String((revision.content as Record<string, unknown>).html || ''))
  } else {
    renderedHtml = renderStructuredDocToHtml(revision.content)
  }
  const readingTime = calculateReadingTime(renderedHtml || revision.content)

  const updated = await prisma.blogPost.update({
    where: { id: postId },
    data: {
      title: revision.title,
      excerpt: revision.excerpt,
      content: (revision.content ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      contentHtml: renderedHtml,
      readingTimeMinutes: readingTime,
    },
    include: { category: true, tags: { include: { tag: true } } },
  })

  // Snapshot the restored version as a new revision
  await prisma.blogPostRevision.create({
    data: {
      postId: updated.id,
      title: updated.title,
      excerpt: updated.excerpt,
      content: (revision.content ?? Prisma.JsonNull) as Prisma.InputJsonValue,
      actorId: safeActor.id ?? null,
      actorName: safeActor.name ?? 'Unknown',
      source: safeActor.source,
      reason: `Khôi phục từ phiên bản ${revisionId}`,
    },
  })

  await logBlogAudit({
    postId,
    actorId: safeActor.id ?? null,
    actorName: safeActor.name ?? null,
    source: safeActor.source,
    action: 'revision.restored',
    metadata: { restoredRevisionId: revisionId },
  })

  return {
    ...updated,
    tags: updated.tags.map((t) => t.tag),
  }
}

export function getPreviewSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('BETTER_AUTH_SECRET is required in production for preview token signing')
    }
    return 'stuvin_blog_preview_secret_key'
  }
  return secret
}

export function generatePreviewToken(postId: string, ttlMs = 24 * 60 * 60 * 1000): string {
  const expiresAt = Date.now() + ttlMs
  const payload = `${postId}:${expiresAt}`
  const signature = crypto.createHmac('sha256', getPreviewSecret()).update(payload).digest('hex')
  return Buffer.from(`${payload}:${signature}`).toString('base64url')
}

export function verifyPreviewToken(token: string): { valid: boolean; postId?: string } {
  try {
    const raw = Buffer.from(token, 'base64url').toString('utf-8')
    const [postId, expiresAtStr, signature] = raw.split(':')
    if (!postId || !expiresAtStr || !signature) return { valid: false }

    const expiresAt = parseInt(expiresAtStr, 10)
    if (Date.now() > expiresAt) return { valid: false }

    const expectedSig = crypto
      .createHmac('sha256', getPreviewSecret())
      .update(`${postId}:${expiresAt}`)
      .digest('hex')

    if (signature !== expectedSig) return { valid: false }

    return { valid: true, postId }
  } catch {
    return { valid: false }
  }
}

// =========================================================================
// RELATED POSTS
// =========================================================================

export async function getRelatedPosts(postId: string, categoryId: string, limit = 3) {
  const sameCategoryPosts = await prisma.blogPost.findMany({
    where: {
      id: { not: postId },
      primaryCategoryId: categoryId,
      deletedAt: null,
      OR: [
        { status: 'PUBLISHED' },
        { status: 'SCHEDULED', scheduledAt: { lte: new Date() } },
      ],
    },
    take: limit,
    orderBy: { publishedAt: 'desc' },
    include: {
      category: { select: { id: true, name: true, slug: true } },
    },
  })

  if (sameCategoryPosts.length >= limit) {
    return sameCategoryPosts
  }

  const excludeIds = [postId, ...sameCategoryPosts.map((p) => p.id)]
  const additionalPosts = await prisma.blogPost.findMany({
    where: {
      id: { notIn: excludeIds },
      deletedAt: null,
      OR: [
        { status: 'PUBLISHED' },
        { status: 'SCHEDULED', scheduledAt: { lte: new Date() } },
      ],
    },
    take: limit - sameCategoryPosts.length,
    orderBy: { publishedAt: 'desc' },
    include: {
      category: { select: { id: true, name: true, slug: true } },
    },
  })

  return [...sameCategoryPosts, ...additionalPosts]
}

// =========================================================================
// CATEGORIES & TAGS
// =========================================================================

export async function reconcileDueScheduledPosts(): Promise<number> {
  const now = new Date()
  const result = await prisma.blogPost.updateMany({
    where: {
      status: 'SCHEDULED',
      scheduledAt: { lte: now },
      deletedAt: null,
    },
    data: {
      status: 'PUBLISHED',
      publishedAt: now,
    },
  })
  return result.count
}

export async function listBlogCategories(activeOnly = false) {
  const now = new Date()
  return prisma.blogCategory.findMany({
    where: {
      deletedAt: null,
      ...(activeOnly ? { isActive: true } : {}),
    },
    orderBy: { sortOrder: 'asc' },
    include: {
      _count: {
        select: {
          posts: {
            where: {
              deletedAt: null,
              OR: [
                { status: 'PUBLISHED' },
                { status: 'SCHEDULED', scheduledAt: { lte: now } },
              ],
            },
          },
        },
      },
    },
  })
}

export async function createBlogCategory(input: CreateBlogCategoryInput) {
  const baseSlug = input.slug ? slugify(input.slug) : slugify(input.name)
  const uniqueSlug = await generateUniqueSlug(baseSlug, async (s) => {
    const found = await prisma.blogCategory.findUnique({ where: { slug: s } })
    return !!found
  })

  return prisma.blogCategory.create({
    data: {
      name: input.name.trim(),
      slug: uniqueSlug,
      description: input.description?.trim() || null,
      sortOrder: input.sortOrder ?? 0,
      isActive: input.isActive ?? true,
    },
  })
}

export async function updateBlogCategory(id: string, input: UpdateBlogCategoryInput) {
  let targetSlug: string | undefined = undefined
  if (input.slug) {
    const baseSlug = slugify(input.slug)
    targetSlug = await generateUniqueSlug(baseSlug, async (s) => {
      const found = await prisma.blogCategory.findUnique({ where: { slug: s } })
      return !!found && found.id !== id
    })
  }

  const data: Prisma.BlogCategoryUpdateInput = {}
  if (input.name) data.name = input.name.trim()
  if (targetSlug) data.slug = targetSlug
  if (input.description !== undefined) data.description = input.description?.trim() ?? null
  if (input.sortOrder !== undefined) data.sortOrder = input.sortOrder
  if (input.isActive !== undefined) data.isActive = input.isActive

  return prisma.blogCategory.update({
    where: { id },
    data,
  })
}

export async function deleteBlogCategory(id: string) {
  const count = await prisma.blogPost.count({
    where: { primaryCategoryId: id, deletedAt: null },
  })
  if (count > 0) {
    throw new Error(`Không thể xóa chuyên mục đang chứa ${count} bài viết`)
  }

  return prisma.blogCategory.update({
    where: { id },
    data: { deletedAt: new Date(), isActive: false },
  })
}

export async function listBlogTags() {
  return prisma.blogTag.findMany({
    orderBy: { name: 'asc' },
    include: {
      _count: {
        select: {
          posts: true,
        },
      },
    },
  })
}

export async function createBlogTag(input: CreateBlogTagInput) {
  const baseSlug = input.slug ? slugify(input.slug) : slugify(input.name)
  return prisma.blogTag.upsert({
    where: { slug: baseSlug },
    update: { name: input.name.trim() },
    create: {
      name: input.name.trim(),
      slug: baseSlug,
    },
  })
}

export async function deleteBlogTag(id: string) {
  return prisma.blogTag.delete({
    where: { id },
  })
}

// =========================================================================
// AUDIT LOGGING
// =========================================================================

export async function logBlogAudit(params: {
  postId?: string | null
  actorId?: string | null
  actorName?: string | null
  source: BlogAuditSource
  action: string
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
  metadata?: Record<string, unknown>
}) {
  try {
    await prisma.blogAuditLog.create({
      data: {
        postId: params.postId ?? null,
        actorId: params.actorId ?? null,
        actorName: params.actorName ?? null,
        source: params.source,
        action: params.action,
        before: (params.before ? (params.before as Prisma.InputJsonValue) : Prisma.JsonNull),
        after: (params.after ? (params.after as Prisma.InputJsonValue) : Prisma.JsonNull),
        metadata: (params.metadata ? (params.metadata as Prisma.InputJsonValue) : Prisma.JsonNull),
      },
    })
  } catch (err) {
    console.error('[BlogAuditLog] Failed to record blog audit:', err)
  }
}

export async function listBlogAuditLogs(postId?: string) {
  return prisma.blogAuditLog.findMany({
    where: postId ? { postId } : {},
    orderBy: { createdAt: 'desc' },
    take: 50,
  })
}
